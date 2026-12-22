import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  authorizationServerMetadata,
  derivePublicOrigin,
  isAllowedRedirectUri,
  parseRequestedScopes,
  protectedResourceMetadata,
  sha256Hex,
  verifyPkceS256,
  verifySecretHash,
} from './oauth.js';

describe('oauth pure helpers', () => {
  it('verifies PKCE S256 challenges in constant time', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk_extra_chars';
    const challenge = createHash('sha256').update(verifier).digest('base64url');

    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256(verifier + 'x', challenge)).toBe(false);
    expect(verifyPkceS256('too-short', challenge)).toBe(false);
  });

  it('verifies SHA-256 client secret hashes', () => {
    const secret = 'super-secret-value';
    const hash = sha256Hex(secret);
    expect(verifySecretHash(secret, hash)).toBe(true);
    expect(verifySecretHash('wrong-secret', hash)).toBe(false);
  });

  it('validates redirect URIs per OAuth 2.1 / RFC 8252', () => {
    expect(isAllowedRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1:43210/callback')).toBe(true);
    expect(isAllowedRedirectUri('http://localhost:8080/oauth')).toBe(true);
    expect(isAllowedRedirectUri('http://[::1]:8080/oauth')).toBe(true);
    expect(isAllowedRedirectUri('cursor://anysphere.cursor-retrieval/oauth')).toBe(true);

    expect(isAllowedRedirectUri('http://evil.example.com/cb')).toBe(false);
    expect(isAllowedRedirectUri('https://claude.ai/cb#fragment')).toBe(false);
    expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isAllowedRedirectUri('data:text/html,hi')).toBe(false);
    expect(isAllowedRedirectUri('file:///etc/passwd')).toBe(false);
    expect(isAllowedRedirectUri('not-a-url')).toBe(false);
  });

  it('parses requested scopes and rejects unknown scopes', () => {
    expect(parseRequestedScopes(undefined)).toEqual([
      'scripts:read',
      'scripts:write',
      'tts:cache',
    ]);
    expect(parseRequestedScopes('scripts:read tts:cache scripts:read')).toEqual([
      'scripts:read',
      'tts:cache',
    ]);
    expect(() => parseRequestedScopes('scripts:read admin:root')).toThrow();
  });

  it('derives public origin from x-forwarded headers and emits RFC metadata', () => {
    const origin = derivePublicOrigin({
      method: 'GET',
      path: '/.well-known/oauth-authorization-server',
      headers: {
        'x-forwarded-host': 'narrated-night-sky.web.app',
        'x-forwarded-proto': 'https',
      },
    });
    expect(origin).toBe('https://narrated-night-sky.web.app');

    const prm = protectedResourceMetadata(origin);
    expect(prm.resource).toBe('https://narrated-night-sky.web.app/mcp');
    expect(prm.authorization_servers).toEqual(['https://narrated-night-sky.web.app']);

    const asm = authorizationServerMetadata(origin);
    expect(asm.authorization_endpoint).toBe('https://narrated-night-sky.web.app/oauth/authorize');
    expect(asm.token_endpoint).toBe('https://narrated-night-sky.web.app/oauth/token');
    expect(asm.registration_endpoint).toBe('https://narrated-night-sky.web.app/oauth/register');
    expect(asm.code_challenge_methods_supported).toEqual(['S256']);
  });

  it('rejects crafted X-Forwarded-Host / X-Forwarded-Proto and localhost prefix tricks', () => {
    const injected = derivePublicOrigin({
      method: 'POST',
      path: '/mcp',
      headers: {
        'x-forwarded-host': 'evil.com", error="invalid_token',
        'x-forwarded-proto': 'javascript',
        host: 'narrated-night-sky.web.app',
      },
    });
    expect(injected).toBe('https://narrated-night-sky.web.app');

    const fakeLocal = derivePublicOrigin({
      method: 'GET',
      path: '/.well-known/oauth-authorization-server',
      headers: {
        'x-forwarded-host': 'localhost.evil.com',
        'x-forwarded-proto': 'http',
      },
    });
    expect(fakeLocal).toBe('https://localhost.evil.com');

    const realLocal = derivePublicOrigin({
      method: 'GET',
      path: '/.well-known/oauth-authorization-server',
      headers: {
        'x-forwarded-host': '127.0.0.1:5001',
        'x-forwarded-proto': 'http',
      },
    });
    expect(realLocal).toBe('http://127.0.0.1:5001');
  });
});
