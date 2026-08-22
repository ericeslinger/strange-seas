/**
 * previewSynthesis — the sharp one (frontend/PLAN.md §8/M9).
 *
 * The only endpoint in the system that speaks arbitrary text with arbitrary
 * instructions. That is its purpose, and why it sits in the admin codebase
 * behind the full guard chain, meters every character against a per-admin daily
 * cap, archives what it made, and writes the resolved parameters to the audit
 * log — an expensive afternoon must be explicable afterwards.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  AuditionHistoryEntry,
  PreviewSynthesisRequest,
  PreviewSynthesisResponse,
  VoiceCluster,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';
import { ResolvedVoice, synthesizePreview } from './tts.js';

/** Fallback daily cap; config/limits.auditionDailyChars overrides (edited in M10's UI). */
export const DEFAULT_AUDITION_DAILY_CHARS = 100_000;

const LANGUAGE = 'en-US';

async function resolveText(payload: PreviewSynthesisRequest): Promise<string> {
  if (payload.rawText != null) return payload.rawText;
  const snapshot = await getFirestore().collection('scripts').doc(payload.scriptId!).get();
  const text = snapshot.data()?.['text'];
  if (typeof text !== 'string' || !text.trim()) {
    throw new HttpsError('not-found', `No script called ${payload.scriptId}.`);
  }
  return text;
}

async function resolveVoice(payload: PreviewSynthesisRequest): Promise<ResolvedVoice> {
  if (payload.voiceParams) {
    const p = payload.voiceParams;
    return {
      provider: p.provider,
      voice: p.voice,
      promptText: p.promptText ?? null,
      speed: p.speed ?? null,
      language: LANGUAGE,
    };
  }
  const snapshot = await getFirestore()
    .collection('voiceClusters').doc(payload.clusterId!).get();
  if (!snapshot.exists) {
    throw new HttpsError(
      'failed-precondition',
      `Cluster ${payload.clusterId} is not seeded — run tools/seed_clusters.mjs.`,
    );
  }
  const cluster = VoiceCluster.parse(snapshot.data());
  return {
    provider: cluster.provider,
    voice: cluster.voiceName,
    promptText: payload.stylePromptOverride?.trim() || cluster.promptText || null,
    speed: cluster.speakingRate ?? null,
    language: LANGUAGE,
  };
}

/**
 * Spend the characters against today's cap, atomically, BEFORE synthesis — a
 * failed reservation costs nothing, an unmetered success is exactly the leak
 * this exists to prevent. Returns what remains.
 */
async function reserveDailyChars(uid: string, characters: number): Promise<number> {
  const db = getFirestore();
  const day = new Date().toISOString().slice(0, 10);
  const ref = db.collection('adminUsage').doc(uid).collection('days').doc(day);

  return db.runTransaction(async (tx) => {
    const limits = await tx.get(db.collection('config').doc('limits'));
    const cap =
      (limits.data()?.['auditionDailyChars'] as number | undefined) ??
      DEFAULT_AUDITION_DAILY_CHARS;
    const today = (await tx.get(ref)).data();
    const spent = (today?.['auditionCharacters'] as number | undefined) ?? 0;
    if (spent + characters > cap) {
      throw new HttpsError(
        'resource-exhausted',
        `Daily audition cap: ${spent} of ${cap} characters used, ${characters} requested.`,
      );
    }
    tx.set(
      ref,
      {
        auditionCharacters: spent + characters,
        requests: ((today?.['requests'] as number | undefined) ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
    return cap - spent - characters;
  });
}

export const previewSynthesis = onCall({ timeoutSeconds: 120 }, async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(PreviewSynthesisRequest, request.data);
  await requireLiveGrant(actor);

  const text = await resolveText(payload);
  const voice = await resolveVoice(payload);
  const remaining = await reserveDailyChars(actor, text.length);

  const audioBase64 = await synthesizePreview(text, voice);

  // Archive best-effort: audition is for listening, the file is the receipt.
  // A missing bucket (Storage not yet enabled in prod) must not eat the audio.
  const previewId = `${Date.now()}`;
  const previewPath = `previews/${actor}/${previewId}.mp3`;
  let archivedPath: string | null = previewPath;
  try {
    await getStorage().bucket().file(previewPath)
      .save(Buffer.from(audioBase64, 'base64'), { contentType: 'audio/mpeg' });
  } catch {
    archivedPath = null;
  }

  // The replayable record (auditionHistory/): unlike the audit log, this one
  // carries the words themselves, so "which prompt was that good take?" is
  // answerable from the Audition page a week later. The mp3 at previewPath
  // ages out under the 30-day Storage lifecycle rule; the row remains as the
  // description of what was rendered.
  await getFirestore()
    .collection('auditionHistory')
    .add(
      AuditionHistoryEntry.parse({
        text,
        scriptId: payload.scriptId ?? null,
        clusterId: payload.clusterId ?? null,
        provider: voice.provider,
        voice: voice.voice,
        promptText: voice.promptText,
        speed: voice.speed,
        characters: text.length,
        previewPath: archivedPath,
        createdAt: new Date().toISOString(),
        createdBy: actor,
      }),
    );

  await writeAudit({
    actorUid: actor,
    action: 'audition',
    target: payload.scriptId ?? 'rawText',
    after: {
      provider: voice.provider,
      voice: voice.voice,
      promptText: voice.promptText,
      speed: voice.speed,
      characters: text.length,
      clusterId: payload.clusterId ?? null,
      previewPath: archivedPath,
    },
  });

  const response: PreviewSynthesisResponse = {
    ok: true,
    audioBase64,
    resolved: {
      provider: voice.provider,
      voice: voice.voice,
      promptText: voice.promptText,
      speed: voice.speed,
      characters: text.length,
    },
    previewPath: archivedPath,
    remainingDailyChars: remaining,
  };
  return response;
});
