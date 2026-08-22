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
 * A script's type — both a listener filter and a variety axis. Eric calls this
 * a "type" in the UI; `tag` stays the wire name. A validated slug rather than
 * an enum (PLAN §3, decision 15): the spanning set is deliberately open
 * (~5-10 expected, unknown today), lives in `scriptTypes/{typeId}`, and
 * growing it is a console action, not a schema deploy. 'preview' is the one
 * non-type: the audition line the settings screen plays, which lives in the
 * corpus so the proxy will speak it, but is not narration.
 */
export const ScriptTag = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,30}$/, 'a type is a lowercase slug, e.g. "historical"');
export type ScriptTag = z.infer<typeof ScriptTag>;

/** scriptTypes/{typeId} — the editable registry behind the slug. */
export const ScriptTypeDoc = z.object({
  id: ScriptTag,
  label: z.string().min(1).max(100),
  description: z.string().max(500),
  /**
   * Appended to the overall prompt for runs of this type — the per-type steer
   * ("centre the physics" vs "centre the people"). The pipeline substitutes it
   * as {{typePrompt}} (M16).
   */
  promptAddendum: z.string().max(4000),
  /** Disabled types keep their scripts but drop out of dropdowns and batches. */
  enabled: z.boolean(),
  sortOrder: z.number().int(),
  updatedAt: IsoTimestamp,
  updatedBy: Uid,
});
export type ScriptTypeDoc = z.infer<typeof ScriptTypeDoc>;

export const UpsertScriptTypeRequest = ScriptTypeDoc.omit({
  updatedAt: true,
  updatedBy: true,
}).refine((t) => t.id !== 'preview', { message: "'preview' is not a script type" });
export type UpsertScriptTypeRequest = z.infer<typeof UpsertScriptTypeRequest>;

/**
 * The starting registry (decision 15): the four registers the corpus already
 * uses, plus 'artistic', which Eric named. Seeded by tools/seed_script_types.mjs
 * and the e2e seed; only ever a starting point — the console owns the set.
 */
export const SCRIPT_TYPE_SEED: UpsertScriptTypeRequest[] = [
  {
    id: 'dreamy',
    label: 'Dreamy',
    description: 'Images over information; the sky as something half-remembered.',
    promptAddendum:
      'Favour imagery over facts. Let wonder carry the script; numbers appear only when they ' +
      'deepen the image. The listener should feel the scale more than learn it.',
    enabled: true,
    sortOrder: 1,
  },
  {
    id: 'historical',
    label: 'Historical',
    description: 'Discovery and the people who looked first.',
    promptAddendum:
      'Centre the people: who first saw this, what they thought it was, how the understanding ' +
      'changed. Dates and names must be exact; the drama is in the looking.',
    enabled: true,
    sortOrder: 2,
  },
  {
    id: 'scientific',
    label: 'Scientific',
    description: 'The physics, with current numbers.',
    promptAddendum:
      'Centre the mechanism: what this object is, what it is doing, and the currently accepted ' +
      'numbers for distance, scale and age. Precision is the register; awe comes from accuracy.',
    enabled: true,
    sortOrder: 3,
  },
  {
    id: 'informative',
    label: 'Informative',
    description: 'Plain orientation: what, where, why it matters.',
    promptAddendum:
      'Be plain and clear: what the object is, where it sits in the sky and in space, and why ' +
      'anyone points at it. No poetry required; no jargon allowed.',
    enabled: true,
    sortOrder: 4,
  },
  {
    id: 'artistic',
    label: 'Artistic',
    description: 'Colour, light and composition; metaphor with the facts intact.',
    promptAddendum:
      'Write painterly: colour, light, composition, texture. Metaphor is welcome as long as ' +
      'every underlying fact stays exactly true — beauty is not a license to blur.',
    enabled: true,
    sortOrder: 5,
  },
];

/** scripts/{scriptId} — the head document. */
export const ScriptHead = z.object({
  // App-facing (read by functions/; unchanged from the seeded shape):
  id: ScriptId,
  /** Empty only for the special `preview` doc, which belongs to no sky object. */
  objectId: z.string().max(100),
  mode: ScriptMode,
  kind: ScriptKind,
  /**
   * Which take of this object/mode/kind. Hand-written scripts use '01'; agent scripts use the
   * script TYPE as the variant ('scientific', 'historical', …) so one object's typed batch is
   * N distinct scripts, not N stacked versions of one — the max is sized for type slugs.
   */
  variant: z.string().min(1).max(32),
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
  variant: z.string().min(1).max(32),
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

/**
 * Publish many drafts in one press (PLAN N17).
 *
 * `publishScript` is the considered act on one script. This is the other real shape of the
 * job: a corpus build produces two hundred short clips at once, they are read in one sitting,
 * and the ones that are good are good together. Two hundred round trips to say so is not a
 * review workflow, it is a way of not reviewing.
 *
 * Partial success is the contract, not a fallback: one script whose draft vanished must not
 * cost the other hundred and ninety-nine their publish.
 */
export const PublishScriptsRequest = z.object({
  ids: z.array(ScriptId).min(1).max(300),
});
export type PublishScriptsRequest = z.infer<typeof PublishScriptsRequest>;

export const PublishScriptsResponse = z.object({
  ok: z.literal(true),
  published: z.array(z.string()),
  /** Ids that could not be published, each with the reason, so the page can show it. */
  failed: z.array(z.object({ id: z.string(), reason: z.string() })),
});
export type PublishScriptsResponse = z.infer<typeof PublishScriptsResponse>;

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
  variant: z.string().min(1).max(32).optional(),
  tags: z.array(ScriptTag).optional(),
});
export type UpdateScriptMetadataRequest = z.infer<typeof UpdateScriptMetadataRequest>;

export const SetScriptEnabledRequest = z.object({
  id: ScriptId,
  enabled: z.boolean(),
});
export type SetScriptEnabledRequest = z.infer<typeof SetScriptEnabledRequest>;
