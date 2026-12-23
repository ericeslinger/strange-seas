import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { getDownloadURL, ref } from 'firebase/storage';

import { PreviewSynthesisRequest, VoiceClusterId, VoiceProvider } from '@nightsky/schema';

import { AuditionHistoryService } from './audition-history.service';
import { BackendService } from './backend.service';
import { ClustersService } from './clusters.service';
import { CorpusService } from './corpus.service';
import { estimateCostUsd } from './cost';
import { FIREBASE_STORAGE } from './firebase.providers';

interface AuditionResult {
  label: string;
  url: string;
  provider: string;
  voice: string;
  promptText: string | null;
  characters: number;
}

export function base64ToObjectUrl(base64: string): string {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const isWav =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45; // E
  return URL.createObjectURL(new Blob([bytes], { type: isWav ? 'audio/wav' : 'audio/mpeg' }));
}

/**
 * Audition (PLAN §8/M9): one-off synthesis with arbitrary parameters, and the
 * bulk comparison the Gemini-vs-Chirp listening test needed but did by hand —
 * scripts × registers rendered side by side.
 */
@Component({
  selector: 'app-audition',
  imports: [FormsModule],
  template: `
    <h2>Audition</h2>
    <p class="quiet">
      Renders every selected script (or the raw text) through every selected
      register. Metered against your daily audition cap and audited with the
      resolved parameters.
    </p>

    <div class="columns">
      <section class="card">
        <h3>The words</h3>
        <label>Scripts
          <select multiple size="8" name="scripts" [(ngModel)]="selectedScripts">
            @for (s of publishedScripts(); track s.id) {
              <option [value]="s.id">{{ s.id }}</option>
            }
          </select>
        </label>
        <label>…or raw text (wins if not empty)
          <textarea name="rawText" rows="4" [(ngModel)]="rawText"
                    placeholder="Anything at all — that is what this endpoint is for."></textarea>
        </label>
      </section>

      <section class="card">
        <h3>The voices</h3>
        @for (cluster of clusters.clusters(); track cluster.id) {
          <label class="check">
            <input type="checkbox" [checked]="selectedClusters().includes(cluster.id)"
                   (change)="toggleCluster(cluster.id)" />
            {{ cluster.label }} <span class="quiet mono">{{ cluster.provider }} · {{ cluster.voiceName }}</span>
          </label>
        }
        <label>Style prompt override <span class="quiet">(replaces each cluster's prompt)</span>
          <textarea name="styleOverride" rows="2" [(ngModel)]="styleOverride"></textarea>
        </label>
        <details [open]="customOpen()">
          <summary (click)="customOpen.set(!customOpen())">Custom voice</summary>
          <div class="grid">
            <label>Provider
              <select name="customProvider" [(ngModel)]="customProvider">
                <option value="">off</option>
                <option value="gemini">gemini — 3.8 Flash via Vertex AI</option>
                <option value="vertex">vertex — 3.8 Flash via Vertex AI (legacy alias)</option>
                <option value="chirp">chirp — Chirp 3 HD via Cloud TTS</option>
              </select>
            </label>
            <label>Voice
              <input name="customVoice" [(ngModel)]="customVoice" class="mono"
                     placeholder="Charon, Leda, or voice_…" />
            </label>
            <label>Speed (chirp)
              <input name="customSpeed" type="number" step="0.05" min="0.25" max="2" [(ngModel)]="customSpeed" />
            </label>
          </div>
          <label>Style prompt (gemini / vertex)
            <textarea name="customPrompt" rows="2" [(ngModel)]="customPrompt"></textarea>
          </label>
          @if (customProvider() === 'gemini' || customProvider() === 'vertex') {
            <p class="quiet">
              Calls <code>gemini-3.8-flash-tts</code> on Vertex AI (global endpoint) with native MP3
              output. Style direction is sent in <code>speechMetadata.style</code> (never read aloud).
              Voice accepts the 30 prebuilt names, Extended Voice Library IDs, or Voice Design IDs
              (<code>voice_…</code>). For inline vocal cues in the script, use angle brackets like
              <code>&lt;sigh&gt;</code> or <code>&lt;short pause&gt;</code>.
            </p>
          }
        </details>
      </section>
    </div>

    <div class="row">
      <button class="primary" (click)="run()" [disabled]="busy() || combos() === 0">
        Audition {{ combos() }} rendering{{ combos() === 1 ? '' : 's' }}
      </button>
      <span class="quiet">
        ≈ {{ totalChars() }} characters · ≈ \${{ cost().toFixed(4) }}
        @if (remaining() !== null) { · {{ remaining() }} daily characters left }
      </span>
    </div>
    @if (error()) { <p class="error">{{ error() }}</p> }

    @if (results().length) {
      <section class="card">
        <h3>Renderings</h3>
        <div class="results">
          @for (result of results(); track result.label) {
            <div class="result">
              <p class="mono">{{ result.label }}</p>
              <audio controls [src]="result.url"></audio>
              <p class="quiet">
                {{ result.provider }} · {{ result.voice }}
                @if (result.promptText) { — “{{ result.promptText }}” }
              </p>
            </div>
          }
        </div>
      </section>
    }

    <section class="card history">
      <h3>Past auditions <span class="quiet">(last 30 days — as long as the archived audio lives)</span></h3>
      @if (history.error(); as err) { <p class="error">{{ err }}</p> }
      @for (entry of history.entries(); track entry.id) {
        <details>
          <summary>
            <span class="quiet">{{ entry.createdAt.slice(0, 16).replace('T', ' ') }}</span>
            <span class="mono">{{ entry.scriptId ?? 'raw text' }}</span>
            <span class="quiet">
              {{ entry.clusterId ? entry.clusterId + ' · ' : '' }}{{ entry.provider }} · {{ entry.voice }}
              · {{ entry.characters }} chars
            </span>
          </summary>
          <div class="entry-body">
            @if (entry.promptText) { <p class="quiet">Style prompt: “{{ entry.promptText }}”</p> }
            @if (entry.speed != null) { <p class="quiet">Speed: {{ entry.speed }}</p> }
            @if (entry.previewPath) {
              @if (playbackUrls().get(entry.id); as url) {
                <audio controls autoplay [src]="url"></audio>
              } @else {
                <button (click)="load(entry.id, entry.previewPath!)"
                        [disabled]="loadingPlayback().has(entry.id)">
                  {{ loadingPlayback().has(entry.id) ? 'Loading…' : 'Play the archived take' }}
                </button>
              }
              @if (playbackErrors().get(entry.id); as err) { <p class="error">{{ err }}</p> }
            } @else {
              <p class="quiet">No archived audio for this one (Storage was unavailable).</p>
            }
            <pre>{{ entry.text }}</pre>
          </div>
        </details>
      } @empty {
        @if (!history.loading()) { <p class="quiet">Nothing auditioned in the last month.</p> }
      }
    </section>
  `,
  styles: `
    .columns { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
    .card label { display: grid; gap: 0.15rem; margin-bottom: 0.75rem; }
    .card label.check { display: flex; gap: 0.4rem; align-items: baseline; margin-bottom: 0.35rem; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.75rem; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin: 1rem 0; }
    .results { display: grid; grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr)); gap: 1rem; }
    .result p { margin: 0.25rem 0; }
    audio { width: 100%; }
    .history { margin-top: 1.5rem; }
    .history summary { display: flex; gap: 0.75rem; align-items: baseline; cursor: pointer;
                       flex-wrap: wrap; padding: 0.25rem 0; }
    .entry-body { padding: 0.5rem 0 0.75rem 1.1rem; }
    .entry-body pre { white-space: pre-wrap; background: var(--bg); border: 1px solid var(--line);
                      border-radius: 6px; padding: 0.6rem; }
  `,
})
export class AuditionPage {
  protected readonly corpus = inject(CorpusService);
  protected readonly clusters = inject(ClustersService);
  protected readonly history = inject(AuditionHistoryService);
  private readonly backend = inject(BackendService);
  private readonly storage = inject(FIREBASE_STORAGE);

