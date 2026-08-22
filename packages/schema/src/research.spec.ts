import { describe, expect, it } from 'vitest';

import { ResearchSourceDoc } from './research.js';

const valid = {
  objectId: 'vega',
  sourceId: 'wikipedia',
  url: 'https://en.wikipedia.org/wiki/Vega',
  title: 'Vega',
  text: 'Vega is the brightest star in the northern constellation of Lyra.',
  contentHash: 'abcdef0123456789',
  textCharacters: 66,
  fetchedAt: '2026-08-22T05:00:00.000Z',
};

describe('ResearchSourceDoc', () => {
  it('accepts a fetched source', () => {
    expect(ResearchSourceDoc.safeParse(valid).success).toBe(true);
  });

  it.each([
    ['empty text — a blank fetch is a failure, not a record', { text: '' }],
    ['a source id that is not a slug', { sourceId: 'Wiki Pedia' }],
    ['a short content hash', { contentHash: 'abc' }],
  ])('rejects %s', (_label, override) => {
    expect(ResearchSourceDoc.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});
