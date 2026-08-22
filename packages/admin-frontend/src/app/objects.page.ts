import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { CorpusService } from './corpus.service';
import { sleepAudibleObjectIds } from './health.page';

/**
 * Search that resolves the names people actually use (PLAN §1 N7): "the Wild
 * Duck Cluster" is an alias on m11, "NGC 1952" a designation on m1 — and the
 * designation values are sometimes numbers, so everything goes through String.
 */
export function matchesObject(o: CatalogObjectRow, needle: string): boolean {
  if (!needle) return true;
  const fields = [
    o.id,
    o.displayName,
    ...(o.aliases ?? []),
    ...Object.values(o.catalog ?? {}).filter((v) => v != null).map((v) => String(v)),
  ];
  return fields.some((f) => f?.toLowerCase().includes(needle));
}

export interface ObjectFilters {
  needle: string;
  kind: string;
  /** '' or '1'..'6' — the select's string value for the numeric tier. */
  tier: string;
  scripted: '' | 'has-scripts' | 'silent';
}

/** The 1..6 spend ranks, labelled for the filter dropdown. */
export const TIER_LABELS: Record<number, string> = {
  1: '1 · named Messier + planets',
  2: '2 · well-known stars & shapes',
  3: '3 · the northern rest',
  4: '4 · named Messier (southern)',
  5: '5 · well-known (southern)',
  6: '6 · the southern rest',
};

export function filterObjects(
  objects: CatalogObjectRow[],
  filters: ObjectFilters,
  scriptCounts: Map<string, number>,
  sleepAudible: Set<string>,
): CatalogObjectRow[] {
  return objects.filter((o) => {
    if (filters.kind && o.kind !== filters.kind) return false;
    if (filters.tier && String(o.tier) !== filters.tier) return false;
    if (filters.scripted === 'has-scripts' && !scriptCounts.has(o.id)) return false;
    if (filters.scripted === 'silent' && sleepAudible.has(o.id)) return false;
    return matchesObject(o, filters.needle);
  });
}

/**
 * The catalogue by object (PLAN §1 N7) — the first consumer of
 * `catalogObjects/`. At 688 objects the silent majority is the scriptwriting
 * backlog, so this list is a queue as much as an index: Health links here
 * with ?filter=silent, and "silent" means what Health means by it (no
 * published, enabled, sleep-audible script).
 */
@Component({
  selector: 'app-objects',
  imports: [FormsModule, RouterLink],
  template: `
    <h2>Objects</h2>
    @if (catalog.error(); as error) {
      <p class="error">{{ error }}</p>
    } @else if (catalog.loading() || corpus.loading()) {
      <p class="quiet">Loading the catalogue…</p>
    } @else {
      <div class="filters">
        <input
          placeholder="Search names, aliases and designations…"
          [(ngModel)]="search"
          name="search"
          aria-label="Search objects"
        />
        <select [(ngModel)]="kindFilter" name="kindFilter" aria-label="Filter by kind">
          <option value="">any kind</option>
          @for (kind of allKinds(); track kind) {
            <option [value]="kind">{{ kind.toLowerCase() }}</option>
          }
        </select>
        <select [(ngModel)]="tierFilter" name="tierFilter" aria-label="Filter by tier">
          <option value="">any tier</option>
          @for (tier of allTiers(); track tier) {
            <option [value]="String(tier)">{{ tierLabel(tier) }}</option>
          }
        </select>
        <select [(ngModel)]="scriptedFilter" name="scriptedFilter" aria-label="Filter by script state">
          <option value="">scripted or not</option>
          <option value="has-scripts">has scripts</option>
          <option value="silent">silent</option>
        </select>
        <span class="quiet">{{ filtered().length }} of {{ catalog.objects().length }} objects</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>id</th>
            <th>name</th>
            <th>kind</th>
            <th>tier</th>
            <th>mag</th>
            <th>constellation</th>
            <th>scripts</th>
          </tr>
        </thead>
        <tbody>
          @for (object of filtered(); track object.id) {
            <tr>
              <td class="mono"><a [routerLink]="['/objects', object.id]">{{ object.id }}</a></td>
              <td>{{ object.displayName }}</td>
              <td class="quiet">{{ object.kind?.toLowerCase() }}</td>
              <td class="quiet">{{ object.tier }}</td>
              <td class="quiet">{{ object.magnitude }}</td>
              <td class="quiet">{{ object.constellation }}</td>
              <td>
                @if (scriptCounts().get(object.id); as count) {
                  {{ count }}
                  @if (!sleepAudible().has(object.id)) { <span class="draft">· still silent</span> }
                } @else {
                  <span class="quiet">—</span>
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
    .filters { display: flex; gap: 0.75rem; align-items: baseline; margin: 0.5rem 0 1rem; flex-wrap: wrap; }
    .filters input { flex: 1; max-width: 24rem; min-width: 14rem; }
    .draft { color: var(--accent); }
  `,
})
export class ObjectsPage {
  protected readonly catalog = inject(CatalogObjectsService);
  protected readonly corpus = inject(CorpusService);

  /** Bound from the query string (?filter=silent) — Health's deep link. */
  readonly filter = input('');

  protected readonly search = signal('');
  protected readonly kindFilter = signal('');
  protected readonly tierFilter = signal('');
  protected readonly scriptedFilter = signal<ObjectFilters['scripted']>('');

  protected readonly allKinds = computed(() =>
    [...new Set(this.catalog.objects().map((o) => o.kind).filter((k): k is string => !!k))].sort(),
  );

  // 1..6 is already the priority order — tier 1 is where the scriptgen spend goes first.
  protected readonly allTiers = computed(() =>
    [1, 2, 3, 4, 5, 6].filter((t) => this.catalog.objects().some((o) => o.tier === t)),
  );

  protected readonly String = String;

  protected tierLabel(tier: number): string {
    return TIER_LABELS[tier] ?? String(tier);
  }

  protected readonly scriptCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const script of this.corpus.scripts()) {
      if (!script.objectId) continue;
      counts.set(script.objectId, (counts.get(script.objectId) ?? 0) + 1);
    }
    return counts;
  });

  protected readonly sleepAudible = computed(() =>
    sleepAudibleObjectIds(this.corpus.scripts()),
  );

  protected readonly filtered = computed(() =>
    filterObjects(
      this.catalog.objects(),
      {
        needle: this.search().trim().toLowerCase(),
        kind: this.kindFilter(),
        tier: this.tierFilter(),
        scripted: this.scriptedFilter(),
      },
      this.scriptCounts(),
      this.sleepAudible(),
    ),
  );

  constructor() {
    this.catalog.subscribe();
    this.corpus.subscribe();
    // Hydrate the script-state filter from the query param; the select stays
    // the user's afterwards (the effect only re-fires if the param changes).
    effect(() => {
      const f = this.filter();
      if (f === 'silent' || f === 'has-scripts') this.scriptedFilter.set(f);
    });
  }
}
