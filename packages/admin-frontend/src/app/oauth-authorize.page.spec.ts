import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { vi } from 'vitest';

import type { User } from 'firebase/auth';

import { BackendService } from './backend.service';
import { OAUTH_REDIRECT, OAuthAuthorizePage } from './oauth-authorize.page';
import { SessionService, SessionState } from './session.service';

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

class SessionStub {
  user = signal<User | null | undefined>({ uid: 'admin-1', email: 'eric@example.com' } as User);
  state = signal<SessionState>('admin');
  signInWithGoogle = vi.fn(async () => undefined);
  signInAsTestUser = vi.fn(async () => undefined);
  signOutUser = vi.fn(async () => undefined);
}

describe('OAuthAuthorizePage', () => {
  it('loads client info for an admin and redirects on approve', async () => {
    const redirect = vi.fn();
    const backend = {
      getOAuthAuthorizeInfo: vi.fn(async () => ({
        ok: true as const,
        clientId: 'mcp_abc',
        clientName: 'Claude Desktop',
        redirectUri: 'http://127.0.0.1:9999/cb',
        scopes: ['scripts:read', 'scripts:write', 'tts:cache'] as const,
        state: 's1',
      })),
      approveOAuthAuthorization: vi.fn(async () => ({
        ok: true as const,
        redirectUrl: 'http://127.0.0.1:9999/cb?code=secretcode&state=s1',
      })),
    };

    TestBed.configureTestingModule({
      imports: [OAuthAuthorizePage],
      providers: [
        { provide: SessionService, useClass: SessionStub },
        { provide: BackendService, useValue: backend },
        { provide: OAUTH_REDIRECT, useValue: redirect },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({
                client_id: 'mcp_abc',
                redirect_uri: 'http://127.0.0.1:9999/cb',
                response_type: 'code',
                code_challenge: CHALLENGE,
                code_challenge_method: 'S256',
                state: 's1',
              }),
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(OAuthAuthorizePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Claude Desktop');
    expect(el.textContent).toContain('tts:cache');

    const approveBtn = el.querySelector('button.primary') as HTMLButtonElement;
    approveBtn.click();
    await fixture.whenStable();

    expect(backend.approveOAuthAuthorization).toHaveBeenCalledWith({
      clientId: 'mcp_abc',
      redirectUri: 'http://127.0.0.1:9999/cb',
      codeChallenge: CHALLENGE,
      codeChallengeMethod: 'S256',
      scopes: ['scripts:read', 'scripts:write', 'tts:cache'],
      state: 's1',
    });
    expect(redirect).toHaveBeenCalledWith('http://127.0.0.1:9999/cb?code=secretcode&state=s1');
  });

  it('redirects with access_denied when the admin clicks Deny', async () => {
    const redirect = vi.fn();
    const backend = {
      getOAuthAuthorizeInfo: vi.fn(async () => ({
        ok: true as const,
        clientId: 'mcp_abc',
        clientName: 'Claude Desktop',
        redirectUri: 'http://127.0.0.1:9999/cb',
        scopes: ['scripts:read'] as const,
        state: 's2',
      })),
      approveOAuthAuthorization: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [OAuthAuthorizePage],
      providers: [
        { provide: SessionService, useClass: SessionStub },
        { provide: BackendService, useValue: backend },
        { provide: OAUTH_REDIRECT, useValue: redirect },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({
                client_id: 'mcp_abc',
                redirect_uri: 'http://127.0.0.1:9999/cb',
                response_type: 'code',
                code_challenge: CHALLENGE,
                code_challenge_method: 'S256',
                state: 's2',
              }),
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(OAuthAuthorizePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    );
    const denyBtn = buttons.find((b) => b.textContent?.includes('Deny'))!;
    denyBtn.click();

    expect(redirect).toHaveBeenCalledTimes(1);
    const dest = new URL(redirect.mock.calls[0][0] as string);
    expect(dest.searchParams.get('error')).toBe('access_denied');
    expect(dest.searchParams.get('state')).toBe('s2');
  });
});
