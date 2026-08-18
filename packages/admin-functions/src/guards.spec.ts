import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseRequest, requireAdmin } from './guards.js';
import { expectHttpsError } from './testing/helpers.js';

import type { CallableRequest } from 'firebase-functions/v2/https';

function request(auth?: { uid: string; token?: Record<string, unknown> }) {
  return { data: {}, auth: auth ? { uid: auth.uid, token: auth.token ?? {} } : undefined,
    rawRequest: {} } as unknown as CallableRequest<unknown>;
}

describe('requireAdmin', () => {
  it('returns the uid for a caller holding the claim', () => {
    expect(requireAdmin(request({ uid: 'u1', token: { admin: true } }))).toBe('u1');
  });

  it('rejects anonymous callers as unauthenticated', async () => {
    await expectHttpsError(
      Promise.resolve().then(() => requireAdmin(request())),
      'unauthenticated',
    );
  });

  it.each([
    ['no claim at all', {}],
    ['admin false', { admin: false }],
    ['admin as string', { admin: 'true' }],
  ])('rejects a signed-in caller with %s', async (_name, token) => {
    await expectHttpsError(
      Promise.resolve().then(() => requireAdmin(request({ uid: 'u1', token }))),
      'permission-denied',
    );
  });
});

describe('parseRequest', () => {
  const schema = z.object({ n: z.number() });

  it('returns the parsed payload', () => {
    expect(parseRequest(schema, { n: 3 })).toEqual({ n: 3 });
  });

  it('throws invalid-argument on a mismatch', async () => {
    await expectHttpsError(
      Promise.resolve().then(() => parseRequest(schema, { n: 'three' })),
      'invalid-argument',
    );
  });
});
