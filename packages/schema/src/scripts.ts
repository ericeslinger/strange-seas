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

/** A script's register — both a listener filter and a variety axis. */
export const ScriptTag = z.enum(['dreamy', 'historical', 'scientific', 'informative']);
export type ScriptTag = z.infer<typeof ScriptTag>;

/** scripts/{scriptId} — the head document. */
export const ScriptHead = z.object({
  // App-facing (read by functions/; unchanged from the seeded shape):
  id: ScriptId,
  objectId: z.string().min(1).max(100),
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
