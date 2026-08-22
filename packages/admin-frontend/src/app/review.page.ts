import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { BackendService } from './backend.service';
import { CorpusService, ScriptRow } from './corpus.service';

/**
 * Read what was written, publish what is good.
 *
 * The task a corpus build creates, and the one the console had no shape for: `startCorpusBatch`
 * or `write_fixtures.mjs` leaves a couple of hundred drafts, every one of them inaudible until
 * somebody says so, and saying so through the script editor is a couple of hundred page loads.
 * That is not a review workflow — it is a way of not reviewing, and the whole point of leaving
 * agent output disabled is that a person actually reads it.
 *
 * So: every never-published draft, its text on the page, a checkbox each. Nothing here can
 * disable or delete; the only verb is publish, because the drafts are already harmless and the
 * decision being made is the one that stops them being harmless.
 */
@Component({
  selector: 'app-review',
  imports: [FormsModule, RouterLink],
  template: `
    <h2>Review</h2>
    <p class="quiet">
      Drafts nobody has published. Nothing here can be heard yet — publishing is what makes it
      audible, and the first publish also enables the script.
    </p>

    @if (corpus.error(); as error) {
      <p class="error">{{ error }}</p>
    } @else if (corpus.loading()) {
      <p class="quiet">Loading…</p>
    } @else {
      <div class="filters">
        <input
          placeholder="Search the text, the object or the id…"
          [(ngModel)]="search"
          name="search"
          aria-label="Search drafts"
        />
        <label class="pick">
          <input
            type="checkbox"
            [checked]="allShownSelected()"
            (change)="toggleAllShown()"
            aria-label="Select every draft shown"
          />
          select all {{ shown().length }}
        </label>
        <span class="quiet">{{ selected().size }} selected of {{ drafts().length }} unpublished</span>
        <button class="primary" [disabled]="busy() || selected().size === 0" (click)="publish()">
          {{ busy() ? 'publishing…' : 'Publish ' + selected().size }}
        </button>
        @if (note()) { <span class="quiet">{{ note() }}</span> }
      </div>

      @for (group of grouped(); track group.objectId) {
        <section class="group">
          <h3>
            <a [routerLink]="['/objects', group.objectId]">{{ group.objectId }}</a>
            <span class="quiet">{{ group.rows.length }} unpublished</span>
          </h3>
          @for (row of group.rows; track row.id) {
            <label class="draft-row">
              <input
                type="checkbox"
                [checked]="selected().has(row.id)"
                (change)="toggle(row.id)"
                [attr.aria-label]="'Select ' + row.id"
              />
              <span class="mono variant">{{ row.variant }}</span>
              <span class="text">{{ row.text }}</span>
            </label>
          }
        </section>
      } @empty {
        <p class="quiet">
          @if (drafts().length) { Nothing matches that search. } @else { Everything is published. }
        </p>
      }

      @if (failures().length) {
        <section class="group">
          <h3>Would not publish</h3>
          @for (failure of failures(); track failure.id) {
            <p class="error mono">{{ failure.id }} — {{ failure.reason }}</p>
          }
        </section>
      }
    }
  `,
  styles: `
    .filters { display: flex; gap: 0.75rem; align-items: baseline; margin: 0.5rem 0 1rem; flex-wrap: wrap; }
    .filters input { flex: 1; max-width: 24rem; min-width: 14rem; }
    .pick { display: inline-flex; gap: 0.3rem; align-items: baseline; white-space: nowrap; }
    .group { margin-bottom: 1.5rem; }
    .group h3 { display: flex; gap: 0.75rem; align-items: baseline; margin-bottom: 0.25rem; }
    .draft-row { display: flex; gap: 0.6rem; align-items: baseline; padding: 0.2rem 0; }
    .draft-row .variant { min-width: 6rem; }
    .draft-row .text { flex: 1; }
  `,
})
export class ReviewPage {
  protected readonly corpus = inject(CorpusService);
  private readonly backend = inject(BackendService);

  protected readonly search = signal('');
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly note = signal('');
  protected readonly failures = signal<Array<{ id: string; reason: string }>>([]);

  /**
   * Never published, as opposed to unpublished-right-now. A script that was published and then
   * rolled back is a different situation with a different verb, and it belongs to whoever rolled
   * it back rather than to a bulk press.
   */
  protected readonly drafts = computed(() =>
    this.corpus.scripts().filter((s) => !s.publishedVersionId && (s.text ?? '').trim()),
  );

  protected readonly shown = computed(() => {
    const needle = this.search().trim().toLowerCase();
    if (!needle) return this.drafts();
    return this.drafts().filter((s) =>
      [s.id, s.objectId, s.text].some((f) => f?.toLowerCase().includes(needle)),
    );
  });

  protected readonly grouped = computed(() => {
    const groups = new Map<string, ScriptRow[]>();
    for (const row of this.shown()) {
      const key = row.objectId ?? '(no object)';
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups.entries()]
      .map(([objectId, rows]) => ({
        objectId,
        rows: [...rows].sort((a, b) => (a.variant ?? '').localeCompare(b.variant ?? '')),
      }))
      .sort((a, b) => a.objectId.localeCompare(b.objectId));
  });

  protected readonly allShownSelected = computed(() => {
    const shown = this.shown();
    return shown.length > 0 && shown.every((s) => this.selected().has(s.id));
  });

  protected toggle(id: string): void {
    const next = new Set(this.selected());
    next.has(id) ? next.delete(id) : next.add(id);
    this.selected.set(next);
  }

  /** Adds rather than replaces, so two searches can be reviewed into one press. */
  protected toggleAllShown(): void {
    const next = new Set(this.selected());
    if (this.allShownSelected()) {
      for (const s of this.shown()) next.delete(s.id);
    } else {
      for (const s of this.shown()) next.add(s.id);
    }
    this.selected.set(next);
  }

  protected async publish(): Promise<void> {
    this.busy.set(true);
    this.note.set('');
    this.failures.set([]);
    try {
      const result = await this.backend.publishScripts({ ids: [...this.selected()] });
      this.failures.set(result.failed);
      this.note.set(
        `${result.published.length} published` +
          (result.failed.length ? `, ${result.failed.length} would not` : ''),
      );
      // Only the ones that went live leave the selection. What failed stays ticked, because
      // it is what the next press is for.
      const stillSelected = new Set(this.selected());
      for (const id of result.published) stillSelected.delete(id);
      this.selected.set(stillSelected);
    } catch (error) {
      this.note.set(error instanceof Error ? error.message : String(error));
    } finally {
      this.busy.set(false);
    }
  }

  constructor() {
    this.corpus.subscribe();
  }
}
