/**
 * Cloud TTS for auditions — a deliberate, minimal duplicate of
 * functions/src/providers.ts rather than a shared module: the two codebases run
 * as different identities on different deploy cadences, and a shared runtime
 * dependency would couple exactly what the split exists to decouple (PLAN §3).
 * The knowledge transfers, the code does not.
 */
import { GoogleAuth } from 'google-auth-library';
import { HttpsError } from 'firebase-functions/v2/https';

import { FIXTURE_MP3_BASE64 } from './fixture-audio.js';

const CLOUD_TTS = 'https://texttospeech.googleapis.com/v1/text:synthesize';
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
/**
 * The audition path's copy of the live default (`app-backend/src/providers.ts`), kept in step by
 * hand for the reason at the top of this file.
 *
 * No fallback here, deliberately: the live path silently drops to 2.5 rather than leave someone
 * in the dark without a cue, but an audition exists to tell Eric what a voice and a prompt
 * actually do. A refusal quietly answered in a different model would hide exactly the finding he
 * is auditioning for.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-tts-preview';

/**
 * The Vertex speech path (PLAN N16). Global endpoint, not a region — the same reasoning as
 * llm.ts: regional endpoints stopped receiving new models after the 2.5 family, so a
 * regional pin re-creates the missing-model bug every time Google ships a generation.
 *
 * Probed 2026-08-22 with ADC and no API key of any kind: both this and
 * `gemini-2.5-flash-tts` answer here. `speechConfig` with a voice name is **required** —
 * omitting it is a bare `INVALID_ARGUMENT` that says nothing about which argument.
 */
export const VERTEX_TTS_MODEL = 'gemini-3.1-flash-tts-preview';
const VERTEX_HOST = 'aiplatform.googleapis.com';
const VERTEX_LOCATION = 'global';

const auth = new GoogleAuth({ scopes: [SCOPE] });

/** Set by the emulator itself; cannot arrive over the wire. */
export const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

export interface ResolvedVoice {
  provider: 'gemini' | 'chirp' | 'vertex';
  voice: string;
  promptText: string | null;
  speed: number | null;
  language: string;
}

/**
 * A 44-byte RIFF/WAVE header for signed 16-bit little-endian PCM.
 *
 * Vertex returns `audio/l16; rate=24000; channels=1` — raw samples with nothing in front of
 * them. Nothing plays that: an <audio> element handed bare PCM reports a decode error, which
 * from the outside looks exactly like the model having returned no audio. Cloud TTS hides
 * this by encoding to MP3 for us; the path with the batch API does not.
 *
 * Exported for its spec, and pure: bytes in, bytes out, no clock and no network.
 */
export function wavHeader(pcmBytes: number, sampleRate: number, channels = 1): Buffer {
  const bitsPerSample = 16;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBytes, 4); // everything after this field
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM fmt chunk length
  header.writeUInt16LE(1, 20); // 1 = uncompressed PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28); // byte rate
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBytes, 40);
  return header;
}

/**
 * `audio/l16; rate=24000; channels=1` → the numbers. Defaults match what the model has
 * actually returned, but they are read rather than assumed: a sample rate off by a factor
 * plays as a chipmunk or a ghost, and that is a confusing way to learn the format changed.
 */
export function parsePcmMime(mimeType: string): { sampleRate: number; channels: number } {
  return {
    sampleRate: Number(mimeType.match(/rate=(\d+)/)?.[1] ?? 24000),
    channels: Number(mimeType.match(/channels=(\d+)/)?.[1] ?? 1),
  };
}

/**
 * The request body for the Vertex speech path. Pure and exported for its spec, because the
 * shape is the whole difficulty here: every wrong shape comes back as the same bare
 * `INVALID_ARGUMENT` that names no argument.
 *
 * Two things it must not do, both probed on 2026-08-22 against
 * `gemini-3.1-flash-tts-preview`:
 *
 * - **No `systemInstruction`.** The TTS models reject it outright — 400, with or without a
 *   `role`, on a request that is otherwise byte-identical to a working one. N16 shipped the
 *   style direction there; it never worked. (`llm.ts` does use `systemInstruction`, and is
 *   right to: the text models accept it. It is these models that do not.)
 * - **The direction goes in its own part, not glued onto the front of the text.** Both forms
 *   steer (a "speak extremely slowly" direction takes 2.4s of speech to 8.4s, "quickly" to
 *   1.3s) and neither is read aloud, but concatenating the sleep register's own wording onto
 *   the script tripped `PROHIBITED_CONTENT` twice, where the same words as a separate part
 *   passed. Why the classifier scores the two differently is not known; the split form is
 *   the one that survives it.
 *
 * `role: 'user'` is also required — omitting it is a 400 that, unusually, says so.
 */
