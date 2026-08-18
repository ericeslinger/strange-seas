import { Component, inject } from '@angular/core';

import { SessionService } from './session.service';

/**
 * Where a signed-in non-admin lands. Manners, not security (PLAN §7): the same
 * account gets permission-denied from every callable and every Firestore read
 * whether or not this screen renders.
 */
@Component({
  selector: 'app-locked',
  template: `
    <section class="card">
      <h2>No admin grant</h2>
      <p>
        <span class="mono">{{ session.user()?.email ?? 'this account' }}</span>
        is signed in but holds no admin grant, so there is nothing here to see.
      </p>
      <p class="quiet">If that's wrong, an existing admin can grant access from the console.</p>
      <button (click)="session.signOutUser()">Sign out</button>
    </section>
  `,
  styles: `
    .card { max-width: 28rem; margin: 4rem auto; }
  `,
})
export class LockedPage {
  protected readonly session = inject(SessionService);
}