  /** Resolved playback URLs by history-entry id, fetched on demand. */
  protected readonly playbackUrls = signal(new Map<string, string>());
  protected readonly playbackErrors = signal(new Map<string, string>());
  protected readonly loadingPlayback = signal(new Set<string>());

  protected readonly selectedScripts = signal<string[]>([]);
  protected readonly rawText = signal('');
  protected readonly selectedClusters = signal<VoiceClusterId[]>([]);
  protected readonly styleOverride = signal('');
  protected readonly customOpen = signal(false);
  protected readonly customProvider = signal<'' | VoiceProvider>('');
  protected readonly customVoice = signal('');
  protected readonly customSpeed = signal<number | null>(null);
  protected readonly customPrompt = signal('');

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly results = signal<AuditionResult[]>([]);
  protected readonly remaining = signal<number | null>(null);

  protected readonly publishedScripts = computed(() =>
    this.corpus.scripts().filter((s) => s.publishedVersionId && s.enabled !== false),
  );

  /** The words side of the matrix: raw text wins, else the selected scripts. */
  private textSources(): { label: string; scriptId?: string; rawText?: string }[] {
    if (this.rawText().trim()) return [{ label: 'raw text', rawText: this.rawText() }];
    return this.selectedScripts().map((id) => ({ label: id, scriptId: id }));
  }

