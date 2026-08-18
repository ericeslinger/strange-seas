import { Component, effect, inject, isDevMode, signal } from '@angular/core';
import { Router } from '@angular/router';

import { SessionService } from './session.service';

@Component({
  selector: 'app-sign-in',
  template: `
    <section class="card">
      <h2>Night Sky console</h2>
      <p class="quiet">
        Admin console for the narration corpus. Sign-ups are disabled —
        only pre-created accounts with an admin grant get past this door.
      </p>
      <button class="primary" (click)="google()" [disabled]="busy()">Sign in with Google</button>
      @if (isDev) {
        <button (click)="testUser()" [disabled]="busy()">Sign in as test user (emulator)</button>
        <p class="quiet">
          The test account only becomes an admin after
          <code>node tools/bootstrap_admin.mjs test-admin&#64;example.com --emulator</code>.
        </p>
      }
      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
    </section>
  `,
  styles: `
    .card { max-width: 28rem; margin: 4rem auto; display: grid; gap: 0.75rem; justify-items: start; }
  `,
})
export class SignInPage {
  protected readonly session = inject(SessionService);
  private readonly router = inject(Router);

  protected readonly isDev = isDevMode();
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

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

  protected async testUser(): Promise<void> {
    await this.attempt(() => this.session.signInAsTestUser());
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
