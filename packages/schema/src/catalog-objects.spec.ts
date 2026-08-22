import { describe, expect, it } from 'vitest';

import { catalogImportSchema, catalogObjectSchema } from './catalog-objects.js';

const valid = {
  id: 'm31',
  displayName: 'the Andromeda Galaxy',
  kind: 'DEEP_SKY' as const,
  raHours: 0.7123,
  decDegrees: 41.2692,
  magnitude: 3.44,
  washesOutUnderMoon: true,
  appeal: 0.95,
  priority: 0.8,
  tier: 1,
  source: 'openngc',
};

describe('catalogObjectSchema', () => {
  it('accepts a minimal object and defaults the optional collections', () => {
    const parsed = catalogObjectSchema.parse(valid);
    expect(parsed.aliases).toEqual([]);
    expect(parsed.catalog).toEqual({});
  });

  // The invariant the whole product rests on is that a cue is *true*, and a position
  // outside these ranges is a cue that can never be. SkyObject's init block rejects
  // the same two, so an importer row that would blow up the engine has to fail here
  // first — on this side of the network, where it is a build error rather than a
  // crash on somebody's nightstand.
  it.each([
    ['raHours below zero', { raHours: -0.1 }],
    ['raHours past 24', { raHours: 24.5 }],
    ['declination past the pole', { decDegrees: 91 }],
    ['declination past the south pole', { decDegrees: -91 }],
  ])('rejects %s', (_label, override) => {
    expect(() => catalogObjectSchema.parse({ ...valid, ...override })).toThrow();
  });

  it('rejects an id that could not be a Firestore document key or a script prefix', () => {
    expect(() => catalogObjectSchema.parse({ ...valid, id: 'M 31' })).toThrow();
    expect(() => catalogObjectSchema.parse({ ...valid, id: 'con/orion' })).toThrow();
  });

  it('accepts the two kinds the engine does not model yet', () => {
    expect(catalogObjectSchema.parse({ ...valid, id: 'con-orion', kind: 'CONSTELLATION' }).kind).toBe(
      'CONSTELLATION',
    );
    expect(
      catalogObjectSchema.parse({ ...valid, id: 'ast-big-dipper', kind: 'ASTERISM' }).kind,
    ).toBe('ASTERISM');
  });

  it('carries the extent fields a pattern needs and a point source does not', () => {
    const parsed = catalogObjectSchema.parse({
      ...valid,
      id: 'ast-winter-hexagon',
      kind: 'ASTERISM',
      spanDegrees: 43.4,
      patternMagnitude: 1.14,
      members: ['Rigel', 'Sirius'],
      memberCount: 2,
    });
    expect(parsed.spanDegrees).toBe(43.4);
    expect(parsed.patternMagnitude).toBe(1.14);
  });

  it('rejects a span that is more than the whole sky', () => {
    expect(() => catalogObjectSchema.parse({ ...valid, spanDegrees: 200 })).toThrow();
  });

  // Positions: required for everything fixed, forbidden for everything that
  // moves — the engine computes solar-system positions, and a stored one
  // would shadow it with a lie.
  it('requires a position on fixed objects and refuses one on solar-system rows', () => {
    const planet = {
      id: 'mars', displayName: 'Mars', kind: 'PLANET' as const, magnitude: 0.7,
      washesOutUnderMoon: false, appeal: 0.9, priority: 0.9, tier: 1, source: 'solar-system',
    };
    expect(catalogObjectSchema.safeParse(planet).success).toBe(true);
    expect(catalogObjectSchema.safeParse({ ...planet, raHours: 5.5, decDegrees: 20 }).success)
      .toBe(false);
    const { raHours: _ra, decDegrees: _dec, ...positionless } = valid;
    expect(catalogObjectSchema.safeParse(positionless).success).toBe(false);
  });

  // Tier is the scriptwriting-spend rank, 1..6 (fame × hemisphere). The old
  // core/strong/deep strings must fail loudly — a stale import file should be
  // rebuilt, not half-accepted.
  it.each([
    ['the retired core/strong/deep strings', { tier: 'core' }],
    ['tier zero', { tier: 0 }],
    ['tier past six', { tier: 7 }],
    ['a fractional tier', { tier: 2.5 }],
  ])('rejects %s', (_label, override) => {
    expect(() => catalogObjectSchema.parse({ ...valid, ...override })).toThrow();
  });
});

describe('fixtures in the catalogue', () => {
  const fixture = {
    id: 'fx-dir-high-west',
    displayName: 'Direction — high in the west',
    kind: 'FIXTURE' as const,
    washesOutUnderMoon: false,
    priority: 1,
    tier: 1,
    objectType: 'direction',
    source: 'fixtures',
  };

  it('accepts a fixture with no position, magnitude or appeal', () => {
    const parsed = catalogObjectSchema.parse(fixture);
    expect(parsed.magnitude).toBeUndefined();
    expect(parsed.appeal).toBeUndefined();
  });

  it('refuses a fixture that claims to be somewhere', () => {
    // A direction cue is about a 25°×22.5° band of sky rather than a place in it. The
    // moment one carries coordinates, something will eventually schedule it as an object.
    expect(() => catalogObjectSchema.parse({ ...fixture, raHours: 12, decDegrees: 0 })).toThrow(
      /not in the sky/,
    );
  });

  it('keeps the fx- namespace in both directions', () => {
    expect(() => catalogObjectSchema.parse({ ...fixture, id: 'high-west' })).toThrow(/must start/);
    expect(() =>
      catalogObjectSchema.parse({ ...valid, id: 'fx-m31' }),
    ).toThrow(/reserved/);
  });

  it('still demands a magnitude and an appeal from anything that is in the sky', () => {
    const { magnitude, ...noMagnitude } = valid;
    const { appeal, ...noAppeal } = valid;
    expect(() => catalogObjectSchema.parse(noMagnitude)).toThrow(/magnitude/);
    expect(() => catalogObjectSchema.parse(noAppeal)).toThrow(/appeal/);
  });
});

describe('catalogImportSchema', () => {
  it('accepts the generated file shape', () => {
    const parsed = catalogImportSchema.parse({ dropped: [], objects: [valid] });
    expect(parsed.objects).toHaveLength(1);
  });

  it('refuses an empty import', () => {
    // Importing nothing is always a bug — a truncated build, a bad path — and it
    // would otherwise be indistinguishable from a successful no-op run.
    expect(() => catalogImportSchema.parse({ objects: [] })).toThrow();
  });
});
