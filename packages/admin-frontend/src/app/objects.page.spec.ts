import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { ObjectsPage, filterObjects, matchesObject } from './objects.page';

const M11: CatalogObjectRow = {
  id: 'm11', displayName: 'Wild Duck Cluster', kind: 'DEEP_SKY', tier: 'core',
  aliases: ['the Wild Duck Cluster'], catalog: { messier: 'M11', openngc: 'NGC6705' },
};
const VEGA: CatalogObjectRow = {
  id: 'vega', displayName: 'Vega', kind: 'STAR', tier: 'core',
  aliases: ['Alpha Lyrae'], catalog: { hip: 91262 },
};
const HYDRA: CatalogObjectRow = {
  id: 'hydra', displayName: 'Hydra', kind: 'CONSTELLATION', tier: 'deep',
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
    needle: '', kind: '', tier: '', scripted: '' as const, ...over,
  });

  it('kind and tier are exact filters', () => {
    expect(filterObjects(all, filters({ kind: 'STAR' }), counts, audible)).toEqual([VEGA]);
    expect(filterObjects(all, filters({ tier: 'deep' }), counts, audible)).toEqual([HYDRA]);
  });

  it('has-scripts keeps objects with any script; silent keeps the not-yet-audible', () => {
    expect(filterObjects(all, filters({ scripted: 'has-scripts' }), counts, audible))
      .toEqual([M11, VEGA]);
    // m11 has a script but nothing audible in sleep — it is still silent.
    expect(filterObjects(all, filters({ scripted: 'silent' }), counts, audible))
      .toEqual([M11, HYDRA]);
  });

  it('search composes with the other filters', () => {
    expect(filterObjects(all, filters({ needle: 'wild', tier: 'core' }), counts, audible))
      .toEqual([M11]);
  });
});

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
        id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep',
        enabled: true, publishedVersionId: 'v1',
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
});
