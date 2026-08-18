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
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-tts';

const auth = new GoogleAuth({ scopes: [SCOPE] });

/** Set by the emulator itself; cannot arrive over the wire. */
export const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

export interface ResolvedVoice {
  provider: 'gemini' | 'chirp';
  voice: string;
  promptText: string | null;
  speed: number | null;
  language: string;
}

export async function synthesizePreview(text: string, voice: ResolvedVoice): Promise<string> {
  if (IS_EMULATOR) {
    // The canned clip: real MP3, so anything downstream that decodes still
    // exercises its actual path, and nothing ever reaches a paid API from a test.
    return FIXTURE_MP3_BASE64;
  }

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
