import { describe, expect, it } from 'vitest';

import { CatalogObjectRow } from './catalog-objects.service';
import { rankObjects } from './object-picker.component';

const row = (id: string, over: Partial<CatalogObjectRow> = {}): CatalogObjectRow => ({
  id,
  displayName: id,
  ...over,
});

const CATALOG = [
  row('m1', { displayName: 'the Crab Nebula', catalog: { messier: 'M1', openngc: 'NGC1952' } }),
  row('m11', { displayName: 'the Wild Duck Cluster', catalog: { messier: 'M11' } }),
  row('m110', { displayName: 'M110' }),
  row('vega', { displayName: 'Vega', aliases: ['Alpha Lyrae'] }),
  row('m31', { displayName: 'the Andromeda Galaxy' }),
  row('mizar', { displayName: 'Mizar' }),
];

describe('rankObjects', () => {
  it('puts the exact id first, then id prefixes, shortest first', () => {
    // The datalist failure this replaces: typing "m11" in 688 options gave no
    // useful narrowing. Here it is the winner, with m110 right behind.
    expect(rankObjects(CATALOG, 'm11').map((r) => r.id)).toEqual(['m11', 'm110']);
    expect(rankObjects(CATALOG, 'm1').map((r) => r.id).slice(0, 3)).toEqual(['m1', 'm11', 'm110']);
  });

  it('finds objects by display name, alias and designation', () => {
    expect(rankObjects(CATALOG, 'andromeda')[0].id).toBe('m31');
    expect(rankObjects(CATALOG, 'alpha lyrae')[0].id).toBe('vega');
    expect(rankObjects(CATALOG, 'ngc1952')[0].id).toBe('m1');
  });

  it('ranks a name prefix above a mere substring hit', () => {
    const ids = rankObjects(CATALOG, 'mi').map((r) => r.id);
    expect(ids[0]).toBe('mizar');
  });

  it('caps the list and passes everything through on an empty query', () => {
    expect(rankObjects(CATALOG, '', 3)).toHaveLength(3);
    expect(rankObjects(CATALOG, '')).toHaveLength(CATALOG.length);
  });

  it('drops rows that match nowhere', () => {
    expect(rankObjects(CATALOG, 'saturn')).toHaveLength(0);
  });
});
