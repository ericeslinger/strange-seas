import { Injectable, computed, inject, signal } from '@angular/core';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';

import { FIREBASE_AUTH } from './firebase.providers';

/**
 * What the session can be, from the router's point of view (PLAN §7): the claim
 * gates the SERVER; here it only decides which screen is polite to show. The
 * route guard is manners, not security — the tests say so too.
 */
export type SessionState = 'resolving' | 'signed-out' | 'not-admin' | 'admin';

/** Pure so it can be spec'd without firebase: the guard's whole decision table. */
export function sessionStateOf(
  user: User | null | undefined,
  isAdmin: boolean | undefined,
): SessionState {
  if (user === undefined) return 'resolving';
  if (user === null) return 'signed-out';
  if (isAdmin === undefined) return 'resolving';
  return isAdmin ? 'admin' : 'not-admin';
}

/** The dev/e2e sign-in — the auth emulator cannot do Google OAuth (PROGRESS §7). */
export const TEST_ADMIN_EMAIL = 'test-admin@example.com';
export const TEST_ADMIN_PASSWORD = 'test-admin-password';

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly auth = inject(FIREBASE_AUTH);

  /** undefined = auth state still resolving. */
  readonly user = signal<User | null | undefined>(undefined);
  /** undefined = claims not read yet for the current user. */
  readonly isAdmin = signal<boolean | undefined>(undefined);
  readonly state = computed(() => sessionStateOf(this.user(), this.isAdmin()));

  constructor() {
    onAuthStateChanged(this.auth, async (user) => {
      if (!user) {
        this.user.set(null);
        this.isAdmin.set(false);
        return;
      }
      this.user.set(user);
      // The claim rides the ID token; reading it here is display only — every
      // callable and every Firestore rule re-checks it server-side.
      const token = await user.getIdTokenResult();
      this.isAdmin.set(token.claims['admin'] === true);
    });
  }

  async signInWithGoogle(): Promise<void> {
    await signInWithPopup(this.auth, new GoogleAuthProvider());
  }

  /**
   * Emulator-only: signs in (creating on first use) an email+password account.
   * The account is NOT an admin until `node tools/bootstrap_admin.mjs <email>
   * --emulator` has been run — which is exactly the production shape: an
   * account exists, and a grant is a separate act.
   */
  async signInAsTestUser(email = TEST_ADMIN_EMAIL, password = TEST_ADMIN_PASSWORD): Promise<void> {
    try {
      await signInWithEmailAndPassword(this.auth, email, password);
    } catch {
      await createUserWithEmailAndPassword(this.auth, email, password);
    }
  }

  async signOutUser(): Promise<void> {
    await signOut(this.auth);
  }
}
