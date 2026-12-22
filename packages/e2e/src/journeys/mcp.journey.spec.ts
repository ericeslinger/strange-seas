/**
 * E2E journey for OAuth-protected MCP + TTS caching:
 *  1. External agent registers dynamically via `/oauth/register`.
 *  2. Admin visits `/oauth/authorize`, reviews the client + scopes, approves,
 *     and is redirected with an authorization code.
 *  3. Agent exchanges the PKCE code for an access token and edits/caches a script via `/mcp`.
 *  4. Admin visits `/mcp-console`, sees the authorized agent and cached render,
 *     and revokes the grant — locking out the agent immediately.
 */
import { createHash } from 'node:crypto';
import { test } from '@playwright/test';

import { E2E_PORTS, PERSONAS, PROJECT } from '../../personas.js';
import { expect, signIn } from '../helpers.js';

const MCP_BASE = `http://127.0.0.1:${E2E_PORTS.functions}/${PROJECT}/us-central1/mcpServer`;
const REDIRECT_URI = 'http://localhost:4300/scripts';

test.describe('MCP OAuth and TTS caching', () => {
  test('admin approves an OAuth agent, agent edits & caches TTS, and admin revokes it', async ({
    page,
  }) => {
    // 1. Dynamic Client Registration
    const regRes = await fetch(`${MCP_BASE}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Playwright MCP Agent',
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'none',
      }),
    });
    expect(regRes.status).toBe(201);
    const { client_id: clientId } = (await regRes.json()) as { client_id: string };

    const verifier = 'playwright-verifier-0123456789abcdefghijklmnopqrstuvwxyz';
    const challenge = createHash('sha256').update(verifier).digest('base64url');

    // 2. Sign in as admin, then open the OAuth consent page
    await signIn(page, PERSONAS.ADMIN);
    await expect(page).toHaveURL(/\/scripts$/);

    const authUrl = new URL('http://localhost:4300/oauth/authorize');
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('scope', 'scripts:read scripts:write tts:cache');
    authUrl.searchParams.set('state', 'e2e-state');

    await page.goto(authUrl.pathname + authUrl.search);
    await expect(page.getByText('Playwright MCP Agent')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve access' })).toBeVisible();

    await page.getByRole('button', { name: 'Approve access' }).click();
    await expect(page).toHaveURL(/\/scripts\?code=/);
    const landed = new URL(page.url());
    expect(landed.searchParams.get('state')).toBe('e2e-state');
    const code = landed.searchParams.get('code')!;
    expect(code).toBeTruthy();

    // 3. Exchange PKCE code for Bearer token and call MCP tools
    const tokenRes = await fetch(`${MCP_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    expect(tokenRes.status).toBe(200);
    const { access_token: accessToken } = (await tokenRes.json()) as { access_token: string };

    const listRes = await fetch(`${MCP_BASE}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_scripts', arguments: {} },
      }),
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as any;
    expect(listBody.result.content[0].text).toContain('vega__sleep__any__01');

    // Trigger TTS cache for vega__sleep__any__01 via MCP
    const cacheRes = await fetch(`${MCP_BASE}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'cache_script_audio',
          arguments: { scriptId: 'vega__sleep__any__01', clusterIds: ['far-country'] },
        },
      }),
    });
    expect(cacheRes.status).toBe(200);
    const cacheBody = (await cacheRes.json()) as any;
    expect(cacheBody.result.isError).toBeFalsy();
    expect(cacheBody.result.content[0].text).toContain('"status": "cached"');

    // 4. Visit the MCP management page in the console and revoke the agent
    await page.getByRole('link', { name: 'MCP', exact: true }).click();
    await expect(page).toHaveURL(/\/mcp-console$/);
    await expect(page.getByText('Playwright MCP Agent')).toBeVisible();

    const row = page.locator('tr', { hasText: 'Playwright MCP Agent' });
    await row.getByRole('button', { name: 'Revoke' }).click();
    await expect(row.getByText('revoked')).toBeVisible();

    // Token is now immediately rejected
    const afterRevoke = await fetch(`${MCP_BASE}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' }),
    });
    expect(afterRevoke.status).toBe(401);
  });

  test('non-admin cannot approve an OAuth agent on /oauth/authorize', async ({ page }) => {
    await signIn(page, PERSONAS.INTRUDER);
    await expect(page.getByRole('heading', { name: 'No admin grant' })).toBeVisible();

    await page.goto(
      '/oauth/authorize?response_type=code&client_id=mcp_fake&redirect_uri=http%3A%2F%2Flocalhost%3A4300%2Fscripts&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256',
    );
    await expect(page.getByText(/does not have an admin grant/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve access' })).toHaveCount(0);
  });
});
