/**
 * OAuth 2.1 Authorization Server for the Strange Seas Admin MCP endpoint.
 *
 * Implements the MCP Authorization specification:
 *  - RFC 9728 Protected Resource Metadata (`/.well-known/oauth-protected-resource`)
 *  - RFC 8414 Authorization Server Metadata (`/.well-known/oauth-authorization-server`)
 *  - RFC 7591 Dynamic Client Registration (`/oauth/register`)
 *  - OAuth 2.1 Authorization Code + PKCE (S256 required) via Angular consent page (`/oauth/authorize`)
 *  - Token issuance & refresh token rotation (`/oauth/token`)
 *  - RFC 7009 Token Revocation (`/oauth/revoke`) + console grant revocation
 *
 * Security invariants:
 *  - Authorization codes, access tokens, refresh tokens, and client secrets are stored ONLY
 *    as SHA-256 digests in Admin-SDK-only collections (`oauthClients`, `oauthCodes`,
 *    `oauthTokens`) denied to all browser clients by firestore.rules.
 *  - `oauthGrants/{grantId}` holds ONLY display metadata (no secrets/hashes) so the console
 *    can list and revoke connected agents live.
 *  - Every token exchange, refresh, and MCP Bearer check re-verifies `adminGrants/{uid}` via
 *    `requireLiveGrant`, so revoking an admin locks out all of their agents immediately.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  ALL_MCP_SCOPES,
  ApproveOAuthAuthorizationRequest,
  ApproveOAuthAuthorizationResponse,
  GetOAuthAuthorizeInfoRequest,
  GetOAuthAuthorizeInfoResponse,
  McpScope,
  OAuthGrantDoc,
  RevokeOAuthGrantRequest,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';

const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface HttpLikeRequest {
  method: string;
  path: string;
  protocol?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  rawBody?: Buffer;
  get?: (name: string) => string | undefined;
}

export interface HttpLikeResponse {
  status(code: number): HttpLikeResponse;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
  send(body?: unknown): void;
  end(): void;
}

export interface VerifiedMcpAuth {
  uid: string;
  email?: string;
  grantId: string;
  clientId: string;
  clientName: string;
  scopes: McpScope[];
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Constant-time PKCE S256 check per RFC 7636 §4.6. */
export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (codeVerifier.length < 43 || codeVerifier.length > 128) return false;
  const computed = createHash('sha256').update(codeVerifier).digest('base64url');
  const a = Buffer.from(computed);
  const b = Buffer.from(codeChallenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Constant-time SHA-256 hash comparison for client secrets. */
export function verifySecretHash(secret: string, expectedHash: string): boolean {
  const actual = Buffer.from(sha256Hex(secret));
  const expected = Buffer.from(expectedHash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Validates OAuth 2.1 redirect URIs (RFC 8252 / OAuth 2.1):
 *  - Rejects URL fragments and dangerous schemes (`javascript:`, `data:`, `vbscript:`).
 *  - Allows `https:` URLs.
 *  - Allows loopback `http:` (`localhost`, `127.0.0.1`, `[::1]`) for local CLI / desktop agents.
 *  - Allows custom native app schemes (e.g. `cursor://`, `claude://`, `vscode://`).
 */
export function isAllowedRedirectUri(uri: string): boolean {
  if (!uri || uri.length > 2000 || uri.includes('#')) return false;
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  const proto = parsed.protocol.toLowerCase();
  if (proto === 'javascript:' || proto === 'data:' || proto === 'vbscript:' || proto === 'file:') {
    return false;
  }
  if (proto === 'https:') return Boolean(parsed.hostname);
  if (proto === 'http:') {
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  }
  return /^[a-z][a-z0-9+.-]*:$/.test(proto);
}

/**
 * Parses a space-separated OAuth scope string against the supported MCP scope set.
 * Omitting scope defaults to all supported scopes so standard MCP clients that
 * omit an explicit scope parameter get the full admin toolset on consent.
 */
export function parseRequestedScopes(rawScope: string | undefined): McpScope[] {
  if (!rawScope || !rawScope.trim()) {
    return [...ALL_MCP_SCOPES];
  }
  const tokens = rawScope.trim().split(/\s+/);
  const resolved: McpScope[] = [];
  for (const token of tokens) {
    const parsed = McpScope.safeParse(token);
    if (!parsed.success) {
      throw new HttpsError(
        'invalid-argument',
        `Unsupported scope '${token}'. Supported: ${ALL_MCP_SCOPES.join(', ')}.`,
      );
    }
    if (!resolved.includes(parsed.data)) {
      resolved.push(parsed.data);
    }
  }
  return resolved.length > 0 ? resolved : [...ALL_MCP_SCOPES];
}

function headerValue(req: HttpLikeRequest, name: string): string | undefined {
  const raw = req.get?.(name) ?? req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

const MAX_DAILY_REGISTRATIONS = 50;
const FALLBACK_PUBLIC_HOST = 'narrated-night-sky.web.app';
const STRICT_HOST_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[::1\])(?::[0-9]{1,5})?$/i;
const LOOPBACK_HOST_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i;

function sanitizeHost(candidate: string | undefined): string | null {
  if (!candidate) return null;
  const trimmed = candidate.split(',')[0]?.trim() ?? '';
  if (!trimmed || trimmed.length > 255) return null;
  if (!STRICT_HOST_RE.test(trimmed)) return null;
  const portMatch = /:([0-9]{1,5})$/.exec(trimmed);
  if (portMatch) {
    const port = Number(portMatch[1]);
    if (port < 1 || port > 65535) return null;
  }
  return trimmed;
}

function sanitizeProto(candidate: string | undefined): 'http' | 'https' | null {
  if (!candidate) return null;
  const trimmed = candidate.split(',')[0]?.trim().toLowerCase() ?? '';
  if (trimmed === 'http' || trimmed === 'https') return trimmed;
  return null;
}

/**
 * Derives the public origin seen by OAuth clients. Firebase Hosting rewrites set
 * `x-forwarded-host` and `x-forwarded-proto`; both are strictly validated before
 * use so untrusted headers hitting the direct Cloud Run URL can never inject
 * header characters into `WWW-Authenticate` or forge non-HTTP(S) schemes.
 */
export function derivePublicOrigin(req: HttpLikeRequest): string {
  const configured = process.env['MCP_PUBLIC_ORIGIN']?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  const host =
    sanitizeHost(headerValue(req, 'x-forwarded-host')) ??
    sanitizeHost(headerValue(req, 'host')) ??
    FALLBACK_PUBLIC_HOST;

  const isLoopback = LOOPBACK_HOST_RE.test(host);
  const forwardedProto = sanitizeProto(headerValue(req, 'x-forwarded-proto'));
  const reqProto = sanitizeProto(req.protocol);
  // Non-loopback hosts always advertise https unless explicitly overridden in dev.
  const proto = isLoopback ? (forwardedProto ?? reqProto ?? 'http') : 'https';
  return `${proto}://${host}`;
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: [...ALL_MCP_SCOPES],
  };
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...ALL_MCP_SCOPES],
  };
}

