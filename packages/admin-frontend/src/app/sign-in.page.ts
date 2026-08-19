import { Component, effect, inject, isDevMode, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { SessionService, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD } from './session.service';

@Component({
  selector: 'app-sign-in',
  imports: [FormsModule],
  template: `
    <section class="card">
      <h2>Strange Seas console</h2>
      <p class="quiet">
        Admin console for the narration corpus. Sign-ups are disabled —
        only pre-created accounts with an admin grant get past this door.
      </p>
      <button class="primary" (click)="google()" [disabled]="busy()">Sign in with Google</button>
      @if (isDev) {
        <!-- Emulator-only: the auth emulator speaks no OAuth, so dev and the e2e
             personas sign in by email+password instead (PROGRESS §7, same as the phone). -->
        <form class="dev" (submit)="testUser($event)">
          <label>Email <input name="email" [(ngModel)]="email" /></label>
          <label>Password <input name="password" type="password" [(ngModel)]="password" /></label>
          <button [disabled]="busy()">Sign in / create (emulator)</button>
        </form>
        <p class="quiet">
          An account only becomes an admin after
          <code>node tools/bootstrap_admin.mjs {{ email() }} --emulator</code>.
        </p>
      }
      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
    </section>
  `,
  styles: `
    .card { max-width: 28rem; margin: 4rem auto; display: grid; gap: 0.75rem; justify-items: start; }
    form.dev { display: grid; gap: 0.5rem; justify-items: start; border-top: 1px solid var(--line); padding-top: 0.75rem; }
    form.dev label { display: grid; }
  `,
})
export class SignInPage {
  protected readonly session = inject(SessionService);
  private readonly router = inject(Router);

  protected readonly isDev = isDevMode();
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly email = signal(TEST_ADMIN_EMAIL);
  protected readonly password = signal(TEST_ADMIN_PASSWORD);

  constructor() {
    // Already signed in (or the sign-in below lands): move along to the console.
    effect(() => {
      const state = this.session.state();
      if (state === 'admin') void this.router.navigateByUrl('/scripts');
      if (state === 'not-admin') void this.router.navigateByUrl('/locked');
    });
  }

  protected async google(): Promise<void> {
    await this.attempt(() => this.session.signInWithGoogle());
  }

  protected async testUser(ev: Event): Promise<void> {
    ev.preventDefault();
    await this.attempt(() => this.session.signInAsTestUser(this.email(), this.password()));
  }

  private async attempt(go: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await go();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
