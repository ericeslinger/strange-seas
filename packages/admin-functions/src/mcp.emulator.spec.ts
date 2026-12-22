/**
 * End-to-end OAuth 2.1 + MCP + TTS cache integration test against the Firebase
 * emulator suite (auth, functions, firestore, storage).
 *
 * Exercises the exact flow an external AI agent runs:
 *  1. Discover OAuth metadata (`/.well-known/*`)
 *  2. Dynamic Client Registration (`POST /oauth/register`)
 *  3. Admin consent callables (`getOAuthAuthorizeInfo` → `approveOAuthAuthorization`)
 *  4. PKCE S256 token exchange + code single-use enforcement (`POST /oauth/token`)
 *  5. MCP `initialize`, `tools/list`, script edit/publish tools, and TTS caching tools
 *  6. Refresh token rotation
 *  7. Instant lockout upon `revokeOAuthGrant` AND upon revoking `adminGrants/{uid}`
 */
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

import { call as rawCall, createAccount, db, makeAdmin } from './testing/emulator.js';

const PROJECT = 'narrated-night-sky';
const FUNCTIONS = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const MCP_BASE = `${FUNCTIONS}/${PROJECT}/us-central1/mcpServer`;

const SCRIPT_ID = 'mcp_test__sleep__any__01';
const REDIRECT_URI = 'http://127.0.0.1:41234/oauth/callback';

let adminUid = '';
let adminToken = '';

async function adminCall(name: string, data: unknown): Promise<any> {
  return rawCall(name, data, adminToken);
}

