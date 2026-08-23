import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { ObjectsPage, filterObjects, matchesObject, sortObjects } from './objects.page';
import { ScriptTypesService } from './script-types.service';

const M11: CatalogObjectRow = {
  id: 'm11', displayName: 'Wild Duck Cluster', kind: 'DEEP_SKY', tier: 1,
  constellation: 'Scutum', magnitude: 5.8,
  aliases: ['the Wild Duck Cluster'], catalog: { messier: 'M11', openngc: 'NGC6705' },
};
const VEGA: CatalogObjectRow = {
  id: 'vega', displayName: 'Vega', kind: 'STAR', tier: 1,
  constellation: 'Lyra', magnitude: 0.03,
  aliases: ['Alpha Lyrae'], catalog: { hip: 91262 },
};
const HYDRA: CatalogObjectRow = {
  id: 'hydra', displayName: 'Hydra', kind: 'CONSTELLATION', tier: 3,
  aliases: [], catalog: {},
};

describe('matchesObject', () => {
  it('matches id, display name, aliases and designations — case-insensitively', () => {
    expect(matchesObject(M11, 'm11')).toBe(true);
    expect(matchesObject(M11, 'wild duck')).toBe(true);
    expect(matchesObject(M11, 'ngc6705')).toBe(true);
    expect(matchesObject(M11, 'orion')).toBe(false);
  });

  it('designation values that are numbers still match', () => {
    expect(matchesObject(VEGA, '91262')).toBe(true);
  });

  it('an empty needle matches everything', () => {
    expect(matchesObject(HYDRA, '')).toBe(true);
  });

  it('a null designation value is skipped, not matched as "null"', () => {
    expect(matchesObject({ id: 'x', catalog: { caldwell: null } }, 'null')).toBe(false);
  });
});

describe('filterObjects', () => {
  const all = [M11, VEGA, HYDRA];
  const counts = new Map([['vega', 2], ['m11', 1]]);
  const audible = new Set(['vega']);
  const filters = (over: object) => ({
    needle: '', kind: '', tier: '', constellation: '', scripted: '' as const, ...over,
  });

  it('kind and tier are exact filters', () => {
    expect(filterObjects(all, filters({ kind: 'STAR' }), counts, audible)).toEqual([VEGA]);
    expect(filterObjects(all, filters({ tier: '3' }), counts, audible)).toEqual([HYDRA]);
  });

  it('has-scripts keeps objects with any script; silent keeps the not-yet-audible', () => {
    expect(filterObjects(all, filters({ scripted: 'has-scripts' }), counts, audible))
      .toEqual([M11, VEGA]);
    // m11 has a script but nothing audible in sleep — it is still silent.
    expect(filterObjects(all, filters({ scripted: 'silent' }), counts, audible))
      .toEqual([M11, HYDRA]);
  });

  it('search composes with the other filters', () => {
    expect(filterObjects(all, filters({ needle: 'wild', tier: '1' }), counts, audible))
      .toEqual([M11]);
  });
});

class TypesStub {
  types = signal([
    { id: 'historical', label: 'Historical', enabled: true, sortOrder: 1 },
    { id: 'retired', label: 'Retired', enabled: false, sortOrder: 2 },
  ]);
  enabledTypes = computed(() => this.types().filter((t) => t.enabled));
  subscribe = vi.fn();
}

const backend = {
  startCorpusBatch: vi.fn(async () => ({ ok: true, batchId: 'b-1', runIds: ['r1'], skipped: 0 })),
};

