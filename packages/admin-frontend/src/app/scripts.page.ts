import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { CorpusService, ScriptRow } from './corpus.service';

/** What a row is, at a glance. */
export function stateOf(script: ScriptRow): string {
  if (script.enabled === false) return 'disabled';
  if (script.latestVersion == null) return 'unmigrated';
  if (!script.publishedVersionId) return 'never published';
  if (script.draftVersionId && script.draftVersionId !== script.publishedVersionId) {
    return 'draft ahead';
  }
  return 'live';
}

/**
 * The corpus list: filter, sort, and full-text search — client-side over the
 * loaded corpus, deliberately (PLAN §3: no Algolia for text that fits in a tab).
 */
@Component({
  selector: 'app-scripts',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="bar">
      <h2>Scripts</h2>
      <a routerLink="/scripts/new"><button class="primary">New script</button></a>
    </div>
    @if (corpus.error(); as error) {
      <p class="error">{{ error }}</p>
    } @else if (corpus.loading()) {
      <p class="quiet">Loading the corpus…</p>
    } @else {
      <div class="filters">
        <input
          placeholder="Search title, object and full text…"
          [(ngModel)]="search"
          name="search"
          aria-label="Search scripts"
        />
        <select [(ngModel)]="modeFilter" name="modeFilter" aria-label="Filter by mode">
          <option value="">any mode</option>
          <option value="sleep">sleep</option>
          <option value="stargazing">stargazing</option>
          <option value="any">mode: any</option>
        </select>
        <select [(ngModel)]="tagFilter" name="tagFilter" aria-label="Filter by tag">
          <option value="">any tag</option>
          @for (tag of allTags(); track tag) {
            <option [value]="tag">{{ tag }}</option>
          }
        </select>
        <span class="quiet">{{ filtered().length }} of {{ corpus.scripts().length }} scripts</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>id</th>
            <th>title</th>
            <th>mode</th>
            <th>kind</th>
            <th>tags</th>
            <th>rev</th>
            <th>state</th>
          </tr>
        </thead>
        <tbody>
          @for (script of filtered(); track script.id) {
            <tr>
              <td class="mono"><a [routerLink]="['/scripts', script.id]">{{ script.id }}</a></td>
              <td>{{ script.title }}</td>
              <td>{{ script.mode }}</td>
              <td>{{ script.kind }}</td>
              <td class="quiet">{{ script.tags?.join(', ') }}</td>
              <td>{{ script.revision }}</td>
              <td>
                @switch (stateOf(script)) {
                  @case ('disabled') { <span class="error">disabled</span> }
                  @case ('draft ahead') { <span class="draft">draft ahead</span> }
                  @case ('never published') { <span class="draft">never published</span> }
                  @default { <span class="quiet">{{ stateOf(script) }}</span> }
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="quiet">Nothing matches.</td></tr>
          }
        </tbody>
      </table>
    }
  `,
  styles: `
    .bar { display: flex; justify-content: space-between; align-items: baseline; }
    .filters { display: flex; gap: 0.75rem; align-items: baseline; margin: 0.5rem 0 1rem; }
    .filters input { flex: 1; max-width: 24rem; }
    .draft { color: var(--accent); }
  `,
})
export class ScriptsPage {
  protected readonly corpus = inject(CorpusService);
  protected readonly stateOf = stateOf;

  protected readonly search = signal('');
  protected readonly modeFilter = signal('');
  protected readonly tagFilter = signal('');

  protected readonly allTags = computed(() =>
    [...new Set(this.corpus.scripts().flatMap((s) => s.tags ?? []))].sort(),
  );

  protected readonly filtered = computed(() => {
    const needle = this.search().trim().toLowerCase();
    const mode = this.modeFilter();
    const tag = this.tagFilter();
    return this.corpus.scripts().filter((s) => {
      if (mode && s.mode !== mode) return false;
      if (tag && !(s.tags ?? []).includes(tag)) return false;
      if (!needle) return true;
      return [s.id, s.title, s.objectId, s.text]
        .some((field) => field?.toLowerCase().includes(needle));
    });
  });

  constructor() {
    this.corpus.subscribe();
  }
}
