import { Component, DestroyRef, Signal, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { ScriptKind, ScriptMode, ScriptTag } from '@nightsky/schema';

import { ScriptTypesService } from './script-types.service';

import { BackendService } from './backend.service';
import { CorpusService, ScriptRow, VersionRow } from './corpus.service';
import { estimateCostUsd } from './cost';
import { DiffComponent } from './diff.component';


/**
 * The editor (PLAN §8/M6): front-matter as real form controls, a monospace
 * body, versions with diff, and the two buttons that matter — Save draft
 * (invisible to phones) and Publish (bumps `revision`; every device
 * re-synthesises; the confirm dialog says so).
 */
@Component({
  selector: 'app-script-editor',
  imports: [FormsModule, RouterLink, DiffComponent],
  template: `
    @if (!head()) {
      <p class="quiet">Loading <span class="mono">{{ id() }}</span>…</p>
    } @else {
      <p class="crumbs"><a routerLink="/scripts">← scripts</a></p>
      <div class="bar">
        <h2 class="mono">{{ id() }}</h2>
        <span [class]="'state ' + stateClass()">{{ state() }}</span>
      </div>

      <section class="card">
        <h3>Front matter</h3>
        <div class="meta">
          <label>Title <input name="title" [(ngModel)]="title" /></label>
          <label>Object id <input name="objectId" [(ngModel)]="objectId" class="mono" /></label>
          <label>Mode
            <select name="mode" [(ngModel)]="mode">
              <option value="sleep">sleep</option>
              <option value="stargazing">stargazing</option>
              <option value="any">any</option>
            </select>
          </label>
          <label>Kind
            <select name="kind" [(ngModel)]="kind">
              <option value="any">any</option>
              <option value="rising">rising</option>
              <option value="culminating">culminating</option>
              <option value="descending">descending</option>
            </select>
          </label>
          <fieldset>
            <legend class="quiet">Tags</legend>
            @for (tag of tags(); track tag) {
              <label class="tag">
                <input
                  type="checkbox"
                  [checked]="selectedTags().includes(tag)"
                  (change)="toggleTag(tag)"
                />
                {{ tag }}
              </label>
            }
          </fieldset>
        </div>
        <div class="row">
          <button (click)="saveMetadata()" [disabled]="busy()">Save metadata</button>
          <span class="quiet">Never re-bills a device — metadata edits do not touch revision.</span>
        </div>
      </section>

      <section class="card">
        <h3>Body</h3>
        <textarea name="body" [(ngModel)]="body" rows="14" spellcheck="true"></textarea>
        <p class="quiet">
          {{ body().length }} characters ·
          ≈ \${{ cost().toFixed(4) }} per voice to synthesise
        </p>
        <div class="row">
          <button (click)="onSaveDraft()" [disabled]="busy() || !body().trim()">Save draft</button>
          <button class="primary" (click)="onPublish()" [disabled]="busy() || !canPublish()">
            Publish{{ dirty() ? ' (saves draft first)' : '' }}
          </button>
          @if (head()?.enabled === false) {
            <button (click)="onToggleEnabled(true)" [disabled]="busy()">Enable</button>
          } @else {
            <button (click)="onToggleEnabled(false)" [disabled]="busy()">Disable</button>
          }
        </div>
        @if (message()) { <p class="quiet">{{ message() }}</p> }
        @if (error()) { <p class="error">{{ error() }}</p> }
      </section>

      <section class="card">
        <h3>Versions</h3>
        <div class="row">
          <label>Compare
            <select name="diffFrom" [(ngModel)]="diffFrom">
              @for (v of versions(); track v.id) { <option [value]="v.id">{{ v.id }}</option> }
            </select>
          </label>
          <label>with
            <select name="diffTo" [(ngModel)]="diffTo">
              @for (v of versions(); track v.id) { <option [value]="v.id">{{ v.id }}</option> }
            </select>
          </label>
          <label class="tag">
            <input
              type="checkbox"
              name="wordDiff"
              [ngModel]="diffMode() === 'words'"
              (ngModelChange)="diffMode.set($event ? 'words' : 'split')"
            />
            word diff
          </label>
        </div>
        @if (diffPair(); as pair) {
          <app-diff [before]="pair.before" [after]="pair.after" [mode]="diffMode()" />
        }
        <table>
          <thead>
            <tr><th>version</th><th>author</th><th>when</th><th>notes</th><th></th></tr>
          </thead>
          <tbody>
            @for (v of versions(); track v.id) {
              <tr>
                <td class="mono">
                  {{ v.id }}
                  @if (v.id === head()?.publishedVersionId) { <span class="quiet">· published</span> }
                  @if (v.id === head()?.draftVersionId) { <span class="quiet">· draft</span> }
                </td>
                <td>
                  {{ v.authorKind }}
                  @if (v.model) { <span class="quiet">({{ v.model }})</span> }
                </td>
                <td class="quiet">{{ v.createdAt.slice(0, 16).replace('T', ' ') }}</td>
                <td class="quiet">{{ v.notes }}</td>
                <td>
                  @if (v.id !== head()?.publishedVersionId) {
                    <button class="link" (click)="onRollback(v.id)" [disabled]="busy()">
                      publish this version
                    </button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }
  `,
  styles: `
    .crumbs { margin: 0; }
    .bar { display: flex; gap: 1rem; align-items: baseline; }
    .state { font-size: 0.85rem; }
    .state.live { color: var(--ok); }
    .state.warn { color: var(--accent); }
    .state.off { color: var(--danger); }
    .meta { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr; gap: 0.75rem; align-items: end; }
    .meta label { display: grid; gap: 0.15rem; }
    fieldset { grid-column: 1 / -1; border: none; padding: 0; display: flex; gap: 1rem; }
    .tag { display: inline-flex; gap: 0.3rem; align-items: center; }
    textarea { width: 100%; font-family: var(--mono); line-height: 1.6; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.5rem; flex-wrap: wrap; }
  `,
})
export class ScriptEditorPage {
  protected readonly corpus = inject(CorpusService);
  private readonly backend = inject(BackendService);
  private readonly destroyRef = inject(DestroyRef);

  readonly id = input.required<string>();

  private readonly scriptTypes = inject(ScriptTypesService);
  /** The live registry (M15), plus any tag already on the doc so nothing is uncheckable. */
  protected readonly tags = computed<ScriptTag[]>(() => {
    const known = this.scriptTypes.types().map((t) => t.id);
    const onDoc = this.selectedTags().filter((t) => !known.includes(t));
    return [...known, ...onDoc];
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);

  protected readonly head = computed<ScriptRow | undefined>(() =>
    this.corpus.scripts().find((s) => s.id === this.id()),
  );

  private versionsSignal: Signal<VersionRow[]> | null = null;
  protected readonly versionsReady = signal(false);
  protected versions(): VersionRow[] {
    return this.versionsReady() && this.versionsSignal ? this.versionsSignal() : [];
  }

  // Form state, hydrated once from Firestore and then owned by the user.
  protected readonly title = signal('');
  protected readonly objectId = signal('');
  protected readonly mode = signal<ScriptMode>('sleep');
  protected readonly kind = signal<ScriptKind>('any');
  protected readonly selectedTags = signal<ScriptTag[]>([]);
  protected readonly body = signal('');
  private hydratedMeta = false;
  private hydratedBody = false;

  protected readonly diffFrom = signal('');
  protected readonly diffTo = signal('');
  // Side-by-side is the default: a script update is usually a full rewrite (N8).
  protected readonly diffMode = signal<'split' | 'words'>('split');

  constructor() {
    this.scriptTypes.subscribe();
    this.corpus.subscribe();

    // The route param is stable for the life of the page; start the versions
    // listener as soon as it is readable.
    effect(() => {
      const id = this.id();
      if (id && !this.versionsSignal) {
        const watch = this.corpus.watchVersions(id);
        this.versionsSignal = watch.versions;
        this.versionsReady.set(true);
        this.destroyRef.onDestroy(watch.stop);
      }
    });

    // Hydrate the metadata form the first time the head arrives.
    effect(() => {
      const head = this.head();
      if (head && !this.hydratedMeta) {
        this.hydratedMeta = true;
        this.title.set(head.title ?? head.id);
        this.objectId.set(head.objectId ?? '');
        this.mode.set((head.mode as ScriptMode) ?? 'sleep');
        this.kind.set((head.kind as ScriptKind) ?? 'any');
        this.selectedTags.set((head.tags as ScriptTag[]) ?? []);
      }
    });

    // Hydrate the body from the draft version once versions arrive.
    effect(() => {
      const draft = this.draftVersion();
      if (draft && !this.hydratedBody) {
        this.hydratedBody = true;
        this.body.set(draft.text);
      }
    });

    // Default the diff to published → draft once both exist.
    effect(() => {
      const head = this.head();
      if (head && this.versions().length > 0 && !this.diffFrom() && !this.diffTo()) {
        this.diffFrom.set(head.publishedVersionId ?? this.versions()[this.versions().length - 1].id);
        this.diffTo.set(head.draftVersionId ?? this.versions()[0].id);
      }
    });
  }

  protected readonly draftVersion = computed(() =>
    this.versions().find((v) => v.id === this.head()?.draftVersionId),
  );

  /** The body differs from the saved draft — publishing will save it first. */
  protected readonly dirty = computed(() => {
    const draft = this.draftVersion();
    return !!draft && this.hydratedBody && this.body() !== draft.text;
  });

  protected readonly canPublish = computed(() => {
    const head = this.head();
    if (!head) return false;
    return this.dirty() || head.draftVersionId !== head.publishedVersionId || !head.publishedVersionId;
  });

  protected readonly cost = computed(() => estimateCostUsd(this.body().length));

  protected state(): string {
    const head = this.head();
    if (!head) return '';
    if (head.enabled === false) return head.publishedVersionId ? 'disabled' : 'never published';
    if (head.draftVersionId !== head.publishedVersionId) return 'draft ahead of published';
    return `live · revision ${head.revision}`;
  }
  protected stateClass(): string {
    const s = this.state();
    if (s.startsWith('live')) return 'live';
    if (s === 'disabled') return 'off';
    return 'warn';
  }

  protected readonly diffPair = computed(() => {
    const from = this.versions().find((v) => v.id === this.diffFrom());
    const to = this.versions().find((v) => v.id === this.diffTo());
    if (!from || !to || from.id === to.id) return null;
    return { before: from.text, after: to.text };
  });

  protected toggleTag(tag: ScriptTag): void {
    const current = this.selectedTags();
    this.selectedTags.set(
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag],
    );
  }

  protected async saveMetadata(): Promise<void> {
    await this.run(async () => {
      await this.backend.updateScriptMetadata({
        id: this.id(),
        title: this.title(),
        objectId: this.objectId(),
        mode: this.mode(),
        kind: this.kind(),
        tags: this.selectedTags(),
      });
      this.message.set('Metadata saved. No device re-bills for this.');
    });
  }

  protected async onSaveDraft(): Promise<void> {
    await this.run(async () => {
      const r = await this.backend.saveDraft({ id: this.id(), text: this.body() });
      this.message.set(`Draft saved as ${r.versionId}. Phones see nothing yet.`);
    });
  }

  protected async onPublish(): Promise<void> {
    const ok = window.confirm(
      'Publish bumps revision: every device re-synthesises this script, at ' +
        `≈ $${this.cost().toFixed(4)} per voice. Publish?`,
    );
    if (!ok) return;
    await this.run(async () => {
      if (this.dirty()) {
        await this.backend.saveDraft({ id: this.id(), text: this.body() });
      }
      const r = await this.backend.publishScript({ id: this.id() });
      this.message.set(`Published ${r.publishedVersionId} at revision ${r.revision}.`);
    });
  }

  protected async onRollback(versionId: string): Promise<void> {
    const ok = window.confirm(
      `Publish ${versionId} in place of the current published version? ` +
        'This is a publish — revision bumps and devices re-synthesise.',
    );
    if (!ok) return;
    await this.run(async () => {
      const r = await this.backend.rollbackScript({ id: this.id(), versionId });
      this.message.set(`Rolled back to ${versionId}; revision is now ${r.revision}.`);
    });
  }

  protected async onToggleEnabled(enabled: boolean): Promise<void> {
    await this.run(async () => {
      await this.backend.setScriptEnabled({ id: this.id(), enabled });
      this.message.set(enabled ? 'Enabled.' : 'Disabled — invisible to every phone.');
    });
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      await work();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
