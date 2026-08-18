import { z } from 'zod';

// Shared vocabulary for the console's callable contract and Firestore documents
// (frontend/PLAN.md §6). Both @nightsky/admin-functions and @nightsky/console import
// from here; neither redeclares a type.
//
// Idiom (borrowed from hubbub-club): schema value and inferred type share a name, so
// consumers use `SetAdminGrantRequest` as either. Requests are safeParsed at the onCall
// boundary; responses are plain inferred types.
//
// Timestamps are ISO-8601 strings, written by callables with `new Date().toISOString()`.
// Every write goes through a callable (PLAN §3.3), so nothing ever needs Firestore's
// serverTimestamp sentinel — and ISO strings order lexicographically, survive JSON, and
// look the same on both sides of the wire.

export const IsoTimestamp = z.iso.datetime();
export type IsoTimestamp = z.infer<typeof IsoTimestamp>;

/** A Firebase Auth uid. */
export const Uid = z.string().min(1).max(128);
export type Uid = z.infer<typeof Uid>;

/** BCP-47 like 'en-US'. Required everywhere — serving the wrong language is worse than failing. */
export const Language = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/);
export type Language = z.infer<typeof Language>;

/** Script ids are filename-stem shaped: `vega__sleep__any__01`. */
export const ScriptId = z.string().regex(/^[a-z0-9_-]+$/i).max(200);
export type ScriptId = z.infer<typeof ScriptId>;

/** The viewing-mode hard filter (CLAUDE.md): a `stargazing` script must never play in sleep mode. */
export const ScriptMode = z.enum(['sleep', 'stargazing', 'any']);
export type ScriptMode = z.infer<typeof ScriptMode>;

export const OkResponse = z.object({ ok: z.literal(true) });
export type OkResponse = z.infer<typeof OkResponse>;
