import { describe, expect, it } from 'vitest';

import {
  ALL_MCP_SCOPES,
  ApproveOAuthAuthorizationRequest,
  GetOAuthAuthorizeInfoRequest,
  OAuthGrantDoc,
  RevokeOAuthGrantRequest,
} from './mcp.js';

const VALID_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

describe('mcp OAuth schema', () => {
  it('validates PKCE S256 on GetOAuthAuthorizeInfoRequest', () => {
    const parsed = GetOAuthAuthorizeInfoRequest.parse({
      clientId: 'mcp_1234',
      redirectUri: 'http://127.0.0.1:8080/callback',
      responseType: 'code',
      codeChallenge: VALID_CHALLENGE,
      codeChallengeMethod: 'S256',
      scope: 'scripts:read scripts:write',
      state: 'xyz',
    });
    expect(parsed.clientId).toBe('mcp_1234');
  });

  it('rejects plain PKCE method and too-short challenges', () => {
    expect(() =>
      GetOAuthAuthorizeInfoRequest.parse({
        clientId: 'mcp_1234',
        redirectUri: 'http://127.0.0.1:8080/callback',
        responseType: 'code',
        codeChallenge: VALID_CHALLENGE,
        codeChallengeMethod: 'plain',
      }),
    ).toThrow();
    expect(() =>
      ApproveOAuthAuthorizationRequest.parse({
        clientId: 'mcp_1234',
        redirectUri: 'http://127.0.0.1:8080/callback',
        codeChallenge: 'short',
        codeChallengeMethod: 'S256',
        scopes: [...ALL_MCP_SCOPES],
      }),
    ).toThrow();
  });

  it('validates OAuthGrantDoc and RevokeOAuthGrantRequest', () => {
    const grant = OAuthGrantDoc.parse({
      id: 'grant-1',
      clientId: 'mcp_1234',
      clientName: 'Claude Desktop',
      uid: 'admin-uid',
      email: 'eric@example.com',
      scopes: ['scripts:read', 'tts:cache'],
      createdAt: '2026-12-22T13:00:00.000Z',
      revoked: false,
    });
    expect(grant.scopes).toEqual(['scripts:read', 'tts:cache']);
    expect(RevokeOAuthGrantRequest.parse({ grantId: 'grant-1' }).grantId).toBe('grant-1');
  });

  it('accepts long opaque OAuth state tokens (>500 chars) on authorize requests', () => {
    const longState = 'a'.repeat(1200);
    const info = GetOAuthAuthorizeInfoRequest.parse({
      clientId: 'mcp_1234',
      redirectUri: 'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1',
      responseType: 'code',
      codeChallenge: VALID_CHALLENGE,
      codeChallengeMethod: 'S256',
      state: longState,
    });
    expect(info.state).toBe(longState);

    const approve = ApproveOAuthAuthorizationRequest.parse({
      clientId: 'mcp_1234',
      redirectUri: 'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1',
      codeChallenge: VALID_CHALLENGE,
      codeChallengeMethod: 'S256',
      scopes: [...ALL_MCP_SCOPES],
      state: longState,
    });
    expect(approve.state).toBe(longState);
  });
});
