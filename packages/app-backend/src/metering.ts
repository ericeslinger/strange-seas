/**
 * Per-user spend metering (frontend/PLAN.md §8/M10; launch blocker 5's first half).
 *
 * Records what each account costs — the enforcement ceiling comes later and will
 * read what this writes. Two grains: usage/{uid}/months/{YYYY-MM} is the bill,
 * usage/{uid}/days/{YYYY-MM-DD} is the abuse signal (characters/day is the
 * actual exposure; requests/day separates automation from a person sleeping).
 *
 * Written with atomic increments rather than a transaction — there is nothing to
 * read-modify-write, and increments cannot lose concurrent updates.
 */
import { FieldValue, Firestore } from "firebase-admin/firestore";

/**
 * Ballpark USD per million characters, per provider. A planning number for the
 * console's displays, not billing truth — the invoice is the invoice.
 */
export const USD_PER_MILLION_CHARS: Record<string, number> = {
  gemini: 30,
  chirp: 30,
};

export function monthKey(now: Date): string {
  return now.toISOString().slice(0, 7);
}
export function dayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function estimatedCostUsd(characters: number, provider: string): number {
  return (characters / 1_000_000) * (USD_PER_MILLION_CHARS[provider] ?? 30);
}

/**
 * Fire-and-forget from the caller's point of view: a metering hiccup must never
 * cost someone their narration at 2am, so the caller awaits this through
 * [meterSafely] which logs failures instead of throwing.
 */
async function recordUsage(
  db: Firestore,
  uid: string,
  provider: string,
  scriptId: string,
  characters: number,
  now: Date
): Promise<void> {
  const cost = estimatedCostUsd(characters, provider);
  const stamp = now.toISOString();
  const month = db
    .collection("usage").doc(uid).collection("months").doc(monthKey(now));
  const day = db
    .collection("usage").doc(uid).collection("days").doc(dayKey(now));

  await Promise.all([
    month.set(
      {
        characters: FieldValue.increment(characters),
        requests: FieldValue.increment(1),
        estimatedCostUsd: FieldValue.increment(cost),
        [`byProvider.${provider}.characters`]: FieldValue.increment(characters),
        [`byProvider.${provider}.requests`]: FieldValue.increment(1),
        // Distinct-scripts ÷ corpus-size approaching 1.0 is someone pulling the
        // whole corpus. Bounded by corpus size, which is small by design.
        scriptsTouched: FieldValue.arrayUnion(scriptId),
        updatedAt: stamp,
      },
      { merge: true }
    ),
    day.set(
      {
        characters: FieldValue.increment(characters),
        requests: FieldValue.increment(1),
        estimatedCostUsd: FieldValue.increment(cost),
        updatedAt: stamp,
      },
      { merge: true }
    ),
  ]);
}

export async function meterSafely(
  db: Firestore,
  uid: string,
  provider: string,
  scriptId: string,
  characters: number
): Promise<void> {
  try {
    await recordUsage(db, uid, provider, scriptId, characters, new Date());
  } catch (err) {
    // Deliberate fail-open: metering is observability until the ceiling lands.
    console.error(`metering failed for ${uid}: ${err}`);
  }
}