export function vertexTtsBody(text: string, voice: ResolvedVoice): Record<string, unknown> {
  return {
    contents: [
      {
        role: 'user',
        parts: [...(voice.promptText ? [{ text: voice.promptText }] : []), { text }],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.voice } } },
    },
  };
}

/**
 * Gemini-TTS through Vertex. Same prebuilt voice names as the Cloud TTS path, so one cluster
 * auditions across both unchanged — which is the comparison N16 exists to make.
 *
 * The style direction moves from `input.prompt` (a Cloud TTS concept that does not exist
 * here) into a leading part of the user turn — see `vertexTtsBody`. That is not a
 * like-for-like substitution and it is the thing to listen for: N15(2) warns that each
 * register may need its own second rendition for this path.
 */
async function synthesizeVertex(text: string, voice: ResolvedVoice): Promise<string> {
  const auth2 = new GoogleAuth({ scopes: [SCOPE] });
  const project = await auth2.getProjectId();
  const token = (await (await auth2.getClient()).getAccessToken()).token;
  if (!token) throw new HttpsError('internal', 'Could not obtain a Google access token.');

  const url =
    `https://${VERTEX_HOST}/v1/projects/${project}/locations/${VERTEX_LOCATION}` +
    `/publishers/google/models/${encodeURIComponent(VERTEX_TTS_MODEL)}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(vertexTtsBody(text, voice)),
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const detail = JSON.stringify((payload as { error?: unknown }).error ?? payload).slice(0, 400);
    throw new HttpsError('internal', `Vertex TTS returned ${response.status}: ${detail}`);
  }

  const parts =
    (payload as { candidates?: Array<{ content?: { parts?: Array<Record<string, any>> } }> })
      .candidates?.[0]?.content?.parts ?? [];
  const inline = parts.find((part) => part?.inlineData?.mimeType?.startsWith('audio/'))?.inlineData;
  if (!inline?.data) {
    // Worth its own message, and worth naming the likely cause. Two different things land
    // here. A candidate carrying *text* is a missing `responseModalities`. A candidate with
    // no parts at all and `finishReason: OTHER` — audio tokens billed, nothing returned — is
    // the model dropping the render, which on 2026-08-22 it did to *soft* direction of any
    // wording, sorted by voice rather than by words: Aoede rendered 6 of 29, Leda 10 of 12,
    // Charon 9 of 9, Orus 7 of 7 (n=52, PLAN N16). There is no safe vocabulary to reach for —
    // "quietly and calmly" failed 3 of 3 on Aoede while explicit whisper direction passed
    // 13 of 13 on Charon and Orus. Not deterministic, and not a quota problem, which is where
    // "no audio" alone sends the reader. Retry or change voice; `close` is the one it bites.
    const reason = (payload as { candidates?: Array<{ finishReason?: string }> })
      .candidates?.[0]?.finishReason;
    throw new HttpsError(
      'internal',
      `Vertex TTS answered without any audio part (finishReason: ${reason ?? 'none'}). ` +
        'With OTHER and a soft style prompt this is the model dropping the render — retry, ' +
        'or use a voice that tolerates it (Charon and Orus do; Aoede mostly does not).',
    );
  }

  const pcm = Buffer.from(inline.data as string, 'base64');
  const { sampleRate, channels } = parsePcmMime(inline.mimeType as string);
  return Buffer.concat([wavHeader(pcm.length, sampleRate, channels), pcm]).toString('base64');
}

export async function synthesizePreview(text: string, voice: ResolvedVoice): Promise<string> {
  if (IS_EMULATOR) {
    // The canned clip: real MP3, so anything downstream that decodes still
    // exercises its actual path, and nothing ever reaches a paid API from a test.
    return FIXTURE_MP3_BASE64;
  }

  if (voice.provider === 'vertex') return synthesizeVertex(text, voice);

  const body =
    voice.provider === 'gemini'
      ? {
          input: { text, prompt: voice.promptText ?? '' },
          voice: {
            languageCode: voice.language,
            name: voice.voice,
            model_name: DEFAULT_GEMINI_MODEL,
          },
          audioConfig: { audioEncoding: 'MP3' },
        }
      : {
          input: { text },
          voice: { languageCode: voice.language, name: voice.voice },
          audioConfig: { audioEncoding: 'MP3', speakingRate: voice.speed ?? 1.0 },
        };

  const client = await auth.getClient();
  const token = (await client.getAccessToken()).token;
  if (!token) throw new HttpsError('internal', 'Could not obtain a Google access token.');

  const response = await fetch(CLOUD_TTS, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new HttpsError(
      response.status === 429 ? 'resource-exhausted' : 'internal',
      `Cloud TTS returned ${response.status}: ${raw.slice(0, 400)}`,
    );
  }
  const audioContent = (JSON.parse(raw) as { audioContent?: string }).audioContent;
  if (!audioContent) throw new HttpsError('internal', 'Cloud TTS returned no audio.');
  return audioContent;
}
