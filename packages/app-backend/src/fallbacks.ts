/**
 * The record of every clip 3.1 refused to speak (PLAN §3.21).
 *
 * The live path answers a refusal by re-rendering in 2.5 rather than leaving someone in the
 * dark, which is right for the listener and useless for Eric: the cue plays, so nothing tells
 * him which wording the classifier declined. This collection is that missing signal — one doc
 * per (script, voice, style), so the Health panel can list exactly what to reword.
 *
 * Deliberately no script text. `listScripts`'s no-text rule is absolute, and a log is not the
 * place to reopen it — the script id is enough to find the words in the console.
 */
import { FieldValue, Firestore } from "firebase-admin/firestore";

export const TTS_FALLBACKS = "ttsFallbacks";

/**
 * One doc per (script, voice, style), so a refusal that keeps happening stays one row with a
 * count rather than a pile the panel has to group. Firestore ids may not contain `/`, and a
 * style is free-text on the cluster path, so everything outside a safe alphabet collapses to
 * `-`; the id is a bucket key, not something to parse back.
 */
export function fallbackDocId(scriptId: string, voice: string, style: string): string {
  const safe = (part: string) => part.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 120);
  return `${safe(scriptId)}__${safe(voice)}__${safe(style)}`;
}

export interface FallbackRecord {
  scriptId: string;
  objectId: string | null;
  voice: string;
  language: string;
  /** Style preset name, or the prompt hash on the cluster path — whichever named the wording. */
  style: string;
  refusedModel: string;
  renderedModel: string;
}

/**
 * Never throws. A logging failure must not cost someone their narration at 2am — the same rule
 * `meterSafely` follows, and the reason both are awaited rather than floated: an unawaited
 * promise in a Cloud Function can be killed when the invocation ends.
 */
export async function recordFallbackSafely(
  db: Firestore,
  record: FallbackRecord,
  now: Date = new Date()
): Promise<void> {
  try {
    await db
      .collection(TTS_FALLBACKS)
      .doc(fallbackDocId(record.scriptId, record.voice, record.style))
      .set({ ...record, count: FieldValue.increment(1), lastAt: now.toISOString() }, { merge: true });
  } catch (error) {
    // Logged, not thrown, and not retried: the listener already has audio.
    console.error("Could not record a TTS fallback", error);
  }
}
