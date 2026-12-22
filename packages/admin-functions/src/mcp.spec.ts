import { describe, expect, it } from 'vitest';

import { ALL_MCP_SCOPES } from '@nightsky/schema';

import { dispatchJsonRpc, handleMcpHttpRequest } from './mcp.js';
import { callMcpTool, listMcpTools } from './mcp-tools.js';
import { HttpLikeRequest, HttpLikeResponse, VerifiedMcpAuth } from './oauth.js';

function makeRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  const res: HttpLikeResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    json(payload: unknown) {
      body = payload;
    },
    send(payload?: unknown) {
      body = payload;
    },
    end() {
      // no-op
    },
  };
  return {
    res,
    get status() {
      return statusCode;
    },
    get headers() {
      return headers;
    },
    get body() {
      return body;
    },
  };
}

const TEST_AUTH: VerifiedMcpAuth = {
  uid: 'admin-1',
  email: 'admin@example.com',
  grantId: 'grant-1',
  clientId: 'mcp_client',
  clientName: 'Test Agent',
  scopes: [...ALL_MCP_SCOPES],
};

describe('MCP HTTP router & JSON-RPC dispatch', () => {
  it('serves RFC 9728 protected resource metadata and RFC 8414 auth server metadata', async () => {
    const req1: HttpLikeRequest = {
      method: 'GET',
      path: '/.well-known/oauth-protected-resource',
      headers: { 'x-forwarded-host': 'admin.example.com', 'x-forwarded-proto': 'https' },
    };
    const r1 = makeRes();
    await handleMcpHttpRequest(req1, r1.res);
    expect(r1.status).toBe(200);
    expect((r1.body as Record<string, unknown>)['resource']).toBe('https://admin.example.com/mcp');

    const req2: HttpLikeRequest = {
      method: 'GET',
      path: '/.well-known/oauth-authorization-server',
      headers: { 'x-forwarded-host': 'admin.example.com', 'x-forwarded-proto': 'https' },
    };
    const r2 = makeRes();
    await handleMcpHttpRequest(req2, r2.res);
    expect(r2.status).toBe(200);
    expect((r2.body as Record<string, unknown>)['authorization_endpoint']).toBe(
      'https://admin.example.com/oauth/authorize',
    );
  });

  it('rejects unauthenticated POST /mcp with 401 and WWW-Authenticate resource_metadata', async () => {
    const req: HttpLikeRequest = {
      method: 'POST',
      path: '/mcp',
      headers: { 'x-forwarded-host': 'admin.example.com', 'x-forwarded-proto': 'https' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    };
    const r = makeRes();
    await handleMcpHttpRequest(req, r.res);
    expect(r.status).toBe(401);
    expect(r.headers['www-authenticate']).toContain(
      'resource_metadata="https://admin.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it('returns 405 on GET /mcp and 204 on OPTIONS', async () => {
    const rOpt = makeRes();
    await handleMcpHttpRequest({ method: 'OPTIONS', path: '/mcp', headers: {} }, rOpt.res);
    expect(rOpt.status).toBe(204);

    const rGet = makeRes();
    await handleMcpHttpRequest({ method: 'GET', path: '/mcp', headers: {} }, rGet.res);
    expect(rGet.status).toBe(405);
  });

  it('filters listed MCP tools by granted OAuth scope and generates JSON Schemas', () => {
    const readOnly = listMcpTools(['scripts:read']);
    expect(readOnly.map((t) => t.name)).toContain('list_scripts');
    expect(readOnly.map((t) => t.name)).not.toContain('save_script_draft');
    expect(readOnly.map((t) => t.name)).not.toContain('cache_script_audio');

    const all = listMcpTools(ALL_MCP_SCOPES);
    expect(all.length).toBeGreaterThanOrEqual(15);
    for (const tool of all) {
      expect(tool.inputSchema['type']).toBe('object');
      expect(tool.inputSchema['$schema']).toBeUndefined();
    }
  });

  it('enforces scope checks before running a tool', async () => {
    const readOnlyAuth: VerifiedMcpAuth = { ...TEST_AUTH, scopes: ['scripts:read'] };
    const result = await callMcpTool(
      'save_script_draft',
      { id: 'vega__sleep__any__01', text: 'nope' },
      readOnlyAuth,
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('Insufficient OAuth scope');
  });

  it('handles initialize, ping, notifications/initialized, and unknown methods', async () => {
    const init = await dispatchJsonRpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      },
      TEST_AUTH,
    );
    expect(init?.result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'strange-seas-admin' },
    });

    const notif = await dispatchJsonRpc(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      TEST_AUTH,
    );
    expect(notif).toBeNull();

    const ping = await dispatchJsonRpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, TEST_AUTH);
    expect(ping?.result).toEqual({});

    const unknown = await dispatchJsonRpc(
      { jsonrpc: '2.0', id: 3, method: 'nope/method' },
      TEST_AUTH,
    );
    expect(unknown?.error?.code).toBe(-32601);
  });
});
