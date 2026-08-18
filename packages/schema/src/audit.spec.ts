import { describe, expect, it } from 'vitest';

import { AuditEntry } from './audit.js';

const entry = {
  actorUid: 'uid-0',
  action: 'script.publish',
  target: 'vega__sleep__any__01',
  before: { publishedVersionId: 'v1', revision: 1 },
  after: { publishedVersionId: 'v2', revision: 2 },
  at: '2026-08-17T12:00:00.000Z',
};

describe('AuditEntry', () => {
  it('accepts a publish entry with before/after snapshots', () => {
    expect(AuditEntry.safeParse(entry).success).toBe(true);
  });

  it('accepts an entry without snapshots (grants have no before)', () => {
    const { before: _b, after: _a, ...bare } = entry;
    expect(AuditEntry.safeParse(bare).success).toBe(true);
  });

  it.each([
    ['unknown action', { ...entry, action: 'script.delete' }],
    ['empty target', { ...entry, target: '' }],
    ['non-ISO timestamp', { ...entry, at: 1755432000000 }],
    ['missing actor', { ...entry, actorUid: undefined }],
  ])('rejects %s', (_name, doc) => {
    expect(AuditEntry.safeParse(doc).success).toBe(false);
  });
});
