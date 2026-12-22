/**
 * Streamable HTTP MCP endpoint + OAuth 2.1 HTTP router (`mcpServer`).
 *
 * Mounted behind Firebase Hosting rewrites on the admin console's domain:
 *  - GET  /.well-known/oauth-protected-resource[/*]  (RFC 9728)
 *  - GET  /.well-known/oauth-authorization-server[/*] (RFC 8414)
 *  - POST /oauth/register                            (RFC 7591)
 *  - POST /oauth/token                               (OAuth 2.1 + PKCE S256)
 *  - POST /oauth/revoke                              (RFC 7009)
 *  - POST /mcp                                       (Streamable HTTP JSON-RPC 2.0, Bearer OAuth)
 *
 * The `/oauth/authorize` consent page is rendered by the Angular console itself
 * (so it reuses existing Firebase Admin sign-in without a second login stack).
 *
 * Runs as a stateless Streamable HTTP MCP server: every POST `/mcp` authenticates
 * its OAuth Bearer token against Firestore + `requireLiveGrant` and returns JSON
 * directly, with no cross-request server memory required across Cloud Run instances.
 */
import { onRequest } from 'firebase-functions/v2/https';

import { ALL_MCP_SCOPES } from '@nightsky/schema';

import { callMcpTool, listMcpTools } from './mcp-tools.js';
import {
  HttpLikeRequest,
  HttpLikeResponse,
  VerifiedMcpAuth,
  authorizationServerMetadata,
  derivePublicOrigin,
  handleDynamicClientRegistration,
  handleRevokeEndpoint,
  handleTokenEndpoint,
  protectedResourceMetadata,
  verifyMcpBearerToken,
} from './oauth.js';

const SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

const SERVER_INFO = {
  name: 'strange-seas-admin',
  version: '1.0.0',
};

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

function setCorsHeaders(res: HttpLikeResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id',
  );
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
}

function headerValue(req: HttpLikeRequest, name: string): string | undefined {
  const raw = req.get?.(name) ?? req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

function parseJsonBody(req: HttpLikeRequest): unknown {
  if (req.body !== undefined && req.body !== null && !Buffer.isBuffer(req.body)) {
    if (typeof req.body === 'string') {
      return req.body.trim() ? JSON.parse(req.body) : null;
    }
    return req.body;
  }
  const raw = Buffer.isBuffer(req.body)
    ? req.body.toString('utf8')
    : req.rawBody?.toString('utf8') ?? '';
  if (!raw.trim()) return null;
  return JSON.parse(raw);
}

/** Handles one JSON-RPC 2.0 message. Returns null for notifications (no id). */
export async function dispatchJsonRpc(
  message: unknown,
  auth: VerifiedMcpAuth,
): Promise<JsonRpcResponse | null> {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }
  const req = message as JsonRpcRequest;
  const isNotification = req.id === undefined;
  const id = req.id ?? null;

  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return isNotification
      ? null
      : { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } };
  }

  switch (req.method) {
    case 'initialize': {
      const requested =
        typeof req.params?.['protocolVersion'] === 'string'
          ? (req.params['protocolVersion'] as string)
          : SUPPORTED_PROTOCOL_VERSIONS[0];
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions:
            'Strange Seas admin MCP server. Use list_scripts/get_script to inspect scripts, save_script_draft/publish_script to edit and publish, and cache_script_audio/start_tts_cache_job to pre-render TTS audio into Cloud Storage.',
        },
      };
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;

    case 'ping':
      return isNotification ? null : { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: listMcpTools(auth.scopes),
        },
      };

    case 'tools/call': {
      const toolName = typeof req.params?.['name'] === 'string' ? req.params['name'] : '';
      if (!toolName) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'tools/call requires params.name' },
        };
      }
      const result = await callMcpTool(toolName, req.params?.['arguments'], auth);
      return { jsonrpc: '2.0', id, result };
    }

    default:
      return isNotification
        ? null
        : {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${req.method}` },
          };
  }
}

async function handleMcpEndpoint(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
  origin: string,
): Promise<void> {
  if (req.method === 'DELETE') {
    res.status(204).end();
    return;
  }
  if (req.method === 'GET') {
    // Stateless Streamable HTTP server: SSE GET streams are not used.
    res.setHeader('Allow', 'POST, DELETE, OPTIONS');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, DELETE, OPTIONS');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }

  const auth = await verifyMcpBearerToken(headerValue(req, 'authorization'));
  if (!auth) {
    res.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="${ALL_MCP_SCOPES.join(' ')}"`,
    );
    res.status(401).json({
      error: 'unauthorized',
      error_description: 'Valid OAuth Bearer token with an active admin grant is required.',
    });
    return;
  }

  let body: unknown;
  try {
    body = parseJsonBody(req);
  } catch {
    res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
    return;
  }

  if (Array.isArray(body)) {
    if (body.length === 0) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Empty JSON-RPC batch' },
      });
      return;
    }
    const responses = (await Promise.all(body.map((msg) => dispatchJsonRpc(msg, auth)))).filter(
      (r): r is JsonRpcResponse => r !== null,
    );
    if (responses.length === 0) {
      res.status(202).end();
      return;
    }
    res.status(200).json(responses);
    return;
  }

  const response = await dispatchJsonRpc(body, auth);
  if (response === null) {
    res.status(202).end();
    return;
  }
  res.status(200).json(response);
}

/** Pure HTTP router, exported so unit tests can exercise every route directly. */
export async function handleMcpHttpRequest(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
): Promise<void> {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const path = (req.path || '/').replace(/\/+$/, '') || '/';
  const origin = derivePublicOrigin(req);

  if (
    path === '/.well-known/oauth-protected-resource' ||
    path.startsWith('/.well-known/oauth-protected-resource/')
  ) {
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    res.status(200).json(protectedResourceMetadata(origin));
    return;
  }

  if (
    path === '/.well-known/oauth-authorization-server' ||
    path.startsWith('/.well-known/oauth-authorization-server/')
  ) {
    if (req.method !== 'GET') {
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    res.status(200).json(authorizationServerMetadata(origin));
    return;
  }

  if (path === '/oauth/register') {
    await handleDynamicClientRegistration(req, res);
    return;
  }

  if (path === '/oauth/token') {
    await handleTokenEndpoint(req, res);
    return;
  }

  if (path === '/oauth/revoke') {
    await handleRevokeEndpoint(req, res);
    return;
  }

  if (path === '/mcp' || path === '/') {
    await handleMcpEndpoint(req, res, origin);
    return;
  }

  res.status(404).json({ error: 'not_found', path });
}

export const mcpServer = onRequest(
  { timeoutSeconds: 120, invoker: 'public' },
  async (req, res) => {
    await handleMcpHttpRequest(req as unknown as HttpLikeRequest, res as unknown as HttpLikeResponse);
  },
);