function parseFormOrJsonBody(req: HttpLikeRequest): Record<string, unknown> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  const raw =
    typeof req.body === 'string'
      ? req.body
      : Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : req.rawBody?.toString('utf8') ?? '';
  if (!raw.trim()) return {};
  const contentType = (headerValue(req, 'content-type') ?? '').toLowerCase();
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw).entries());
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return Object.fromEntries(new URLSearchParams(raw).entries());
  }
}

function oauthError(
  res: HttpLikeResponse,
  status: number,
  error: string,
  description: string,
): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.status(status).json({ error, error_description: description });
}

interface StoredOAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  grantTypes: string[];
  responseTypes: string[];
  tokenEndpointAuthMethod: 'none' | 'client_secret_post';
  clientSecretHash?: string;
  scope: string;
  createdAt: string;
}

/** RFC 7591 Dynamic Client Registration (`POST /oauth/register`). */
export async function handleDynamicClientRegistration(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    oauthError(res, 405, 'invalid_request', 'Registration requires POST.');
    return;
  }
  const body = parseFormOrJsonBody(req);
  const rawUris = body['redirect_uris'];
  if (!Array.isArray(rawUris) || rawUris.length === 0 || rawUris.length > 10) {
    oauthError(
      res,
      400,
      'invalid_redirect_uri',
      'redirect_uris must be a non-empty array of up to 10 valid URIs.',
    );
    return;
  }
  const redirectUris: string[] = [];
  for (const item of rawUris) {
    if (typeof item !== 'string' || !isAllowedRedirectUri(item)) {
      oauthError(
        res,
        400,
        'invalid_redirect_uri',
        `Disallowed redirect_uri: ${String(item).slice(0, 120)}`,
      );
      return;
    }
    redirectUris.push(item);
  }

  const clientName =
    typeof body['client_name'] === 'string' && body['client_name'].trim()
      ? body['client_name'].trim().slice(0, 150)
      : 'MCP Client';

  const authMethod =
    body['token_endpoint_auth_method'] === 'client_secret_post'
      ? 'client_secret_post'
      : 'none';

  let scopes: McpScope[];
  try {
    scopes = parseRequestedScopes(typeof body['scope'] === 'string' ? body['scope'] : undefined);
  } catch (err) {
    oauthError(
      res,
      400,
      'invalid_client_metadata',
      err instanceof Error ? err.message : 'Invalid scope.',
    );
    return;
  }

  const clientId = `mcp_${randomBytes(16).toString('hex')}`;
  const clientSecret = authMethod === 'client_secret_post' ? randomToken(32) : undefined;
  const now = new Date().toISOString();

  const stored: StoredOAuthClient = {
    clientId,
    clientName,
    redirectUris,
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    tokenEndpointAuthMethod: authMethod,
    ...(clientSecret ? { clientSecretHash: sha256Hex(clientSecret) } : {}),
    scope: scopes.join(' '),
    createdAt: now,
  };

  const db = getFirestore();
  const day = now.slice(0, 10);
  const counterRef = db.collection('oauthRegistrationDays').doc(day);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(counterRef);
      const count = (snap.data()?.['count'] as number | undefined) ?? 0;
      if (count >= MAX_DAILY_REGISTRATIONS) {
        throw new Error('rate_limited');
      }
      tx.set(counterRef, { count: count + 1, updatedAt: now }, { merge: true });
      tx.set(db.collection('oauthClients').doc(clientId), stored);
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'rate_limited') {
      oauthError(
        res,
        429,
        'too_many_requests',
        `Daily OAuth client registration limit (${MAX_DAILY_REGISTRATIONS}/day) exceeded.`,
      );
      return;
    }
    throw err;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({
    client_id: clientId,
    ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: stored.grantTypes,
    response_types: stored.responseTypes,
    token_endpoint_auth_method: authMethod,
    scope: stored.scope,
  });
}

