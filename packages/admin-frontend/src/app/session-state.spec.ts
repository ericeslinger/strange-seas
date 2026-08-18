import type { User } from 'firebase/auth';

import { sessionStateOf } from './session.service';

const user = { uid: 'u1' } as User;

// The guard's whole decision table, spec'd as the pure function it is —
// SessionService itself is just firebase wiring around this.
describe('sessionStateOf', () => {
  it('resolves in order: auth first, then claims', () => {
    expect(sessionStateOf(undefined, undefined)).toBe('resolving');
    expect(sessionStateOf(user, undefined)).toBe('resolving');
  });

  it('maps a signed-out user regardless of stale claim state', () => {
    expect(sessionStateOf(null, undefined)).toBe('signed-out');
    expect(sessionStateOf(null, true)).toBe('signed-out');
  });

  it('separates admin from merely signed-in', () => {
    expect(sessionStateOf(user, true)).toBe('admin');
    expect(sessionStateOf(user, false)).toBe('not-admin');
  });
});
