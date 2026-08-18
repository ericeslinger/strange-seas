import { describe, expect, it } from 'vitest';

import { ConfigLimits, UsageMonth } from './usage.js';

const month = {
  characters: 26_353,
  requests: 42,
  estimatedCostUsd: 0.79,
  byProvider: { gemini: { characters: 20_000, requests: 30 } },
  scriptsTouched: ['vega__sleep__any__01'],
  updatedAt: '2026-08-17T12:00:00.000Z',
};

describe('UsageMonth', () => {
  it('accepts a metered month', () => {
    expect(UsageMonth.safeParse(month).success).toBe(true);
  });

  it.each([
    ['negative characters', { ...month, characters: -1 }],
    ['fractional requests', { ...month, requests: 1.5 }],
    ['negative cost', { ...month, estimatedCostUsd: -0.01 }],
  ])('rejects %s', (_name, doc) => {
    expect(UsageMonth.safeParse(doc).success).toBe(false);
  });
});

describe('ConfigLimits', () => {
  it('accepts partial limits — every threshold is optional', () => {
    expect(ConfigLimits.safeParse({}).success).toBe(true);
    expect(ConfigLimits.safeParse({ auditionDailyChars: 50_000 }).success).toBe(true);
  });

  it('rejects a negative cap', () => {
    expect(ConfigLimits.safeParse({ auditionDailyChars: -1 }).success).toBe(false);
  });
});
