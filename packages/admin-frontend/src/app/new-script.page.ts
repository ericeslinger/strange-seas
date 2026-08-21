import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { ScriptKind, ScriptMode, ScriptTag } from '@nightsky/schema';

import { ScriptTypesService } from './script-types.service';

import { BackendService } from './backend.service';

/** The id convention the corpus already uses: object__mode__kind__variant. */
export function composeScriptId(
  objectId: string,
  mode: string,
  kind: string,
  variant: string,
): string {
  return [objectId, mode, kind, variant].map((p) => p.trim()).join('__');
}

@Component({
  selector: 'app-new-script',
  imports: [FormsModule, RouterLink],
  template: `
    <p class="crumbs"><a routerLink="/scripts">← scripts</a></p>
    <h2>New script</h2>
    <section class="card">
      <div class="meta">
        <label>Object id <input name="objectId" [(ngModel)]="objectId" class="mono" placeholder="vega" /></label>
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
        <label>Variant <input name="variant" [(ngModel)]="variant" class="mono" /></label>
        <label class="wide">Title <input name="title" [(ngModel)]="title" /></label>
        <fieldset>
          <legend class="quiet">Tags</legend>
          @for (tag of tags(); track tag) {
            <label class="tag">
              <input type="checkbox" [checked]="selectedTags().includes(tag)" (change)="toggleTag(tag)" />
              {{ tag }}
            </label>
          }
        </fieldset>
      </div>
      <p class="quiet">Script id: <span class="mono">{{ scriptId() }}</span></p>
      <textarea name="body" [(ngModel)]="body" rows="12" placeholder="The words…"></textarea>
      <p class="quiet">
        Created as an unpublished draft — no phone sees it until you publish.
        A sleep-mode object with no sleep script is never heard at all.
      </p>
      <div class="row">
        <button class="primary" (click)="create()" [disabled]="busy() || !valid()">Create draft</button>
        @if (error()) { <span class="error">{{ error() }}</span> }
      </div>
    </section>
  `,
  styles: `
    .crumbs { margin: 0; }
    .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.75rem; align-items: end; }
    .meta label { display: grid; gap: 0.15rem; }
    .meta .wide { grid-column: 1 / -1; }
    fieldset { grid-column: 1 / -1; border: none; padding: 0; display: flex; gap: 1rem; }
    .tag { display: inline-flex; gap: 0.3rem; align-items: center; }
    textarea { width: 100%; font-family: var(--mono); line-height: 1.6; }
    .row { display: flex; gap: 0.75rem; align-items: center; }
  `,
})
export class NewScriptPage {
  private readonly backend = inject(BackendService);
  private readonly router = inject(Router);

  private readonly scriptTypes = inject(ScriptTypesService);

  /** ?objectId=… — the object detail page's "New script by hand" prefill. */
  readonly objectIdParam = input('', { alias: 'objectId' });

  constructor() {
    this.scriptTypes.subscribe();
    effect(() => {
      const prefill = this.objectIdParam();
      // untracked: the prefill must not fight the field once someone types in it.
      if (prefill && !untracked(this.objectId)) this.objectId.set(prefill);
    });
  }

  protected readonly tags = computed<ScriptTag[]>(() => this.scriptTypes.types().map((t) => t.id));

  protected readonly objectId = signal('');
  protected readonly mode = signal<ScriptMode>('sleep');
  protected readonly kind = signal<ScriptKind>('any');
  protected readonly variant = signal('01');
  protected readonly title = signal('');
  protected readonly selectedTags = signal<ScriptTag[]>(['dreamy']);
  protected readonly body = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly scriptId = computed(() =>
    composeScriptId(this.objectId(), this.mode(), this.kind(), this.variant()),
  );

  protected readonly valid = computed(
    () => !!this.objectId().trim() && !!this.title().trim() && !!this.body().trim(),
  );

  protected toggleTag(tag: ScriptTag): void {
    const current = this.selectedTags();
    this.selectedTags.set(
      current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag],
    );
  }

  protected async create(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.backend.createScript({
        id: this.scriptId(),
        objectId: this.objectId().trim(),
        mode: this.mode(),
        kind: this.kind(),
        variant: this.variant().trim(),
        tags: this.selectedTags(),
        lang: 'en-US',
        title: this.title().trim(),
        text: this.body(),
      });
      await this.router.navigate(['/scripts', this.scriptId()]);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