async function resolveClientForAuth(
  clientId: string,
  redirectUri: string,
): Promise<StoredOAuthClient> {
  const snap = await getFirestore().collection('oauthClients').doc(clientId).get();
  if (!snap.exists) {
    throw new HttpsError('not-found', `Unknown OAuth client '${clientId}'.`);
  }
  const client = snap.data() as StoredOAuthClient;
  if (!Array.isArray(client.redirectUris) || !client.redirectUris.includes(redirectUri)) {
    throw new HttpsError(
      'invalid-argument',
      'redirect_uri does not match any URI registered for this OAuth client.',
    );
  }
  return client;
}

/**
 * Console consent page step 1: validates the client, redirect_uri, PKCE challenge,
 * and requested scopes so the admin sees accurate details before approving.
 */
export const getOAuthAuthorizeInfo = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(GetOAuthAuthorizeInfoRequest, request.data);
  await requireLiveGrant(actor);

  const client = await resolveClientForAuth(payload.clientId, payload.redirectUri);
  const scopes = parseRequestedScopes(payload.scope);

  const response: GetOAuthAuthorizeInfoResponse = {
    ok: true,
    clientId: client.clientId,
    clientName: client.clientName,
    redirectUri: payload.redirectUri,
    scopes,
    ...(payload.state !== undefined ? { state: payload.state } : {}),
  };
  return response;
});

