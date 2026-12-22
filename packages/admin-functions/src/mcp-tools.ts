/**
 * MCP tool definitions and dispatcher for the Strange Seas Admin MCP server.
 *
 * Every mutating tool delegates to the exact same transactional domain functions
 * as the console's Firebase callables (`scripts.ts`, `renders.ts`), tagging
 * versions as `authorKind: 'agent'` and stamping `via: 'mcp'` + `oauthClientId`
 * into `auditLog`. Every tool enforces its required OAuth scope before running.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';

import {
  CacheScriptAudioRequest,
  CreateScriptRequest,
  Language,
  McpScope,
  PublishScriptRequest,
  PublishScriptsRequest,
  RollbackScriptRequest,
  SaveDraftRequest,
  ScriptId,
  ScriptMode,
  ScriptTag,
  SetScriptEnabledRequest,
  StartRenderJobRequest,
  UpdateScriptMetadataRequest,
  VoiceCluster,
} from '@nightsky/schema';

import { VerifiedMcpAuth } from './oauth.js';
import { resolveClusterVoice, voiceCacheKey } from './render-cache.js';
import {
  cacheScriptAudioOp,
  getCorpusCacheSummary,
  getScriptCacheStatus,
  startRenderJobOp,
} from './renders.js';
import {
  ScriptMutationContext,
  createScriptOp,
  publishScriptOp,
  publishScriptsOp,
  rollbackScriptOp,
  saveDraftOp,
  setScriptEnabledOp,
  updateScriptMetadataOp,
} from './scripts.js';

export interface McpToolDefinition<T extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  requiredScope: McpScope;
  inputSchema: T;
  handler: (input: z.output<T>, auth: VerifiedMcpAuth) => Promise<unknown>;
}

export interface McpCallToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

function mcpMutationCtx(auth: VerifiedMcpAuth): ScriptMutationContext {
  return {
    authorKind: 'agent',
    via: 'mcp',
    oauthClientId: auth.clientId,
  };
}

const ListScriptsInput = z.object({
  objectId: z.string().max(100).optional(),
  mode: ScriptMode.optional(),
  tag: ScriptTag.optional(),
  enabled: z.boolean().optional(),
  hasUnpublishedDraft: z.boolean().optional(),
  search: z.string().max(200).optional(),
  includeText: z.boolean().default(false),
  limit: z.number().int().min(1).max(200).default(50),
});

const GetScriptInput = z.object({
  id: ScriptId,
  includeVersions: z.boolean().default(true),
  includeCacheStatus: z.boolean().default(true),
});

const ListVoiceClustersInput = z.object({
  language: Language.default('en-US'),
});

const EmptyInput = z.object({});

const GetCatalogObjectInput = z.object({
  objectId: z.string().min(1).max(100),
  includeResearch: z.boolean().default(false),
});

const GetTtsCacheStatusInput = z.object({
  scriptId: ScriptId.optional(),
  language: Language.default('en-US'),
});

const GetTtsCacheJobInput = z.object({
  jobId: z.string().min(1).max(128),
});

function defineTool<T extends z.ZodType>(tool: McpToolDefinition<T>): McpToolDefinition {
  return tool as unknown as McpToolDefinition;
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  // ---- Read tools (scripts:read) ----
  defineTool({
    name: 'list_scripts',
    description:
      'List and filter Strange Seas narration scripts. Returns metadata, draft/published version IDs, and revision numbers (pass includeText: true to include script body text).',
    requiredScope: 'scripts:read',
    inputSchema: ListScriptsInput,
    handler: async (input) => {
      const db = getFirestore();
      let query: FirebaseFirestore.Query = db.collection('scripts');
      if (input.objectId) query = query.where('objectId', '==', input.objectId);
      if (input.mode) query = query.where('mode', '==', input.mode);
      if (input.enabled !== undefined) query = query.where('enabled', '==', input.enabled);

      const snap = await query.get();
      const needle = input.search?.trim().toLowerCase();

      const items: Array<Record<string, unknown>> = snap.docs
        .map((doc): Record<string, unknown> => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) }))
        .filter((s) => {
          if (input.tag) {
            const tags = Array.isArray(s['tags']) ? (s['tags'] as string[]) : [];
            if (!tags.includes(input.tag)) return false;
          }
          if (input.hasUnpublishedDraft !== undefined) {
            const hasDraft =
              typeof s['draftVersionId'] === 'string' &&
              s['draftVersionId'] !== s['publishedVersionId'];
            if (hasDraft !== input.hasUnpublishedDraft) return false;
          }
          if (needle) {
            const hay = `${s['id']} ${s['title'] ?? ''} ${s['text'] ?? ''}`.toLowerCase();
            if (!hay.includes(needle)) return false;
          }
          return true;
        })
        .sort((a, b) => String(a['id']).localeCompare(String(b['id'])));

      const sliced = items.slice(0, input.limit).map((s) => ({
        id: s['id'],
        objectId: s['objectId'] ?? null,
        title: s['title'] ?? null,
        mode: s['mode'] ?? null,
        kind: s['kind'] ?? null,
        variant: s['variant'] ?? null,
        tags: s['tags'] ?? [],
        lang: s['lang'] ?? 'en-US',
        enabled: s['enabled'] ?? false,
        revision: s['revision'] ?? 1,
        publishedVersionId: s['publishedVersionId'] ?? null,
        draftVersionId: s['draftVersionId'] ?? null,
        latestVersion: s['latestVersion'] ?? 0,
        updatedAt: s['updatedAt'] ?? null,
        ...(input.includeText ? { text: s['text'] ?? '' } : {}),
      }));

      return { totalMatched: items.length, returned: sliced.length, scripts: sliced };
    },
  }),

  defineTool({
    name: 'get_script',
    description:
      'Fetch one narration script by id, including its published text, metadata, recent version history, and TTS audio cache status across configured voice clusters.',
    requiredScope: 'scripts:read',
    inputSchema: GetScriptInput,
    handler: async (input) => {
      const db = getFirestore();
      const headRef = db.collection('scripts').doc(input.id);
      const snap = await headRef.get();
      if (!snap.exists) {
        throw new HttpsError('not-found', `No script called ${input.id}.`);
      }
      const head: Record<string, unknown> = {
        id: snap.id,
        ...(snap.data() as Record<string, unknown>),
      };
      const language = typeof head['lang'] === 'string' ? head['lang'] : 'en-US';

      let versions: Array<Record<string, unknown>> | undefined;
      if (input.includeVersions) {
        const verSnap = await headRef
          .collection('versions')
          .orderBy('version', 'desc')
          .limit(20)
          .get();
        versions = verSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
      }

      const cacheStatus = input.includeCacheStatus
        ? await getScriptCacheStatus(input.id, language)
        : undefined;

      return {
        script: head,
        ...(versions ? { versions } : {}),
        ...(cacheStatus ? { cacheStatus } : {}),
      };
    },
  }),

  defineTool({
    name: 'list_voice_clusters',
    description:
      'List the configured voice registers (fieldnote, deep-field, far-country, close) with their provider, voiceName, promptText, speakingRate, and computed voiceKey.',
    requiredScope: 'scripts:read',
    inputSchema: ListVoiceClustersInput,
    handler: async (input) => {
      const snap = await getFirestore().collection('voiceClusters').get();
      const clusters = snap.docs
        .map((d) => VoiceCluster.safeParse(d.data()))
        .filter((r): r is { success: true; data: VoiceCluster } => r.success)
        .map((r) => {
          const voice = resolveClusterVoice(r.data, input.language);
          return {
            ...r.data,
            voiceKey: voiceCacheKey(voice),
          };
        });
      return { language: input.language, clusters };
    },
  }),

  defineTool({
    name: 'list_script_types',
    description:
      'List all registered script types (tag slugs, labels, descriptions, and prompt addenda) from scriptTypes/.',
    requiredScope: 'scripts:read',
    inputSchema: EmptyInput,
    handler: async () => {
      const snap = await getFirestore().collection('scriptTypes').orderBy('sortOrder').get();
      return {
        scriptTypes: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })),
      };
    },
  }),

  defineTool({
    name: 'get_catalog_object',
    description:
      'Fetch an astronomical catalog object from catalogObjects/{objectId} (and optionally its fetched research sources) for fact-checking narration scripts.',
    requiredScope: 'scripts:read',
    inputSchema: GetCatalogObjectInput,
    handler: async (input) => {
      const db = getFirestore();
      const snap = await db.collection('catalogObjects').doc(input.objectId).get();
      if (!snap.exists) {
        throw new HttpsError('not-found', `No catalog object called ${input.objectId}.`);
      }
      let research: Array<Record<string, unknown>> | undefined;
      if (input.includeResearch) {
        const resSnap = await db
          .collection('research')
          .doc(input.objectId)
          .collection('sources')
          .get();
        research = resSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
      }
      return {
        object: { id: snap.id, ...(snap.data() as Record<string, unknown>) },
        ...(research ? { research } : {}),
      };
    },
  }),

  defineTool({
    name: 'get_tts_cache_status',
    description:
      'Inspect server-side TTS audio cache coverage. Pass scriptId to inspect one script across all clusters, or omit scriptId for a corpus-wide coverage summary and recent render jobs.',
    requiredScope: 'scripts:read',
    inputSchema: GetTtsCacheStatusInput,
    handler: async (input) => {
      if (input.scriptId) {
        return getScriptCacheStatus(input.scriptId, input.language);
      }
      return getCorpusCacheSummary(input.language);
    },
  }),

  // ---- Script write tools (scripts:write) ----
  defineTool({
    name: 'create_script',
    description:
      'Create a new narration script with an initial draft v1 (starts disabled until published). IDs follow `{objectId}__{mode}__{kind}__{variant}`.',
    requiredScope: 'scripts:write',
    inputSchema: CreateScriptRequest,
    handler: async (input, auth) => createScriptOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  defineTool({
    name: 'save_script_draft',
    description:
      'Save a new immutable draft version on an existing script. Does not modify the published text or bump revision until publish_script is called.',
    requiredScope: 'scripts:write',
    inputSchema: SaveDraftRequest,
    handler: async (input, auth) => saveDraftOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  defineTool({
    name: 'update_script_metadata',
    description:
      'Update script metadata fields (title, objectId, mode, kind, variant, tags) without touching the script text or bumping revision.',
    requiredScope: 'scripts:write',
    inputSchema: UpdateScriptMetadataRequest,
    handler: async (input, auth) => updateScriptMetadataOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  defineTool({
    name: 'publish_script',
    description:
      'Publish the current draft (or a specific versionId) of a script, copying its text to the live head doc, bumping revision, and enabling on first publish.',
    requiredScope: 'scripts:write',
    inputSchema: PublishScriptRequest,
    handler: async (input, auth) => publishScriptOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  defineTool({
    name: 'publish_scripts',
    description: 'Bulk-publish the current draft of multiple scripts (up to 300) with partial-success reporting.',
    requiredScope: 'scripts:write',
    inputSchema: PublishScriptsRequest,
    handler: async (input, auth) => publishScriptsOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  defineTool({
    name: 'rollback_script',
    description:
      'Roll back a script by publishing an earlier immutable versionId (bumps revision forward so devices drop stale audio).',
    requiredScope: 'scripts:write',
    inputSchema: RollbackScriptRequest,
    handler: async (input, auth) => rollbackScriptOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  defineTool({
    name: 'set_script_enabled',
    description: 'Enable or disable a script in the live app corpus.',
    requiredScope: 'scripts:write',
    inputSchema: SetScriptEnabledRequest,
    handler: async (input, auth) => setScriptEnabledOp(auth.uid, input, mcpMutationCtx(auth)),
  }),

  // ---- TTS caching tools (tts:cache) ----
  defineTool({
    name: 'cache_script_audio',
    description:
      'Synthesize and cache the published TTS audio for one script into Cloud Storage (`renders/...`) across one or more voice clusters (defaults to all live clusters). Skips already-cached renders unless force: true. Remember to publish_script first if you saved a new draft.',
    requiredScope: 'tts:cache',
    inputSchema: CacheScriptAudioRequest,
    handler: async (input, auth) =>
      cacheScriptAudioOp(auth.uid, input, { source: 'mcp', oauthClientId: auth.clientId }),
  }),

  defineTool({
    name: 'start_tts_cache_job',
    description:
      'Queue an asynchronous batch TTS caching job across multiple scripts (or all enabled scripts up to limit) and voice clusters. Returns a jobId you can poll with get_tts_cache_job.',
    requiredScope: 'tts:cache',
    inputSchema: StartRenderJobRequest,
    handler: async (input, auth) =>
      startRenderJobOp(auth.uid, input, { source: 'mcp', oauthClientId: auth.clientId }),
  }),

  defineTool({
    name: 'get_tts_cache_job',
    description: 'Check the status, progress counts, and per-item results of a queued/running/finished TTS cache batch job.',
    requiredScope: 'tts:cache',
    inputSchema: GetTtsCacheJobInput,
    handler: async (input) => {
      const snap = await getFirestore().collection('renderJobs').doc(input.jobId).get();
      if (!snap.exists) {
        throw new HttpsError('not-found', `No render job called ${input.jobId}.`);
      }
      return { jobId: snap.id, ...(snap.data() as Record<string, unknown>) };
    },
  }),
];

const TOOL_BY_NAME = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));

function toMcpInputSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = json;
  return rest;
}

/** Lists tools visible to the token's granted OAuth scopes. */
export function listMcpTools(grantedScopes: readonly McpScope[]) {
  const allowed = new Set(grantedScopes);
  return MCP_TOOLS.filter((tool) => allowed.has(tool.requiredScope)).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: toMcpInputSchema(tool.inputSchema),
  }));
}

/** Validates scope and input, runs the tool, and formats an MCP CallToolResult. */
export async function callMcpTool(
  name: string,
  args: unknown,
  auth: VerifiedMcpAuth,
): Promise<McpCallToolResult> {
  const tool = TOOL_BY_NAME.get(name);
  if (!tool) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Unknown tool: ${name}` }],
    };
  }
  if (!auth.scopes.includes(tool.requiredScope)) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Insufficient OAuth scope: tool '${name}' requires '${tool.requiredScope}'.`,
        },
      ],
    };
  }

  const parsed = tool.inputSchema.safeParse(args ?? {});
  if (!parsed.success) {
    return {
      isError: true,
      content: [{ type: 'text', text: `Invalid arguments:\n${z.prettifyError(parsed.error)}` }],
    };
  }

  try {
    const result = await tool.handler(parsed.data, auth);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
    };
  }
}
