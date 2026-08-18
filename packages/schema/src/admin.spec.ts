import { describe, expect, it } from 'vitest';

import { AdminGrant, SetAdminGrantRequest } from './admin.js';

const grant = {
  uid: 'uid-1',
  grantedBy: 'uid-0',
  grantedAt: '2026-08-17T12:00:00.000Z',
  reason: 'bootstrap',
  revoked: false,
};

describe('AdminGrant', () => {
  it('accepts a known-good grant', () => {
    expect(AdminGrant.safeParse(grant).success).toBe(true);
  });

  it('accepts a revocation record with who and when', () => {
    const revoked = {
      ...grant,
      revoked: true,
      revokedBy: 'uid-0',
      revokedAt: '2026-08-17T13:00:00.000Z',
    };
    expect(AdminGrant.safeParse(revoked).success).toBe(true);
  });

  it.each([
    ['missing uid', { ...grant, uid: undefined }],
    ['empty reason', { ...grant, reason: '' }],
    ['non-ISO grantedAt', { ...grant, grantedAt: 'yesterday' }],
    ['revoked as string', { ...grant, revoked: 'yes' }],
  ])('rejects %s', (_name, doc) => {
    expect(AdminGrant.safeParse(doc).success).toBe(false);
  });
});

describe('SetAdminGrantRequest', () => {
  it('accepts grant and revoke', () => {
    expect(
      SetAdminGrantRequest.safeParse({ uid: 'u', admin: true, reason: 'new admin' }).success,
    ).toBe(true);
    expect(
      SetAdminGrantRequest.safeParse({ uid: 'u', admin: false, reason: 'left project' }).success,
    ).toBe(true);
  });

  it.each([
    ['no reason', { uid: 'u', admin: true }],
    ['empty uid', { uid: '', admin: true, reason: 'r' }],
    ['admin not boolean', { uid: 'u', admin: 'true', reason: 'r' }],
    ['garbage', 'total garbage'],
  ])('rejects %s', (_name, payload) => {
    expect(SetAdminGrantRequest.safeParse(payload).success).toBe(false);
  });
});