/**
 * Console consent page step 2: mints a single-use, 5-minute PKCE authorization code
 * and returns the validated redirect URL for the browser to navigate to.
 */
export const approveOAuthAuthorization = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(ApproveOAuthAuthorizationRequest, request.data);
  await requireLiveGrant(actor);

  const client = await resolveClientForAuth(payload.clientId, payload.redirectUri);

  let email: string | undefined;
  try {
    const userRecord = await getAuth().getUser(actor);
    email = userRecord.email ?? undefined;
  } catch {
    email = typeof request.auth?.token?.['email'] === 'string'
      ? (request.auth.token['email'] as string)
      : undefined;
  }

  const code = randomToken(32);
  const codeHash = sha256Hex(code);
  const now = Date.now();

  await getFirestore()
    .collection('oauthCodes')
    .doc(codeHash)
    .set({
      clientId: client.clientId,
      clientName: client.clientName,
      redirectUri: payload.redirectUri,
      codeChallenge: payload.codeChallenge,
      codeChallengeMethod: payload.codeChallengeMethod,
      scopes: payload.scopes,
      uid: actor,
      ...(email ? { email } : {}),
      ...(payload.resource ? { resource: payload.resource } : {}),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + AUTH_CODE_TTL_MS).toISOString(),
      used: false,
    });

  await writeAudit({
    actorUid: actor,
    action: 'oauth.approve',
    target: client.clientId,
    after: {
      clientName: client.clientName,
      scopes: payload.scopes,
      redirectUri: payload.redirectUri,
    },
  });

  const redirect = new URL(payload.redirectUri);
  redirect.searchParams.set('code', code);
  if (payload.state !== undefined) {
    redirect.searchParams.set('state', payload.state);
  }

  const response: ApproveOAuthAuthorizationResponse = {
    ok: true,
    redirectUrl: redirect.toString(),
  };
  return response;
});

/** Revokes an OAuth grant and every access/refresh token linked to it. */
export const revokeOAuthGrant = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(RevokeOAuthGrantRequest, request.data);
  await requireLiveGrant(actor);

  const db = getFirestore();
  const grantRef = db.collection('oauthGrants').doc(payload.grantId);
  const snap = await grantRef.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', `No OAuth grant called ${payload.grantId}.`);
  }

  const now = new Date().toISOString();
  await grantRef.update({ revoked: true, revokedAt: now, revokedBy: actor });

  const tokensSnap = await db
    .collection('oauthTokens')
    .where('grantId', '==', payload.grantId)
    .where('revoked', '==', false)
    .get();
  const BATCH_CHUNK = 450;
  for (let i = 0; i < tokensSnap.docs.length; i += BATCH_CHUNK) {
    const batch = db.batch();
    for (const doc of tokensSnap.docs.slice(i, i + BATCH_CHUNK)) {
      batch.update(doc.ref, { revoked: true, revokedAt: now });
    }
    await batch.commit();
  }

  await writeAudit({
    actorUid: actor,
    action: 'oauth.revoke',
    target: payload.grantId,
    before: { revoked: snap.data()?.['revoked'] ?? false },
    after: {
      revoked: true,
      clientId: snap.data()?.['clientId'] ?? null,
      clientName: snap.data()?.['clientName'] ?? null,
    },
  });
  return { ok: true as const };
});