describe('ObjectsPage', () => {
  class CatalogStub {
    objects = signal<CatalogObjectRow[]>([M11, VEGA, HYDRA]);
    loading = signal(false);
    error = signal<string | null>(null);
    byId = computed(() => new Map(this.objects().map((o) => [o.id, o])));
    subscribe = vi.fn();
  }
  class CorpusStub {
    scripts = signal<ScriptRow[]>([
      {
        id: 'vega__sleep__any__historical', objectId: 'vega', mode: 'sleep',
        tags: ['historical'], enabled: true, publishedVersionId: 'v1',
      },
    ]);
    loading = signal(false);
    error = signal<string | null>(null);
    subscribe = vi.fn();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ObjectsPage],
      providers: [
        provideRouter([]),
        { provide: CatalogObjectsService, useClass: CatalogStub },
        { provide: CorpusService, useClass: CorpusStub },
        { provide: BackendService, useValue: backend },
        { provide: ScriptTypesService, useClass: TypesStub },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(ObjectsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('lists the catalogue with counts and marks the silence', async () => {
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('3 of 3 objects');
    expect(text).toContain('Wild Duck Cluster');
    // vega has an audible script; the others pass in silence.
    expect(text).not.toContain('vega · still silent');
  });

  it('search narrows by alias', async () => {
    const fixture = await render();
    fixture.componentInstance['search'].set('alpha lyrae');
    await fixture.whenStable();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('1 of 3 objects');
    expect(text).toContain('Vega');
  });

  it('hydrates the script-state filter from the query param (Health’s deep link)', async () => {
    const fixture = TestBed.createComponent(ObjectsPage);
    fixture.componentRef.setInput('filter', 'silent');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance['scriptedFilter']()).toBe('silent');
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('2 of 3 objects');
  });

  describe('the corpus build', () => {
    it('select-all adds the filtered set instead of replacing the selection', async () => {
      // Two filters into one build — tier 1, then a search — is the natural way to say
      // "these and those", and a replace would silently undo the first half.
      const fixture = await render();
      const page = fixture.componentInstance;
      page['search'].set('alpha lyrae');
      await fixture.whenStable();
      page['toggleAllFiltered']();
      expect([...page['selected']()]).toEqual(['vega']);

      page['search'].set('wild duck');
      await fixture.whenStable();
      page['toggleAllFiltered']();
      expect([...page['selected']()].sort()).toEqual(['m11', 'vega']);
    });

    it('offers only enabled types', async () => {
      const fixture = await render();
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('Historical');
      expect(text).not.toContain('Retired');
    });

    it('counts what it would actually write, not what was ticked', async () => {
      const fixture = await render();
      const page = fixture.componentInstance;
      page['toggleAllFiltered']();
      page['toggleType']('historical');
      await fixture.whenStable();
      // vega already has a historical script in the stub corpus, so it is not re-run.
      expect(page['plannedRuns']()).toBe(2);
      page['skipExisting'].set(false);
      expect(page['plannedRuns']()).toBe(3);
    });

    it('sends the selection and clears it, and reports what was skipped', async () => {
      const fixture = await render();
      const page = fixture.componentInstance;
      backend.startCorpusBatch.mockResolvedValueOnce({
        ok: true, batchId: 'b-2', runIds: ['r1', 'r2'], skipped: 1,
      } as never);
      page['toggleAllFiltered']();
      page['toggleType']('historical');
      await page['writeScripts']();
      expect(backend.startCorpusBatch).toHaveBeenCalledWith({
        objectIds: ['m11', 'vega', 'hydra'],
        types: ['historical'],
        skipExisting: true,
      });
      expect(page['selected']().size).toBe(0);
      expect(page['note']()).toContain('2 runs queued');
      expect(page['note']()).toContain('1 already written');
    });

    it('says so rather than throwing when the callable refuses', async () => {
      const fixture = await render();
      const page = fixture.componentInstance;
      backend.startCorpusBatch.mockRejectedValueOnce(new Error('That is 900 runs; the limit is 250'));
      page['toggleAllFiltered']();
      page['toggleType']('historical');
      await page['writeScripts']();
      expect(page['note']()).toContain('the limit is 250');
      // The selection survives a refusal — narrowing it is the fix, and losing it would
      // mean starting the whole pick again.
      expect(page['selected']().size).toBe(3);
    });
  });
});

describe('the constellation filter', () => {
  const all = [M11, VEGA, HYDRA];
  const counts = new Map<string, number>();
  const audible = new Set<string>();
  const filters = (over: object) => ({
    needle: '', kind: '', tier: '', constellation: '', scripted: '' as const, ...over,
  });

  it('narrows to one constellation — the scope the writer runs by', () => {
    expect(filterObjects(all, filters({ constellation: 'Lyra' }), counts, audible)).toEqual([VEGA]);
  });

  it('combines with tier, which is the tier-1-of-one-constellation build', () => {
    expect(filterObjects(all, filters({ constellation: 'Lyra', tier: '1' }), counts, audible))
      .toEqual([VEGA]);
    expect(filterObjects(all, filters({ constellation: 'Lyra', tier: '3' }), counts, audible))
      .toEqual([]);
  });

  it('leaves objects with no constellation out rather than treating null as a match', () => {
    // Moon and the six planets carry no constellation; they must not fall into every filter.
    expect(filterObjects(all, filters({ constellation: 'Scutum' }), counts, audible)).toEqual([M11]);
  });
});

describe('sortObjects', () => {
  const all = [M11, VEGA, HYDRA];
  const counts = new Map([['vega', 2], ['m11', 1]]);

  it('leaves the order alone until a column is chosen', () => {
    expect(sortObjects(all, '', 'asc', counts)).toBe(all);
  });

  it('sorts strings, and reverses', () => {
    expect(sortObjects(all, 'displayName', 'asc', counts).map((o) => o.id))
      .toEqual(['hydra', 'vega', 'm11']);
    expect(sortObjects(all, 'displayName', 'desc', counts).map((o) => o.id))
      .toEqual(['m11', 'vega', 'hydra']);
  });

  it('sorts numbers as numbers', () => {
    expect(sortObjects(all, 'magnitude', 'asc', counts).map((o) => o.id))
      .toEqual(['vega', 'm11', 'hydra']); // hydra has none, so it sinks
  });

  it('sorts on the script count, which is not a field on the row', () => {
    expect(sortObjects(all, 'scripts', 'desc', counts).map((o) => o.id))
      .toEqual(['vega', 'm11', 'hydra']);
  });

  it('sinks missing values in both directions', () => {
    const asc = sortObjects(all, 'constellation', 'asc', counts);
    const desc = sortObjects(all, 'constellation', 'desc', counts);
    expect(asc[asc.length - 1].id).toBe('hydra');
    expect(desc[desc.length - 1].id).toBe('hydra');
  });

  it('does not mutate the array it was given', () => {
    const before = [...all];
    sortObjects(all, 'id', 'desc', counts);
    expect(all).toEqual(before);
  });
});
