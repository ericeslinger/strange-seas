import { z } from 'zod';

import { IsoTimestamp, Uid } from './common.js';

// OAuth 2.1 + MCP authorization schemas.
//
// Sensitive OAuth material (client secrets, authorization code hashes, access/refresh
// token hashes) lives in Admin-SDK-only Firestore collections (`oauthClients`,
// `oauthCodes`, `oauthTokens`) that firestore.rules denies to all browser clients.
// `oauthGrants/{grantId}` stores ONLY safe display metadata so the admin console can
// list connected AI agents and revoke them immediately.

export const McpScope = z.enum(['scripts:read', 'scripts:write', 'tts:cache']);
export type McpScope = z.infer<typeof McpScope>;

export const ALL_MCP_SCOPES: readonly McpScope[] = [
  'scripts:read',
  'scripts:write',
  'tts:cache',
] as const;

export const MCP_SCOPE_DESCRIPTIONS: Record<McpScope, string> = {
  'scripts:read': 'Read narration scripts, versions, catalog objects, research, and voice clusters',
  'scripts:write': 'Create scripts, save drafts, edit metadata, publish, rollback, and enable/disable',
  'tts:cache': 'Trigger and inspect server-side TTS audio caching into Cloud Storage',
};

/**
 * oauthGrants/{grantId} — admin-readable metadata for an authorized OAuth agent session.
 * Never carries token values, token hashes, or client secrets.
 */
export const OAuthGrantDoc = z.object({
  id: z.string().min(1).max(128),
  clientId: z.string().min(1).max(128),
  clientName: z.string().min(1).max(200),
  uid: Uid,
  email: z.string().max(320).optional(),
  scopes: z.array(McpScope).min(1),
  createdAt: IsoTimestamp,
  lastUsedAt: IsoTimestamp.optional(),
  revoked: z.boolean(),
  revokedAt: IsoTimestamp.optional(),
  revokedBy: Uid.optional(),
});
export type OAuthGrantDoc = z.infer<typeof OAuthGrantDoc>;

const PkceChallenge = z
  .string()
  .min(43)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'PKCE code_challenge must be base64url');

/** Console consent page: validate an incoming OAuth authorize request and resolve client info. */
export const GetOAuthAuthorizeInfoRequest = z.object({
  clientId: z.string().min(1).max(128),
  redirectUri: z.string().min(1).max(2000),
  responseType: z.literal('code'),
  codeChallenge: PkceChallenge,
  codeChallengeMethod: z.literal('S256'),
  scope: z.string().max(500).optional(),
  // OAuth providers (e.g. Google's custom MCP connector) routinely pack 1KB+ encrypted blobs into state.
  state: z.string().max(4096).optional(),
  resource: z.string().max(2000).optional(),
});
export type GetOAuthAuthorizeInfoRequest = z.infer<typeof GetOAuthAuthorizeInfoRequest>;

export const GetOAuthAuthorizeInfoResponse = z.object({
  ok: z.literal(true),
  clientId: z.string(),
  clientName: z.string(),
  redirectUri: z.string(),
  scopes: z.array(McpScope).min(1),
  state: z.string().optional(),
});
export type GetOAuthAuthorizeInfoResponse = z.infer<typeof GetOAuthAuthorizeInfoResponse>;

/** Console consent page: admin approves an OAuth request and receives a redirect URL with code. */
export const ApproveOAuthAuthorizationRequest = z.object({
  clientId: z.string().min(1).max(128),
  redirectUri: z.string().min(1).max(2000),
  codeChallenge: PkceChallenge,
  codeChallengeMethod: z.literal('S256'),
  scopes: z.array(McpScope).min(1),
  state: z.string().max(4096).optional(),
  resource: z.string().max(2000).optional(),
});
export type ApproveOAuthAuthorizationRequest = z.infer<typeof ApproveOAuthAuthorizationRequest>;

export const ApproveOAuthAuthorizationResponse = z.object({
  ok: z.literal(true),
  redirectUrl: z.string().min(1),
});
export type ApproveOAuthAuthorizationResponse = z.infer<typeof ApproveOAuthAuthorizationResponse>;

/** Console MCP page: immediately revoke an agent's OAuth grant and all its tokens. */
export const RevokeOAuthGrantRequest = z.object({
  grantId: z.string().min(1).max(128),
});
export type RevokeOAuthGrantRequest = z.infer<typeof RevokeOAuthGrantRequest>;