  /** The voices side: selected clusters, plus the custom voice if switched on. */
  private voiceSources(): {
    label: string;
    clusterId?: VoiceClusterId;
    voiceParams?: { provider: VoiceProvider; voice: string; speed?: number; promptText?: string };
  }[] {
    const sources: ReturnType<AuditionPage['voiceSources']> = this.selectedClusters().map(
      (id) => ({ label: id, clusterId: id }),
    );
    if (this.customProvider() && this.customVoice().trim()) {
      sources.push({
        label: `custom:${this.customVoice()}`,
        voiceParams: {
          provider: this.customProvider() as VoiceProvider,
          voice: this.customVoice().trim(),
          ...(this.customSpeed() != null ? { speed: this.customSpeed()! } : {}),
          ...(this.customPrompt().trim() ? { promptText: this.customPrompt().trim() } : {}),
        },
      });
    }
    return sources;
  }

  protected readonly combos = computed(() => {
    // Recompute when any input signal moves.
    this.selectedScripts(); this.rawText(); this.selectedClusters();
    this.customProvider(); this.customVoice();
    return this.textSources().length * this.voiceSources().length;
  });

  protected readonly totalChars = computed(() => {
    this.selectedScripts(); this.rawText(); this.selectedClusters();
    this.customProvider(); this.customVoice();
    const perText = this.textSources().map((t) =>
      t.rawText != null
        ? t.rawText.length
        : this.corpus.scripts().find((s) => s.id === t.scriptId)?.text?.length ?? 0,
    );
    return perText.reduce((sum, n) => sum + n, 0) * this.voiceSources().length;
  });

  protected readonly cost = computed(() => estimateCostUsd(this.totalChars()));

  constructor() {
    this.corpus.subscribe();
    this.clusters.subscribe();
    this.history.subscribe();
  }

  /**
   * Resolve the archived mp3 on demand — a page-load of 200 signed-URL
   * fetches would be slow and pointless when most rows are never replayed.
   * An aged-out file (the 30-day lifecycle) reports rather than plays.
   */
  protected async load(entryId: string, previewPath: string): Promise<void> {
    this.loadingPlayback.update((s) => new Set(s).add(entryId));
    try {
      const url = await getDownloadURL(ref(this.storage, previewPath));
      this.playbackUrls.update((m) => new Map(m).set(entryId, url));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.playbackErrors.update((m) =>
        new Map(m).set(
          entryId,
          message.includes('object-not-found')
            ? 'The audio has aged out of the 30-day archive.'
            : message,
        ),
      );
    } finally {
      this.loadingPlayback.update((s) => {
        const next = new Set(s);
        next.delete(entryId);
        return next;
      });
    }
  }

  protected toggleCluster(id: VoiceClusterId): void {
    const current = this.selectedClusters();
    this.selectedClusters.set(
      current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
    );
  }

  protected async run(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.results.set([]);
    try {
      // Sequential on purpose: auditions are for listening, not for hammering
      // the TTS quota, and the daily-cap errors stay attributable.
      for (const text of this.textSources()) {
        for (const voice of this.voiceSources()) {
          const request: PreviewSynthesisRequest = {
            ...(text.scriptId ? { scriptId: text.scriptId } : { rawText: text.rawText! }),
            ...(voice.clusterId ? { clusterId: voice.clusterId } : { voiceParams: voice.voiceParams! }),
            ...(voice.clusterId && this.styleOverride().trim()
              ? { stylePromptOverride: this.styleOverride().trim() }
              : {}),
          } as PreviewSynthesisRequest;
          const r = await this.backend.previewSynthesis(request);
          this.results.update((list) => [
            ...list,
            {
              label: `${text.label} × ${voice.label}`,
              url: base64ToObjectUrl(r.audioBase64),
              provider: r.resolved.provider,
              voice: r.resolved.voice,
              promptText: r.resolved.promptText,
              characters: r.resolved.characters,
            },
          ]);
          this.remaining.set(r.remainingDailyChars);
        }
      }
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
