import {
  Component,
  InjectionToken,
  effect,
  inject,
  isDevMode,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import {
  GetOAuthAuthorizeInfoResponse,
  MCP_SCOPE_DESCRIPTIONS,
  McpScope,
} from '@nightsky/schema';

import { BackendService } from './backend.service';
import { SessionService, TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD } from './session.service';

export const OAUTH_REDIRECT = new InjectionToken<(url: string) => void>('OAUTH_REDIRECT', {
  providedIn: 'root',
  factory: () => (url: string) => {
    window.location.assign(url);
  },
});

/**
 * OAuth 2.1 consent page (`/oauth/authorize`).
 *
 * Intentionally outside `adminGuard` so an unauthenticated admin signing in
 * never loses the client's `client_id`, `redirect_uri`, `code_challenge`, or
 * `state` query parameters. Every security check (client registration,
 * redirect_uri exact match, PKCE S256, live admin grant) is enforced on the
 * server in `getOAuthAuthorizeInfo` and `approveOAuthAuthorization`.
 */
@Component({
  selector: 'app-oauth-authorize',
  imports: [FormsModule],
  template: `
    <section class="card consent">
      <h2>Authorize MCP agent</h2>

      @if (session.state() === 'resolving') {
        <p class="quiet">Checking your admin session…</p>
      } @else if (session.state() === 'signed-out') {
        <p class="quiet">
          Sign in with an authorized Strange Seas admin account to review and approve
          this AI agent connection request.
        </p>
        <button class="primary" (click)="signInGoogle()" [disabled]="busy()">
          Sign in with Google
        </button>
        @if (isDev) {
          <form class="dev" (submit)="signInTest($event)">
            <label>Email <input name="email" [(ngModel)]="email" /></label>
            <label>Password <input name="password" type="password" [(ngModel)]="password" /></label>
            <button [disabled]="busy()">Sign in (emulator)</button>
          </form>
        }
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
      } @else if (session.state() === 'not-admin') {
        <p class="error">
          {{ session.user()?.email ?? 'This account' }} does not have an admin grant
          and cannot authorize MCP agents.
        </p>
        <button (click)="session.signOutUser()">Sign out</button>
      } @else {
        @if (loadingInfo()) {
          <p class="quiet">Validating OAuth client request…</p>
        } @else if (error()) {
          <p class="error">{{ error() }}</p>
        } @else if (info(); as req) {
          <p>
            <strong>{{ req.clientName }}</strong>
            <span class="quiet mono"> ({{ req.clientId }})</span>
            is requesting access to the Strange Seas admin MCP server as
            <span class="mono">{{ session.user()?.email }}</span>.
          </p>
          <p class="quiet">
            Redirect URI: <code class="break">{{ req.redirectUri }}</code>
          </p>

          <fieldset class="scopes">
            <legend>Permissions</legend>
            @for (scope of req.scopes; track scope) {
              <label class="scope-row">
                <input
                  type="checkbox"
                  [checked]="selectedScopes().includes(scope)"
                  (change)="toggleScope(scope)"
                />
                <span>
                  <code>{{ scope }}</code>
                  <span class="quiet"> — {{ scopeDescriptions[scope] }}</span>
                </span>
              </label>
            }
          </fieldset>

          <div class="actions">
            <button
              class="primary"
              (click)="approve()"
              [disabled]="busy() || selectedScopes().length === 0"
            >
              Approve access
            </button>
            <button (click)="deny()" [disabled]="busy()">Deny</button>
          </div>
        }
      }
    </section>
  `,
  styles: `
    .consent { max-width: 38rem; margin: 3rem auto; display: grid; gap: 0.85rem; }
    .scopes { border: 1px solid var(--line); border-radius: 6px; padding: 0.75rem 1rem; display: grid; gap: 0.6rem; }
    legend { font: 500 0.75rem/1 var(--mono); text-transform: uppercase; letter-spacing: 0.08em; color: var(--quiet); padding: 0 0.35rem; }
    .scope-row { display: flex; gap: 0.6rem; align-items: baseline; cursor: pointer; }
    .actions { display: flex; gap: 0.75rem; margin-top: 0.25rem; }
    .break { word-break: break-all; }
    form.dev { display: grid; gap: 0.5rem; justify-items: start; border-top: 1px solid var(--line); padding-top: 0.75rem; }
    form.dev label { display: grid; }
  `,
})
export class OAuthAuthorizePage {
  protected readonly session = inject(SessionService);
  private readonly backend = inject(BackendService);
  private readonly route = inject(ActivatedRoute);
  private readonly redirect = inject(OAUTH_REDIRECT);

  protected readonly isDev = isDevMode();
  protected readonly scopeDescriptions = MCP_SCOPE_DESCRIPTIONS;
  protected readonly busy = signal(false);
  protected readonly loadingInfo = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly info = signal<GetOAuthAuthorizeInfoResponse | null>(null);
  protected readonly selectedScopes = signal<McpScope[]>([]);

  protected readonly email = signal(TEST_ADMIN_EMAIL);
  protected readonly password = signal(TEST_ADMIN_PASSWORD);

  private loadedForUid: string | null = null;

  constructor() {
    effect(() => {
      const state = this.session.state();
      const uid = this.session.user()?.uid ?? null;
      if (state === 'admin' && uid && this.loadedForUid !== uid) {
        this.loadedForUid = uid;
        void this.loadAuthorizeInfo();
      }
    });
  }

  private queryParams() {
    const q = this.route.snapshot.queryParamMap;
    return {
      clientId: q.get('client_id') ?? '',
      redirectUri: q.get('redirect_uri') ?? '',
      responseType: q.get('response_type') ?? '',
      codeChallenge: q.get('code_challenge') ?? '',
      codeChallengeMethod: q.get('code_challenge_method') ?? '',
      scope: q.get('scope') ?? undefined,
      state: q.get('state') ?? undefined,
      resource: q.get('resource') ?? undefined,
    };
  }

  private async loadAuthorizeInfo(): Promise<void> {
    const q = this.queryParams();
    if (
      !q.clientId ||
      !q.redirectUri ||
      q.responseType !== 'code' ||
      !q.codeChallenge ||
      q.codeChallengeMethod !== 'S256'
    ) {
      this.error.set(
        'Missing or unsupported OAuth 2.1 parameters. Expected response_type=code, client_id, redirect_uri, code_challenge, and code_challenge_method=S256.',
      );
      return;
    }

    this.loadingInfo.set(true);
    this.error.set(null);
    try {
      const res = await this.backend.getOAuthAuthorizeInfo({
        clientId: q.clientId,
        redirectUri: q.redirectUri,
        responseType: 'code',
        codeChallenge: q.codeChallenge,
        codeChallengeMethod: 'S256',
        ...(q.scope ? { scope: q.scope } : {}),
        ...(q.state ? { state: q.state } : {}),
        ...(q.resource ? { resource: q.resource } : {}),
      });
      this.info.set(res);
      this.selectedScopes.set([...res.scopes]);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.loadingInfo.set(false);
    }
  }

  protected toggleScope(scope: McpScope): void {
    const current = this.selectedScopes();
    if (current.includes(scope)) {
      this.selectedScopes.set(current.filter((s) => s !== scope));
    } else {
      this.selectedScopes.set([...current, scope]);
    }
  }

  protected async approve(): Promise<void> {
    const req = this.info();
    const q = this.queryParams();
    if (!req) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.backend.approveOAuthAuthorization({
        clientId: req.clientId,
        redirectUri: req.redirectUri,
        codeChallenge: q.codeChallenge,
        codeChallengeMethod: 'S256',
        scopes: this.selectedScopes(),
        ...(req.state !== undefined ? { state: req.state } : {}),
        ...(q.resource ? { resource: q.resource } : {}),
      });
      this.redirect(res.redirectUrl);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
      this.busy.set(false);
    }
  }

  protected deny(): void {
    const req = this.info();
    if (!req) return;
    const url = new URL(req.redirectUri);
    url.searchParams.set('error', 'access_denied');
    url.searchParams.set('error_description', 'Admin denied the authorization request.');
    if (req.state !== undefined) {
      url.searchParams.set('state', req.state);
    }
    this.redirect(url.toString());
  }

  protected async signInGoogle(): Promise<void> {
    await this.attempt(() => this.session.signInWithGoogle());
  }

  protected async signInTest(ev: Event): Promise<void> {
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