async function issueTokenPair(params: {
  grantId: string;
  clientId: string;
  clientName: string;
  uid: string;
  email?: string;
  scopes: McpScope[];
}): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
  const db = getFirestore();
  const accessToken = randomToken(32);
  const refreshToken = randomToken(32);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const batch = db.batch();
  batch.set(db.collection('oauthTokens').doc(sha256Hex(accessToken)), {
    kind: 'access',
    grantId: params.grantId,
    clientId: params.clientId,
    clientName: params.clientName,
    uid: params.uid,
    ...(params.email ? { email: params.email } : {}),
    scopes: params.scopes,
    createdAt: nowIso,
    expiresAt: new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString(),
    revoked: false,
  });
  batch.set(db.collection('oauthTokens').doc(sha256Hex(refreshToken)), {
    kind: 'refresh',
    grantId: params.grantId,
    clientId: params.clientId,
    clientName: params.clientName,
    uid: params.uid,
    ...(params.email ? { email: params.email } : {}),
    scopes: params.scopes,
    createdAt: nowIso,
    expiresAt: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString(),
    revoked: false,
  });
  await batch.commit();

  return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}

function validateClientSecretIfRequired(
  client: StoredOAuthClient,
  providedSecret: unknown,
): boolean {
  if (client.tokenEndpointAuthMethod !== 'client_secret_post') return true;
  if (!client.clientSecretHash || typeof providedSecret !== 'string') return false;
  return verifySecretHash(providedSecret, client.clientSecretHash);
}

