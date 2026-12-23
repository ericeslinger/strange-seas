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
 * The audition and pre-render copy of the live default (`app-backend/src/providers.ts`), kept in
 * step by hand for the reason at the top of this file.
 *
 * Gemini 3.8 Flash TTS (`gemini-3.8-flash-tts`, GA Oct 2026) is served exclusively through the
 * Vertex AI / Gemini platform API (`aiplatform.googleapis.com`, `locations/global`), NOT through
 * Cloud TTS. Both `gemini` and `vertex` now route through `synthesizeVertex` and request native
 * `AUDIO_MP3` (128 kbps, mono, 44.1 kHz).
 *
 * No fallback here, deliberately: the live path silently drops to 2.5 rather than leave someone
 * in the dark without a cue, but an audition exists to tell Eric what a voice and a prompt
 * actually do. A refusal quietly answered in a different model would hide exactly the finding he
 * is auditioning for.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash-tts';

/**
 * Legacy `vertex` provider alias — points to the same Gemini 3.8 Flash TTS model on Vertex AI
 * global endpoint so existing audition history and custom-voice presets keep working seamlessly.
 */
export const VERTEX_TTS_MODEL = 'gemini-3.8-flash-tts';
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
 * Gemini 3.8 unary `generateContent` returns native MP3 when requested via `responseFormat`
 * (or a complete WAV file by default), so normal renders do not need this. Kept as a pure
 * fallback for raw headerless `audio/l16` / `audio/pcm` responses.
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

/** Global Vertex AI generateContent URL for Gemini 3.8 TTS models. */
export function vertexTtsUrl(project: string, model = DEFAULT_GEMINI_MODEL): string {
  return (
    `https://${VERTEX_HOST}/v1/projects/${encodeURIComponent(project)}` +
    `/locations/${VERTEX_LOCATION}/publishers/google/models/` +
    `${encodeURIComponent(model)}:generateContent`
  );
}

/**
 * The request body for Gemini 3.8 Flash TTS on Vertex AI (`generateContent`).
 * Pure and exported for its spec, because the shape is load-bearing:
 *
 * - **Verbatim transcript in `parts[0].text`; style in `parts[0].speechMetadata.style`.**
 *   Unlike 3.1 (which accepted a leading direction text part), Gemini 3.8 reads every `text`
 *   part verbatim — placing style direction in `text` causes it to be spoken aloud.
 * - **No `systemInstruction`, `temperature`, `topP`, `topK`, or `candidateCount`.**
 *   Gemini 3.8 TTS rejects all of those with `INVALID_ARGUMENT`.
 * - **`speechConfig.voiceConfig.voice`** accepts the 30 prebuilt voices, Extended Voice Library
 *   IDs, and custom Voice Design / Remix / Replication IDs (`voice_...` / `voicekey_...`).
 * - **`responseFormat: [{ audio: { mimeType: 'AUDIO_MP3' } }]`** requests native 128 kbps MP3
 *   directly from unary `generateContent`, keeping one MP3 path across console, Storage, and app.
 * - `role: 'user'` is required.
 */
export function vertexTtsBody(text: string, voice: ResolvedVoice): Record<string, unknown> {
  const style = voice.promptText?.trim();
  return {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            ...(style ? { speechMetadata: { style } } : {}),
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        languageCode: voice.language,
        voiceConfig: { voice: voice.voice },
      },
      responseFormat: [{ audio: { mimeType: 'AUDIO_MP3' } }],
    },
  };
}

/**
 * Normalizes inline audio returned by Vertex `generateContent`.
 *
 * Gemini 3.8 unary responses return framed audio directly (`audio/mpeg` / `audio/mp3` when
 * `AUDIO_MP3` is requested, or complete `audio/wav` by default). Only wrap headerless raw PCM
 * (`audio/l16` / `audio/pcm`) with a RIFF/WAVE header so complete WAV or MP3 bytes are never
 * corrupted.
 */
export function decodeVertexAudioBase64(data: string, mimeType: string): string {
  if (/^audio\/(l16|pcm)\b/i.test(mimeType)) {
    const pcm = Buffer.from(data, 'base64');
    const { sampleRate, channels } = parsePcmMime(mimeType);
    return Buffer.concat([wavHeader(pcm.length, sampleRate, channels), pcm]).toString('base64');
  }
  return data;
}

/**
 * Gemini 3.8 Flash TTS through Vertex AI (`aiplatform.googleapis.com` `locations/global`).
 * Uses ADC (`nightsky-admin@` in prod) — no API key required.
 */
async function synthesizeVertex(
  text: string,
  voice: ResolvedVoice,
  model = DEFAULT_GEMINI_MODEL,
): Promise<string> {
  const [project, client] = await Promise.all([auth.getProjectId(), auth.getClient()]);
  const token = (await client.getAccessToken()).token;
  if (!token) throw new HttpsError('internal', 'Could not obtain a Google access token.');

  const response = await fetch(vertexTtsUrl(project, model), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(vertexTtsBody(text, voice)),
  });
  const raw = await response.text();
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    payload = { raw };
  }
  if (!response.ok) {
    const detail = JSON.stringify((payload as { error?: unknown }).error ?? payload).slice(0, 400);
    throw new HttpsError(
      response.status === 429 ? 'resource-exhausted' : 'internal',
      `Vertex TTS returned ${response.status}: ${detail}`,
    );
  }

  const parts =
    (payload as { candidates?: Array<{ content?: { parts?: Array<Record<string, any>> } }> })
      .candidates?.[0]?.content?.parts ?? [];
  const inline = parts.find((part) => part?.inlineData?.mimeType?.startsWith('audio/'))?.inlineData;
  if (!inline?.data) {
    const reason = (payload as { candidates?: Array<{ finishReason?: string }> })
      .candidates?.[0]?.finishReason;
    const blockReason = (payload as { promptFeedback?: { blockReason?: string } })
      .promptFeedback?.blockReason;
    throw new HttpsError(
      'internal',
      `Vertex TTS answered without any audio part (finishReason: ${reason ?? 'none'}` +
        `${blockReason ? `, blockReason: ${blockReason}` : ''}).`,
    );
  }

  return decodeVertexAudioBase64(inline.data as string, String(inline.mimeType ?? 'audio/mpeg'));
}

export async function synthesizePreview(text: string, voice: ResolvedVoice): Promise<string> {
  if (IS_EMULATOR) {
    // The canned clip: real MP3, so anything downstream that decodes still
    // exercises its actual path, and nothing ever reaches a paid API from a test.
    return FIXTURE_MP3_BASE64;
  }

  if (voice.provider === 'gemini') {
    return synthesizeVertex(text, voice, DEFAULT_GEMINI_MODEL);
  }
  if (voice.provider === 'vertex') {
    return synthesizeVertex(text, voice, VERTEX_TTS_MODEL);
  }

  // Chirp 3 HD stays on Cloud TTS.
  const body = {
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
