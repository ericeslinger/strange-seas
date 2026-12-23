import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  UpsertVoiceClusterRequest,
  VoiceClusterHistoryEntry,
  VoiceClusterId,
  VoiceProvider,
} from '@nightsky/schema';

import { BackendService } from './backend.service';
import { ClustersService } from './clusters.service';
import { CorpusService } from './corpus.service';
import { estimateCostUsd } from './cost';

interface ClusterForm {
  id: VoiceClusterId;
  label: string;
  description: string;
  provider: VoiceProvider;
  voiceName: string;
  promptText: string;
  speakingRate: number | null;
}

const CLUSTER_ORDER: VoiceClusterId[] = ['fieldnote', 'deep-field', 'far-country', 'close'];

/**
 * The four registers (PLAN §8/M8). Saving a remap is a decision with a bill
 * attached — the confirm names roughly what a changed mapping orphans.
 */
@Component({
  selector: 'app-clusters',
  imports: [FormsModule],
  template: `
    <h2>Voice clusters</h2>
    <p class="quiet">
      The app names a register; these mappings are what it resolves to. The render
      signature is computed from the resolved values, so saving a change here makes
      every device re-synthesise its cached clips for that register.
    </p>
    @if (clusters.loading()) {
      <p class="quiet">Loading clusters…</p>
    } @else if (forms().length === 0) {
      <p class="error">
        No clusters found — run <code>node tools/seed_clusters.mjs --emulator</code>.
      </p>
    }
    @for (form of forms(); track form.id) {
      <section class="card">
        <div class="bar">
          <h3>{{ form.label }} <span class="quiet mono">{{ form.id }}</span></h3>
          <span class="quiet">{{ form.description }}</span>
        </div>
        <div class="grid">
          <label>Provider
            <select name="provider-{{ form.id }}" [(ngModel)]="form.provider">
              <option value="gemini">gemini (3.8 Flash via Vertex AI)</option>
              <option value="chirp">chirp (Chirp 3 HD)</option>
            </select>
          </label>
          <label>Voice
            <input name="voice-{{ form.id }}" [(ngModel)]="form.voiceName" class="mono"
                   placeholder="Charon, Leda, or voice_…" />
          </label>
          @if (form.provider === 'chirp') {
            <label>Speaking rate
              <input name="rate-{{ form.id }}" type="number" step="0.05" min="0.25" max="2"
                     [(ngModel)]="form.speakingRate" />
            </label>
          }
        </div>
        @if (form.provider === 'gemini') {
          <label class="prompt">Style prompt <span class="quiet">(sent as <code>speechMetadata.style</code> to <code>gemini-3.8-flash-tts</code>)</span>
            <textarea name="prompt-{{ form.id }}" rows="3" [(ngModel)]="form.promptText"></textarea>
          </label>
        }
        <div class="row">
          <button class="primary" (click)="save(form)" [disabled]="busy()">Save mapping</button>
          <span class="quiet">
            ≈ {{ orphanCount() }} cached clips per device re-synthesise
            (≈ \${{ orphanCost().toFixed(2) }} per device) if this mapping changed.
          </span>
        </div>
        @if (savedId() === form.id) { <p class="quiet">Saved.</p> }
        @if (errorId() === form.id) { <p class="error">{{ error() }}</p> }

        <details (toggle)="onHistoryToggle(form.id, $event)">
          <summary class="quiet">History</summary>
          @for (entry of historyFor(form.id); track entry.replacedAt) {
            <p class="quiet">
              until {{ entry.replacedAt.slice(0, 16).replace('T', ' ') }}:
              <span class="mono">{{ entry.previous.provider }} · {{ entry.previous.voiceName }}</span>
              @if (entry.previous.promptText) { — “{{ entry.previous.promptText }}” }
            </p>
          } @empty {
            <p class="quiet">Never remapped.</p>
          }
        </details>
      </section>
    }
  `,
  styles: `
    .bar { display: flex; gap: 1rem; align-items: baseline; }
    .grid { display: grid; grid-template-columns: repeat(3, minmax(8rem, 1fr)); gap: 0.75rem; }
    .grid label, .prompt { display: grid; gap: 0.15rem; }
    .prompt { margin-top: 0.75rem; }
    textarea { font-family: inherit; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; flex-wrap: wrap; }
    details { margin-top: 0.5rem; }
  `,
})
export class ClustersPage {
  protected readonly clusters = inject(ClustersService);
  private readonly corpus = inject(CorpusService);
  private readonly backend = inject(BackendService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly busy = signal(false);
  protected readonly savedId = signal<string | null>(null);
  protected readonly errorId = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  private readonly historyWatches = new Map<
    string,
    ReturnType<ClustersService['watchHistory']>
  >();
  private readonly historyVersion = signal(0);

  /** Editable copies, rebuilt when Firestore changes underneath. */
  protected readonly forms = computed<ClusterForm[]>(() =>
    this.clusters
      .clusters()
      .slice()
      .sort((a, b) => CLUSTER_ORDER.indexOf(a.id) - CLUSTER_ORDER.indexOf(b.id))
      .map((c) => ({
        id: c.id,
        label: c.label,
        description: c.description,
        provider: c.provider,
        voiceName: c.voiceName,
        promptText: c.promptText ?? '',
        speakingRate: c.speakingRate ?? null,
      })),
  );

  /** Every enabled, published script renders through a cluster on some device. */
  protected readonly orphanCount = computed(
    () =>
      this.corpus.scripts().filter((s) => s.enabled !== false && s.publishedVersionId).length,
  );
  protected readonly orphanCost = computed(() =>
    estimateCostUsd(
      this.corpus
        .scripts()
        .filter((s) => s.enabled !== false && s.publishedVersionId)
        .reduce((sum, s) => sum + (s.text?.length ?? 0), 0),
    ),
  );

  constructor() {
    this.clusters.subscribe();
    this.corpus.subscribe();
    this.destroyRef.onDestroy(() => {
      for (const watch of this.historyWatches.values()) watch.stop();
    });
  }

  protected historyFor(id: string): VoiceClusterHistoryEntry[] {
    this.historyVersion();
    return this.historyWatches.get(id)?.history() ?? [];
  }

  protected onHistoryToggle(id: string, event: Event): void {
    if ((event.target as HTMLDetailsElement).open && !this.historyWatches.has(id)) {
      this.historyWatches.set(id, this.clusters.watchHistory(id));
      this.historyVersion.update((v) => v + 1);
    }
  }

  protected async save(form: ClusterForm): Promise<void> {
    const ok = window.confirm(
      `Remap ${form.id}? Around ${this.orphanCount()} cached clips per device will ` +
        're-synthesise the next time they play through this register.',
    );
    if (!ok) return;

    const request: UpsertVoiceClusterRequest = {
      id: form.id,
      label: form.label,
      description: form.description,
      provider: form.provider,
      voiceName: form.voiceName.trim(),
      ...(form.provider === 'gemini' && form.promptText.trim()
        ? { promptText: form.promptText.trim() }
        : {}),
      ...(form.provider === 'chirp' && form.speakingRate != null
        ? { speakingRate: form.speakingRate }
        : {}),
    };

    this.busy.set(true);
    this.savedId.set(null);
    this.errorId.set(null);
    try {
      await this.backend.upsertVoiceCluster(request);
      this.savedId.set(form.id);
    } catch (err) {
      this.errorId.set(form.id);
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