/** OAuth 2.1 Token Endpoint (`POST /oauth/token`). */
export async function handleTokenEndpoint(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    oauthError(res, 405, 'invalid_request', 'Token endpoint requires POST.');
    return;
  }
  const body = parseFormOrJsonBody(req);
  const grantType = typeof body['grant_type'] === 'string' ? body['grant_type'] : '';
  const db = getFirestore();

  if (grantType === 'authorization_code') {
    const code = typeof body['code'] === 'string' ? body['code'] : '';
    const clientId = typeof body['client_id'] === 'string' ? body['client_id'] : '';
    const redirectUri = typeof body['redirect_uri'] === 'string' ? body['redirect_uri'] : '';
    const codeVerifier = typeof body['code_verifier'] === 'string' ? body['code_verifier'] : '';

    if (!code || !clientId || !redirectUri || !codeVerifier) {
      oauthError(
        res,
        400,
        'invalid_request',
        'code, client_id, redirect_uri, and code_verifier are required.',
      );
      return;
    }

    const clientSnap = await db.collection('oauthClients').doc(clientId).get();
    if (!clientSnap.exists) {
      oauthError(res, 401, 'invalid_client', 'Unknown client_id.');
      return;
    }
    const client = clientSnap.data() as StoredOAuthClient;
    if (!validateClientSecretIfRequired(client, body['client_secret'])) {
      oauthError(res, 401, 'invalid_client', 'Invalid client_secret.');
      return;
    }

    const codeRef = db.collection('oauthCodes').doc(sha256Hex(code));
    type StoredCode = {
      clientId: string;
      clientName: string;
      redirectUri: string;
      codeChallenge: string;
      scopes: McpScope[];
      uid: string;
      email?: string;
      expiresAt: string;
      used: boolean;
    };

    let codeDoc: StoredCode;
    try {
      codeDoc = await db.runTransaction(async (tx) => {
        const snap = await tx.get(codeRef);
        if (!snap.exists) {
          throw new Error('not_found');
        }
        const data = snap.data() as StoredCode;
        if (data.used) {
          throw new Error('reused');
        }
        tx.update(codeRef, { used: true, usedAt: new Date().toISOString() });
        return data;
      });
    } catch {
      oauthError(res, 400, 'invalid_grant', 'Authorization code is invalid or already used.');
      return;
    }

    if (Date.parse(codeDoc.expiresAt) < Date.now()) {
      oauthError(res, 400, 'invalid_grant', 'Authorization code has expired.');
      return;
    }
    if (codeDoc.clientId !== clientId || codeDoc.redirectUri !== redirectUri) {
      oauthError(res, 400, 'invalid_grant', 'client_id or redirect_uri mismatch.');
      return;
    }
    if (!verifyPkceS256(codeVerifier, codeDoc.codeChallenge)) {
      oauthError(res, 400, 'invalid_grant', 'PKCE code_verifier verification failed.');
      return;
    }

    try {
      await requireLiveGrant(codeDoc.uid);
    } catch {
      oauthError(res, 403, 'access_denied', 'Admin grant is no longer active.');
      return;
    }

    const grantId = `grant_${randomBytes(12).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const grantDoc: OAuthGrantDoc = OAuthGrantDoc.parse({
      id: grantId,
      clientId: codeDoc.clientId,
      clientName: codeDoc.clientName,
      uid: codeDoc.uid,
      ...(codeDoc.email ? { email: codeDoc.email } : {}),
      scopes: codeDoc.scopes,
      createdAt: nowIso,
      lastUsedAt: nowIso,
      revoked: false,
    });
    await db.collection('oauthGrants').doc(grantId).set(grantDoc);

    const pair = await issueTokenPair({
      grantId,
      clientId: codeDoc.clientId,
      clientName: codeDoc.clientName,
      uid: codeDoc.uid,
      email: codeDoc.email,
      scopes: codeDoc.scopes,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(200).json({
      access_token: pair.accessToken,
      token_type: 'Bearer',
      expires_in: pair.expiresIn,
      refresh_token: pair.refreshToken,
      scope: codeDoc.scopes.join(' '),
    });
    return;
  }

  if (grantType === 'refresh_token') {
    const refreshToken = typeof body['refresh_token'] === 'string' ? body['refresh_token'] : '';
    const clientId = typeof body['client_id'] === 'string' ? body['client_id'] : '';
    if (!refreshToken) {
      oauthError(res, 400, 'invalid_request', 'refresh_token is required.');
      return;
    }

    const tokenRef = db.collection('oauthTokens').doc(sha256Hex(refreshToken));
    type StoredToken = {
      kind: 'access' | 'refresh';
      grantId: string;
      clientId: string;
      clientName: string;
      uid: string;
      email?: string;
      scopes: McpScope[];
      expiresAt: string;
      revoked: boolean;
    };

    const tokenSnap = await tokenRef.get();
    if (!tokenSnap.exists) {
      oauthError(res, 400, 'invalid_grant', 'Refresh token is invalid or revoked.');
      return;
    }
    const candidate = tokenSnap.data() as StoredToken;
    if (candidate.kind !== 'refresh' || candidate.revoked) {
      oauthError(res, 400, 'invalid_grant', 'Refresh token is invalid or revoked.');
      return;
    }
    if (clientId && candidate.clientId !== clientId) {
      oauthError(res, 400, 'invalid_grant', 'client_id mismatch.');
      return;
    }

    const clientSnap = await db.collection('oauthClients').doc(candidate.clientId).get();
    if (!clientSnap.exists) {
      oauthError(res, 401, 'invalid_client', 'OAuth client no longer exists.');
      return;
    }
    const client = clientSnap.data() as StoredOAuthClient;
    if (!validateClientSecretIfRequired(client, body['client_secret'])) {
      oauthError(res, 401, 'invalid_client', 'Invalid client_secret.');
      return;
    }

    if (Date.parse(candidate.expiresAt) < Date.now()) {
      oauthError(res, 400, 'invalid_grant', 'Refresh token has expired.');
      return;
    }

    const grantSnap = await db.collection('oauthGrants').doc(candidate.grantId).get();
    if (!grantSnap.exists || grantSnap.data()?.['revoked'] === true) {
      oauthError(res, 400, 'invalid_grant', 'OAuth grant has been revoked.');
      return;
    }

    try {
      await requireLiveGrant(candidate.uid);
    } catch {
      oauthError(res, 403, 'access_denied', 'Admin grant is no longer active.');
      return;
    }

    let stored: StoredToken;
    try {
      stored = await db.runTransaction(async (tx) => {
        const snap = await tx.get(tokenRef);
        if (!snap.exists) throw new Error('not_found');
        const data = snap.data() as StoredToken;
        if (data.kind !== 'refresh' || data.revoked) throw new Error('invalid');
        // Rotate refresh token atomically only after client auth and grant checks pass.
        tx.update(tokenRef, { revoked: true, rotatedAt: new Date().toISOString() });
        return data;
      });
    } catch {
      oauthError(res, 400, 'invalid_grant', 'Refresh token is invalid or revoked.');
      return;
    }

    const pair = await issueTokenPair({
      grantId: stored.grantId,
      clientId: stored.clientId,
      clientName: stored.clientName,
      uid: stored.uid,
      email: stored.email,
      scopes: stored.scopes,
    });
    await grantSnap.ref.update({ lastUsedAt: new Date().toISOString() });

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.status(200).json({
      access_token: pair.accessToken,
      token_type: 'Bearer',
      expires_in: pair.expiresIn,
      refresh_token: pair.refreshToken,
      scope: stored.scopes.join(' '),
    });
    return;
  }

  oauthError(res, 400, 'unsupported_grant_type', `Unsupported grant_type '${grantType}'.`);
}

/** RFC 7009 Token Revocation (`POST /oauth/revoke`). */
export async function handleRevokeEndpoint(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    oauthError(res, 405, 'invalid_request', 'Revocation requires POST.');
    return;
  }
  const body = parseFormOrJsonBody(req);
  const token = typeof body['token'] === 'string' ? body['token'] : '';
  if (token) {
    const db = getFirestore();
    const ref = db.collection('oauthTokens').doc(sha256Hex(token));
    const snap = await ref.get();
    if (snap.exists) {
      const now = new Date().toISOString();
      const grantId = snap.data()?.['grantId'] as string | undefined;
      await ref.update({ revoked: true, revokedAt: now });
      if (grantId && snap.data()?.['kind'] === 'refresh') {
        await db.collection('oauthGrants').doc(grantId).set(
          { revoked: true, revokedAt: now },
          { merge: true },
        );
      }
    }
  }
  // RFC 7009 §2.2: always return 200 even if the token was unknown or already revoked.
  res.status(200).json({ ok: true });
}

/**
 * Verifies an MCP `Authorization: Bearer <token>` header against `oauthTokens/`,
 * `oauthGrants/`, and the live `adminGrants/{uid}` document.
 */
export async function verifyMcpBearerToken(
  authHeader: string | undefined,
): Promise<VerifiedMcpAuth | null> {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const db = getFirestore();
  const snap = await db.collection('oauthTokens').doc(sha256Hex(token)).get();
  if (!snap.exists) return null;

  const data = snap.data() as {
    kind?: string;
    grantId?: string;
    clientId?: string;
    clientName?: string;
    uid?: string;
    email?: string;
    scopes?: McpScope[];
    expiresAt?: string;
    revoked?: boolean;
  };
  if (data.kind !== 'access' || data.revoked === true) return null;
  if (!data.expiresAt || Date.parse(data.expiresAt) < Date.now()) return null;
  if (!data.uid || !data.grantId || !data.clientId) return null;

  const grantSnap = await db.collection('oauthGrants').doc(data.grantId).get();
  if (!grantSnap.exists || grantSnap.data()?.['revoked'] === true) return null;

  try {
    await requireLiveGrant(data.uid);
  } catch {
    return null;
  }

  // Best-effort lastUsedAt touch so the console reflects active agents.
  grantSnap.ref.update({ lastUsedAt: new Date().toISOString() }).catch(() => undefined);

  return {
    uid: data.uid,
    email: data.email,
    grantId: data.grantId,
    clientId: data.clientId,
    clientName: data.clientName ?? data.clientId,
    scopes: Array.isArray(data.scopes) ? data.scopes : [],
  };
}