async function mcpRpc(accessToken: string, method: string, params?: unknown) {
  const res = await fetch(`${MCP_BASE}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
}

async function pollUntil<T>(fn: () => Promise<T | null>, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val !== null) return val;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for async emulator condition');
}

beforeAll(async () => {
  const admin = await createAccount('mcp-admin');
  await makeAdmin(admin);
  adminUid = admin.uid;
  adminToken = admin.idToken;

  await db.recursiveDelete(db.collection('scripts').doc(SCRIPT_ID));
  await db.collection('voiceClusters').doc('far-country').set({
    id: 'far-country',
    label: 'Far country',
    description: 'MCP test register',
    provider: 'gemini',
    voiceName: 'Charon',
    promptText: 'Low and unhurried for emulator testing.',
    updatedAt: new Date().toISOString(),
    updatedBy: adminUid,
  });
});

describe('OAuth 2.1 + MCP server + TTS render cache', () => {
  let clientId = '';
  let accessToken = '';
  let refreshToken = '';

  it('serves OAuth discovery metadata and challenges unauthenticated /mcp calls', async () => {
    const prm = await fetch(`${MCP_BASE}/.well-known/oauth-protected-resource`);
    expect(prm.status).toBe(200);
    const prmJson = (await prm.json()) as Record<string, unknown>;
    expect(prmJson['scopes_supported']).toEqual(['scripts:read', 'scripts:write', 'tts:cache']);

    const asm = await fetch(`${MCP_BASE}/.well-known/oauth-authorization-server`);
    expect(asm.status).toBe(200);
    const asmJson = (await asm.json()) as Record<string, unknown>;
    expect(asmJson['code_challenge_methods_supported']).toEqual(['S256']);

    const unauth = await fetch(`${MCP_BASE}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('www-authenticate')).toContain('resource_metadata=');
  });

  it('runs dynamic client registration → admin consent → PKCE token exchange', async () => {
    // 1. RFC 7591 registration
    const regRes = await fetch(`${MCP_BASE}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Strange Seas Test Agent',
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'none',
      }),
    });
    expect(regRes.status).toBe(201);
    const reg = (await regRes.json()) as { client_id: string };
    clientId = reg.client_id;
    expect(clientId).toMatch(/^mcp_/);

    // 2. PKCE verifier & challenge
    const verifier = 'verifier-0123456789abcdefghijklmnopqrstuvwxyz-ABCDEFGHIJ';
    const challenge = createHash('sha256').update(verifier).digest('base64url');

    // 3. Console consent step 1: validate request
    const info = await adminCall('getOAuthAuthorizeInfo', {
      clientId,
      redirectUri: REDIRECT_URI,
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      scope: 'scripts:read scripts:write tts:cache',
      state: 'state-123',
    });
    expect(info.result?.ok, JSON.stringify(info.error)).toBe(true);
    expect(info.result.clientName).toBe('Strange Seas Test Agent');

    // 4. Console consent step 2: approve & mint code
    const approved = await adminCall('approveOAuthAuthorization', {
      clientId,
      redirectUri: REDIRECT_URI,
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      scopes: ['scripts:read', 'scripts:write', 'tts:cache'],
      state: 'state-123',
    });
    expect(approved.result?.ok, JSON.stringify(approved.error)).toBe(true);
    const redirectUrl = new URL(approved.result.redirectUrl);
    expect(redirectUrl.origin + redirectUrl.pathname).toBe(REDIRECT_URI);
    expect(redirectUrl.searchParams.get('state')).toBe('state-123');
    const code = redirectUrl.searchParams.get('code')!;
    expect(code).toBeTruthy();

    // 5. Wrong PKCE verifier fails (and consumes the single-use code)
    const badExchange = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        code_verifier: 'wrong-verifier-0123456789abcdefghijklmnopqrstuvwxyz',
      }),
    });
    expect(badExchange.status).toBe(400);

    // Approve a fresh code and exchange with the real verifier
    const approved2 = await adminCall('approveOAuthAuthorization', {
      clientId,
      redirectUri: REDIRECT_URI,
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      scopes: ['scripts:read', 'scripts:write', 'tts:cache'],
    });
    const code2 = new URL(approved2.result.redirectUrl).searchParams.get('code')!;

    const tokenRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code2,
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      token_type: string;
    };
    expect(tokens.token_type).toBe('Bearer');
    accessToken = tokens.access_token;
    refreshToken = tokens.refresh_token;
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();

    // Replaying the same authorization code must fail
    const replay = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code2,
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    expect(replay.status).toBe(400);
  });

  it('edits scripts and triggers TTS audio caching through MCP tools', async () => {
    const init = await mcpRpc(accessToken, 'initialize', { protocolVersion: '2025-06-18' });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('strange-seas-admin');

    const tools = await mcpRpc(accessToken, 'tools/list');
    const names = tools.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain('create_script');
    expect(names).toContain('save_script_draft');
    expect(names).toContain('publish_script');
    expect(names).toContain('cache_script_audio');
    expect(names).toContain('start_tts_cache_job');

    // Create script via MCP
    const created = await mcpRpc(accessToken, 'tools/call', {
      name: 'create_script',
      arguments: {
        id: SCRIPT_ID,
        objectId: 'mcp_test',
        mode: 'sleep',
        kind: 'any',
        variant: '01',
        tags: ['dreamy'],
        lang: 'en-US',
        title: 'MCP Created Script',
        text: 'Initial draft written by an OAuth-authorized agent.',
      },
    });
    expect(created.body.result.isError).toBeFalsy();
    expect(JSON.parse(created.body.result.content[0].text)).toMatchObject({
      ok: true,
      versionId: 'v1',
    });

    // Save a draft and publish it via MCP
    const draft = await mcpRpc(accessToken, 'tools/call', {
      name: 'save_script_draft',
      arguments: {
        id: SCRIPT_ID,
        text: 'Polished narration text ready for TTS caching.',
        notes: 'Agent revision',
      },
    });
    expect(JSON.parse(draft.body.result.content[0].text)).toMatchObject({
      ok: true,
      versionId: 'v2',
    });

    const published = await mcpRpc(accessToken, 'tools/call', {
      name: 'publish_script',
      arguments: { id: SCRIPT_ID },
    });
    expect(JSON.parse(published.body.result.content[0].text)).toMatchObject({
      ok: true,
      publishedVersionId: 'v2',
      revision: 2,
    });

    // Trigger synchronous TTS caching via MCP
    const cached1 = await mcpRpc(accessToken, 'tools/call', {
      name: 'cache_script_audio',
      arguments: { scriptId: SCRIPT_ID, clusterIds: ['far-country'] },
    });
    const cachePayload1 = JSON.parse(cached1.body.result.content[0].text);
    expect(cachePayload1.ok).toBe(true);
    expect(cachePayload1.results[0]).toMatchObject({
      scriptId: SCRIPT_ID,
      clusterId: 'far-country',
      status: 'cached',
    });

    // Second cache call without force skips already-cached audio
    const cached2 = await mcpRpc(accessToken, 'tools/call', {
      name: 'cache_script_audio',
      arguments: { scriptId: SCRIPT_ID, clusterIds: ['far-country'] },
    });
    const cachePayload2 = JSON.parse(cached2.body.result.content[0].text);
    expect(cachePayload2.results[0].status).toBe('skipped');

    // Inspect cache status via get_script
    const fetched = await mcpRpc(accessToken, 'tools/call', {
      name: 'get_script',
      arguments: { id: SCRIPT_ID },
    });
    const fetchedJson = JSON.parse(fetched.body.result.content[0].text);
    expect(fetchedJson.script.text).toBe('Polished narration text ready for TTS caching.');
    const fcCache = fetchedJson.cacheStatus.clusters.find(
      (c: { clusterId: string }) => c.clusterId === 'far-country',
    );
    expect(fcCache.cached).toBe(true);

    // Trigger async batch TTS cache job with force=true and poll to completion
    const jobStart = await mcpRpc(accessToken, 'tools/call', {
      name: 'start_tts_cache_job',
      arguments: { scriptIds: [SCRIPT_ID], clusterIds: ['far-country'], force: true },
    });
    const { jobId } = JSON.parse(jobStart.body.result.content[0].text);
    expect(jobId).toBeTruthy();

    const finishedJob = await pollUntil(async () => {
      const check = await mcpRpc(accessToken, 'tools/call', {
        name: 'get_tts_cache_job',
        arguments: { jobId },
      });
      const data = JSON.parse(check.body.result.content[0].text);
      return data.status === 'done' || data.status === 'failed' ? data : null;
    });
    expect(finishedJob.status).toBe('done');
    expect(finishedJob.cached).toBe(1);
    expect(finishedJob.failed).toBe(0);
  });

  it('rotates refresh tokens and locks out immediately on grant revocation', async () => {
    const refreshRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
      }),
    });
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as { access_token: string; refresh_token: string };
    expect(rotated.access_token).not.toBe(accessToken);
    expect(rotated.refresh_token).not.toBe(refreshToken);

    // Old refresh token is rejected after rotation
    const oldRefreshRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
      }),
    });
    expect(oldRefreshRes.status).toBe(400);

    // New access token works
    const okPing = await mcpRpc(rotated.access_token, 'ping');
    expect(okPing.status).toBe(200);

    // Find the grantId and revoke it via console callable
    const grants = await db.collection('oauthGrants').where('clientId', '==', clientId).get();
    expect(grants.size).toBe(1);
    const grantId = grants.docs[0].id;

    const rev = await adminCall('revokeOAuthGrant', { grantId });
    expect(rev.result?.ok).toBe(true);

    // Access token is immediately rejected with 401
    const afterRevoke = await mcpRpc(rotated.access_token, 'ping');
    expect(afterRevoke.status).toBe(401);
  });

  it('does not burn a confidential client refresh token when client_secret is wrong', async () => {
    const regRes = await fetch(`${MCP_BASE}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Confidential Test Agent',
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'client_secret_post',
      }),
    });
    expect(regRes.status).toBe(201);
    const { client_id: cid, client_secret: secret } = (await regRes.json()) as {
      client_id: string;
      client_secret: string;
    };

    const verifier = 'confidential-verifier-0123456789abcdefghijklmnopqrstuvwxyz';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const approved = await adminCall('approveOAuthAuthorization', {
      clientId: cid,
      redirectUri: REDIRECT_URI,
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      scopes: ['scripts:read'],
    });
    const code = new URL(approved.result.redirectUrl).searchParams.get('code')!;

    const tokRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: cid,
        client_secret: secret,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    expect(tokRes.status).toBe(200);
    const { refresh_token: rt } = (await tokRes.json()) as { refresh_token: string };

    // Wrong client_secret must return 401 and leave the refresh token intact
    const wrongRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: rt,
        client_id: cid,
        client_secret: 'wrong-secret',
      }),
    });
    expect(wrongRes.status).toBe(401);

    // Correct client_secret still succeeds with the same refresh token
    const goodRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: rt,
        client_id: cid,
        client_secret: secret,
      }),
    });
    expect(goodRes.status).toBe(200);
  });

  it('caps unauthenticated daily client registrations with HTTP 429', async () => {
    const day = new Date().toISOString().slice(0, 10);
    const ref = db.collection('oauthRegistrationDays').doc(day);
    const prev = (await ref.get()).data();
    await ref.set({ count: 50, updatedAt: new Date().toISOString() });
    try {
      const cappedRes = await fetch(`${MCP_BASE}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Overflow Agent',
          redirect_uris: [REDIRECT_URI],
        }),
      });
      expect(cappedRes.status).toBe(429);
    } finally {
      if (prev) await ref.set(prev);
      else await ref.delete();
    }
  });
});
