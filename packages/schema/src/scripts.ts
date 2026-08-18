import { z } from 'zod';

import { IsoTimestamp, Language, ScriptId, ScriptMode, Uid } from './common.js';

// The script data model (frontend/PLAN.md §6). The head doc deliberately KEEPS the
// exact shape functions/ synthesize + listScripts read today — `text` is a copy of the
// published version's text, `revision` is the phone's cache-key component — so the
// phone path never changes while the console gains a versions subcollection.
//
// The revision trap: `revision` means THE WORDS CHANGED. Publish → bump. Metadata edit
// → must NOT bump, or every device re-bills the whole corpus for a typo in a title.
// Only the publish/rollback callable writes it.

/** The narration event kind a script is written for (matches the :sky engine's vocabulary). */
export const ScriptKind = z.enum(['any', 'rising', 'culminating', 'descending']);
export type ScriptKind = z.infer<typeof ScriptKind>;

/**
 * A script's register — both a listener filter and a variety axis. 'preview' is
 * the one non-register: the audition line the settings screen plays, which lives
 * in the corpus so the proxy will speak it, but is not narration.
 */
export const ScriptTag = z.enum(['dreamy', 'historical', 'scientific', 'informative', 'preview']);
export type ScriptTag = z.infer<typeof ScriptTag>;

/** scripts/{scriptId} — the head document. */
export const ScriptHead = z.object({
  // App-facing (read by functions/; unchanged from the seeded shape):
  id: ScriptId,
  /** Empty only for the special `preview` doc, which belongs to no sky object. */
  objectId: z.string().max(100),
  mode: ScriptMode,
  kind: ScriptKind,
  variant: z.string().min(1).max(10),
  tags: z.array(ScriptTag),
  lang: Language,
  enabled: z.boolean(),
  /** The phone's cache-key component. Written only by publish/rollback. */
  revision: z.number().int().min(1),
  /** Copy of the published version's text — what synthesize reads. */
  text: z.string().min(1),
  // Console-facing:
  title: z.string().min(1).max(300),
  publishedVersionId: z.string().nullable(),
  draftVersionId: z.string().nullable(),
  latestVersion: z.number().int().min(0),
  createdAt: IsoTimestamp,
  createdBy: Uid,
  updatedAt: IsoTimestamp,
  updatedBy: Uid,
});
export type ScriptHead = z.infer<typeof ScriptHead>;

/**
 * scripts/{scriptId}/versions/{versionId} — immutable, with one sanctioned exception:
 * `nextVersionId` is written exactly once, by the callable that creates version N+1,
 * onto version N (PLAN §3.2). The text of a version never changes; an edit is a new
 * version and a head-pointer move. That is what makes rollback trivial and audit honest.
 */
export const ScriptVersion = z.object({
  text: z.string().min(1),
  version: z.number().int().min(1),
  prevVersionId: z.string().nullable(),
  nextVersionId: z.string().nullable(),
  authorKind: z.enum(['human', 'agent']),
  agentRunId: z.string().optional(),
  model: z.string().optional(),
  promptVersion: z.string().optional(),
  createdAt: IsoTimestamp,
  createdBy: Uid,
  notes: z.string().max(2000).optional(),
});
export type ScriptVersion = z.infer<typeof ScriptVersion>;

// ---------------------------------------------------------------------------
// Callable payloads (M5). One request/response pair per mutation; reads go
// straight to Firestore under the admin claim.

/** The words are the ceiling Cloud TTS accepts per request; nothing near it exists today. */
export const MAX_SCRIPT_TEXT = 20_000;

export const CreateScriptRequest = z.object({
  id: ScriptId,
  objectId: z.string().max(100),
  mode: ScriptMode,
  kind: ScriptKind,
  variant: z.string().min(1).max(10),
  tags: z.array(ScriptTag),
  lang: Language,
  title: z.string().min(1).max(300),
  text: z.string().min(1).max(MAX_SCRIPT_TEXT),
  notes: z.string().max(2000).optional(),
});
export type CreateScriptRequest = z.infer<typeof CreateScriptRequest>;

export const SaveDraftRequest = z.object({
  id: ScriptId,
  text: z.string().min(1).max(MAX_SCRIPT_TEXT),
  notes: z.string().max(2000).optional(),
});
export type SaveDraftRequest = z.infer<typeof SaveDraftRequest>;

export const VersionResponse = z.object({
  ok: z.literal(true),
  versionId: z.string(),
  version: z.number().int(),
});
export type VersionResponse = z.infer<typeof VersionResponse>;

/** No versionId = publish the current draft. */
export const PublishScriptRequest = z.object({
  id: ScriptId,
  versionId: z.string().optional(),
});
export type PublishScriptRequest = z.infer<typeof PublishScriptRequest>;

/** Rollback is a publish of an earlier version, never an undo (PLAN §6). */
export const RollbackScriptRequest = z.object({
  id: ScriptId,
  versionId: z.string(),
});
export type RollbackScriptRequest = z.infer<typeof RollbackScriptRequest>;

export const PublishResponse = z.object({
  ok: z.literal(true),
  publishedVersionId: z.string(),
  /** Bumped: every device re-synthesises this script. The point, and the bill. */
  revision: z.number().int(),
});
export type PublishResponse = z.infer<typeof PublishResponse>;

/**
 * Metadata only — MUST NOT touch `revision` or `text` (the revision trap, §6).
 * The words change through saveDraft + publish, nowhere else.
 */
export const UpdateScriptMetadataRequest = z.object({
  id: ScriptId,
  title: z.string().min(1).max(300).optional(),
  objectId: z.string().max(100).optional(),
  mode: ScriptMode.optional(),
  kind: ScriptKind.optional(),
  variant: z.string().min(1).max(10).optional(),
  tags: z.array(ScriptTag).optional(),
});
export type UpdateScriptMetadataRequest = z.infer<typeof UpdateScriptMetadataRequest>;

export const SetScriptEnabledRequest = z.object({
  id: ScriptId,
  enabled: z.boolean(),
});
export type SetScriptEnabledRequest = z.infer<typeof SetScriptEnabledRequest>;
