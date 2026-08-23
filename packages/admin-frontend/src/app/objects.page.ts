import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { MAX_CORPUS_BATCH_RUNS } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { CorpusService } from './corpus.service';
import { sleepAudibleObjectIds } from './health.page';
import { ScriptTypesService } from './script-types.service';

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
  /** '' or a constellation name. The scope the writer pipeline is driven by (N13). */
  constellation: string;
  scripted: '' | 'has-scripts' | 'silent';
}

/** The sortable columns. `scripts` sorts on the count, which is not a field on the row. */
export type SortKey = 'id' | 'displayName' | 'kind' | 'tier' | 'magnitude' | 'constellation' | 'scripts';

/**
 * Sort the rows for display. Nulls always sink, in both directions: an object with no
 * constellation is not "before Andromeda", it is missing, and burying it under a descending sort
 * would hide the seven that have none (Moon and the planets) exactly when you are looking for
 * gaps. Numbers compare as numbers; everything else compares as a locale string, so `m10` does
 * not land between `m1` and `m2`.
 */
export function sortObjects(
  rows: CatalogObjectRow[],
  key: SortKey | '',
  dir: 'asc' | 'desc',
  scriptCounts: Map<string, number>,
): CatalogObjectRow[] {
  if (!key) return rows;
  const value = (o: CatalogObjectRow): string | number | null | undefined =>
    key === 'scripts' ? scriptCounts.get(o.id) ?? 0 : (o[key] as string | number | null | undefined);
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
    return String(x).localeCompare(String(y), undefined, { numeric: true }) * sign;
  });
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
    if (filters.constellation && o.constellation !== filters.constellation) return false;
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
        <select
          [(ngModel)]="constellationFilter"
          name="constellationFilter"
          aria-label="Filter by constellation"
        >
          <option value="">any constellation</option>
          @for (c of allConstellations(); track c) {
            <option [value]="c">{{ c }}</option>
          }
        </select>
        <select [(ngModel)]="scriptedFilter" name="scriptedFilter" aria-label="Filter by script state">
          <option value="">scripted or not</option>
          <option value="has-scripts">has scripts</option>
          <option value="silent">silent</option>
        </select>
        <span class="quiet">{{ filtered().length }} of {{ catalog.objects().length }} objects</span>
      </div>

      <!--
        The corpus build. It sits under the filters because that is what it acts on: whatever
        the filters have narrowed to is what "select all" means, so the way to write the tier-1
        historical scripts is to filter to tier 1, tick historical, and press.
      -->
      <div class="build">
        <label class="pick">
          <input
            type="checkbox"
            [checked]="allFilteredSelected()"
            (change)="toggleAllFiltered()"
            aria-label="Select every object the filters show"
          />
          select all {{ filtered().length }}
        </label>
        <span class="quiet">{{ selected().size }} selected</span>
        <span class="types">
          @for (type of types.enabledTypes(); track type.id) {
            <label class="pick">
              <input type="checkbox" [checked]="chosenTypes().has(type.id)" (change)="toggleType(type.id)" />
              {{ type.label }}
            </label>
          }
        </span>
        <label class="pick">
          <input type="checkbox" [checked]="skipExisting()" (change)="skipExisting.set(!skipExisting())" />
          skip what exists
        </label>
        <button
          class="primary"
          [disabled]="busy() || plannedRuns() === 0 || plannedRuns() > MAX_RUNS"
          (click)="writeScripts()"
        >
          {{ busy() ? 'starting…' : 'Write ' + plannedRuns() + ' scripts' }}
        </button>
        @if (plannedRuns() > MAX_RUNS) {
          <span class="draft">
            {{ plannedRuns() }} is over the {{ MAX_RUNS }}-per-press limit — narrow the filter or
            pick fewer types.
          </span>
        }
        @if (note()) { <span class="quiet">{{ note() }}</span> }
      </div>
      <table>
        <thead>
          <tr>
            <th></th>
            @for (col of COLUMNS; track col.key) {
              <th>
                <button class="sort" (click)="sortBy(col.key)" [attr.aria-label]="'Sort by ' + col.label">
                  {{ col.label }}<span class="arrow">{{ sortArrow(col.key) }}</span>
                </button>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (object of filtered(); track object.id) {
            <tr>
              <td>
                <input
                  type="checkbox"
                  [checked]="selected().has(object.id)"
                  (change)="toggle(object.id)"
                  [attr.aria-label]="'Select ' + object.displayName"
                />
              </td>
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
            <tr><td colspan="8" class="quiet">Nothing matches.</td></tr>
          }
        </tbody>
      </table>
    }
  `,
  styles: `
    .filters { display: flex; gap: 0.75rem; align-items: baseline; margin: 0.5rem 0 1rem; flex-wrap: wrap; }
    .filters input { flex: 1; max-width: 24rem; min-width: 14rem; }
    .draft { color: var(--accent); }
    .build { display: flex; gap: 0.75rem; align-items: baseline; margin: 0 0 1rem; flex-wrap: wrap; }
    .build .types { display: flex; gap: 0.75rem; flex-wrap: wrap; }
    .pick { display: inline-flex; gap: 0.3rem; align-items: baseline; white-space: nowrap; }
    th .sort {
      background: none; border: 0; padding: 0; font: inherit; color: inherit;
      cursor: pointer; display: inline-flex; gap: 0.2rem; align-items: baseline;
    }
    th .sort:hover { text-decoration: underline; }
    /* Fixed-width so the header does not jump as the arrow appears and disappears. */
    th .arrow { display: inline-block; width: 0.8em; color: var(--accent); }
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
  protected readonly constellationFilter = signal('');
  protected readonly scriptedFilter = signal<ObjectFilters['scripted']>('');

  protected readonly sortKey = signal<SortKey | ''>('');
  protected readonly sortDir = signal<'asc' | 'desc'>('asc');

  protected readonly COLUMNS: { key: SortKey; label: string }[] = [
    { key: 'id', label: 'id' },
    { key: 'displayName', label: 'name' },
    { key: 'kind', label: 'kind' },
    { key: 'tier', label: 'tier' },
    { key: 'magnitude', label: 'mag' },
    { key: 'constellation', label: 'constellation' },
    { key: 'scripts', label: 'scripts' },
  ];

  /** Click a new column to sort by it ascending; click the sorted one to reverse it. */
  protected sortBy(key: SortKey): void {
    if (this.sortKey() === key) {
      this.sortDir.set(this.sortDir() === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortKey.set(key);
      this.sortDir.set('asc');
    }
  }

  protected sortArrow(key: SortKey): string {
    if (this.sortKey() !== key) return '';
    return this.sortDir() === 'asc' ? '\u2191' : '\u2193';
  }

  protected readonly allConstellations = computed(() =>
    [...new Set(
      this.catalog.objects().map((o) => o.constellation).filter((c): c is string => !!c),
    )].sort(),
  );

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

  /**
   * Filtered *and* sorted, in one signal on purpose. Select-all and the "N of M" count both read
   * this, and the corpus build acts on the selection — so if sorting were a separate view over a
   * differently-ordered `filtered()`, the rows you see and the rows you build would be two
   * different lists. Sorting only reorders, so they stay the same set.
   */
  protected readonly filtered = computed(() =>
    sortObjects(
      filterObjects(
        this.catalog.objects(),
        {
          needle: this.search().trim().toLowerCase(),
          kind: this.kindFilter(),
          tier: this.tierFilter(),
          constellation: this.constellationFilter(),
          scripted: this.scriptedFilter(),
        },
        this.scriptCounts(),
        this.sleepAudible(),
      ),
      this.sortKey(),
      this.sortDir(),
      this.scriptCounts(),
    ),
  );

  // --- the corpus build ---------------------------------------------------------------

  private readonly backend = inject(BackendService);
  protected readonly types = inject(ScriptTypesService);

  protected readonly MAX_RUNS = MAX_CORPUS_BATCH_RUNS;
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly chosenTypes = signal<ReadonlySet<string>>(new Set());
  protected readonly skipExisting = signal(true);
  protected readonly busy = signal(false);
  protected readonly note = signal('');

  protected toggle(id: string): void {
    const next = new Set(this.selected());
    next.has(id) ? next.delete(id) : next.add(id);
    this.selected.set(next);
  }

  protected toggleType(id: string): void {
    const next = new Set(this.chosenTypes());
    next.has(id) ? next.delete(id) : next.add(id);
    this.chosenTypes.set(next);
  }

  protected readonly allFilteredSelected = computed(() => {
    const shown = this.filtered();
    return shown.length > 0 && shown.every((o) => this.selected().has(o.id));
  });

  /**
   * Select-all acts on the *filtered* set and adds to the selection rather than replacing it,
   * so two filters can be combined into one build — tier 1, then search "nebula" — which is
   * the thing a replace would silently undo.
   */
  protected toggleAllFiltered(): void {
    const next = new Set(this.selected());
    if (this.allFilteredSelected()) {
      for (const o of this.filtered()) next.delete(o.id);
    } else {
      for (const o of this.filtered()) next.add(o.id);
    }
    this.selected.set(next);
  }

  /**
   * Objects × types, minus what already exists. Computed here as well as on the server
   * because the number is the decision: "write 12 scripts" and "write 900" are different
   * presses, and finding out which after the fact is not a choice.
   */
  protected readonly plannedRuns = computed(() => {
    const types = [...this.chosenTypes()];
    if (types.length === 0) return 0;
    const existing = new Set(
      this.corpus.scripts().flatMap((s) => (s.tags ?? []).map((t) => `${s.objectId}\u0000${t}`)),
    );
    let n = 0;
    for (const id of this.selected()) {
      for (const type of types) {
        if (this.skipExisting() && existing.has(`${id}\u0000${type}`)) continue;
        n += 1;
      }
    }
    return n;
  });

  protected async writeScripts(): Promise<void> {
    this.busy.set(true);
    this.note.set('');
    try {
      const result = await this.backend.startCorpusBatch({
        objectIds: [...this.selected()],
        types: [...this.chosenTypes()],
        skipExisting: this.skipExisting(),
      });
      this.note.set(
        `${result.runIds.length} runs queued` +
          (result.skipped ? `, ${result.skipped} already written` : '') +
          ' — watch them on the Runs page.',
      );
      this.selected.set(new Set());
    } catch (error) {
      this.note.set(error instanceof Error ? error.message : String(error));
    } finally {
      this.busy.set(false);
    }
  }

  constructor() {
    this.catalog.subscribe();
    this.corpus.subscribe();
    this.types.subscribe();
    // Hydrate the script-state filter from the query param; the select stays
    // the user's afterwards (the effect only re-fires if the param changes).
    effect(() => {
      const f = this.filter();
      if (f === 'silent' || f === 'has-scripts') this.scriptedFilter.set(f);
    });
  }
}
