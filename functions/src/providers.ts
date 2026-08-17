/**
 * The speech providers under evaluation, behind one interface.
 *
 * Three are wired up because they fail differently and it is not yet obvious which is worth paying
 * for: Chirp 3 HD is cheap and steady, Gemini-TTS is directed by a prose instruction rather than
 * markup, and ElevenLabs is markedly more expensive but reportedly better. Which survives is a
 * listening decision, so the job here is to make swapping between them a parameter rather than a
 * rewrite.
 *
 * Everything returns base64 MP3, whatever the provider's native format, so the app has exactly one
 * decoding path and the on-device cache stays small.
 */
import { HttpsError } from "firebase-functions/v2/https";
import { GoogleAuth } from "google-auth-library";
import { FIXTURE_MP3_BASE64 } from "./fixture-audio";

export type ProviderId = "chirp" | "gemini" | "elevenlabs";

/** What the app asked for, already validated. */
export interface VoiceRequest {
  provider: ProviderId;
  voice: string;
  language: string;
  speed: number;
  /** Gemini only: which named style to read in. See [GEMINI_STYLES]. */
  style?: string;
  /** Gemini only: which TTS model. */
  model?: string;
  /** ElevenLabs only. */
  stability?: number;
  similarityBoost?: number;
  styleExaggeration?: number;
}

export interface Rendered {
  audioBase64: string;
  /** Exactly what was rendered, so the app can key its cache off reality rather than intent. */
  signature: Record<string, string | number>;
}

const CLOUD_TTS = "https://texttospeech.googleapis.com/v1/text:synthesize";
const CLOUD_TTS_VOICES = "https://texttospeech.googleapis.com/v1/voices";
const ELEVEN_TTS = "https://api.elevenlabs.io/v1/text-to-speech";
const SCOPE = "https://www.googleapis.com/auth/cloud-platform";

const auth = new GoogleAuth({ scopes: [SCOPE] });

/**
 * Style prompts live here, not in the app.
 *
 * Gemini-TTS is steered by a natural-language instruction, which is a free-text field going to a
 * model — so letting the client supply it would mean unbounded prompts, unbounded cache keys, and
 * a way to make the narrator say things nobody wrote. Named presets keep the reachable output
 * finite, and let the wording be tuned server-side without shipping an app build.
 */
export const GEMINI_STYLES: Record<string, string> = {
  narration:
    "Read the following as a planetarium narrator: unhurried, warm, and certain, with the " +
    "quiet authority of someone describing something they love. Let the sentences breathe.",
  sleep:
    "Read the following to someone who is falling asleep. Slow, soft, and low, growing gentler " +
    "toward the end. Never bright or emphatic. Long, easy pauses between thoughts.",
  whisper:
    "Read the following in a soft whisper, close and intimate, as though not wanting to wake " +
    "anyone else in the room. Keep it slow and breathy throughout.",
};

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash-tts";
export const DEFAULT_GEMINI_STYLE = "sleep";

/**
 * Whether a secret is really configured.
 *
 * The secret has to exist for deployment to succeed even when the provider is unused, so it is
 * created holding this sentinel. Recognising it means an unconfigured ElevenLabs says so plainly
 * rather than sending a placeholder to their API and reporting a puzzling 401.
 */
export const UNSET_SECRET = "unset-placeholder";

function isUnset(value: string): boolean {
  return !value || value.trim().length === 0 || value === UNSET_SECRET;
}

async function googleToken(): Promise<string> {
  const client = await auth.getClient();
  const token = await client.getAccessToken();
  if (!token.token) {
    throw new HttpsError("internal", "Could not obtain a Google access token.");
  }
  return token.token;
}

async function postJson(url: string, body: unknown, headers: Record<string, string>) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
    body: JSON.stringify(body),
  });
  return response;
}

function fail(provider: string, status: number, detail: string): never {
  // Status is passed through rather than flattened: the app already says something useful about
  // quota (429) versus a rejected request (400).
  throw new HttpsError(
    status === 429 ? "resource-exhausted" : "internal",
    `${provider} returned ${status}: ${detail.slice(0, 400)}`
  );
}

/**
 * Chirp 3: HD, through Cloud TTS.
 *
 * Note on markup: Google documents SSML as supported for synchronous Chirp 3 requests, but the
 * pause tags (`[pause]`, `[pause short]`, `[pause long]`) are the part that is documented to be
 * honoured — and even those "might occasionally be disregarded". Treat anything richer as
 * unverified until it has been listened to.
 */
async function chirp(text: string, req: VoiceRequest): Promise<Rendered> {
  const body = {
    input: { text },
    voice: { languageCode: req.language, name: req.voice },
    audioConfig: { audioEncoding: "MP3", speakingRate: req.speed },
  };
  const response = await postJson(CLOUD_TTS, body, {
    Authorization: `Bearer ${await googleToken()}`,
  });
  const raw = await response.text();
  if (!response.ok) fail("Cloud TTS", response.status, raw);
  const audioContent = (JSON.parse(raw) as { audioContent?: string }).audioContent;
  if (!audioContent) throw new HttpsError("internal", "Cloud TTS returned no audio.");
  return {
    audioBase64: audioContent,
    signature: { provider: "chirp", voice: req.voice, language: req.language, speed: req.speed },
  };
}

/**
 * Gemini-TTS, also through Cloud TTS — the same endpoint and the same credentials as Chirp.
 *
 * The difference is how it is directed: instead of markup inside the text there is an `input.prompt`
 * describing how to read it. That is why the style presets exist.
 */
async function gemini(text: string, req: VoiceRequest): Promise<Rendered> {
  const styleKey = req.style ?? DEFAULT_GEMINI_STYLE;
  const prompt = GEMINI_STYLES[styleKey];
  if (!prompt) {
    throw new HttpsError(
      "invalid-argument",
      `Unknown style '${styleKey}'. Known: ${Object.keys(GEMINI_STYLES).join(", ")}.`
    );
  }
  const model = req.model ?? DEFAULT_GEMINI_MODEL;

  const body = {
    input: { text, prompt },
    voice: { languageCode: req.language, name: req.voice, model_name: model },
    // Gemini-TTS defaults to LINEAR16; asking for MP3 keeps one decoding path in the app.
    // It does not accept speakingRate — pace is something you ask the prompt for instead.
    audioConfig: { audioEncoding: "MP3" },
  };
  const response = await postJson(CLOUD_TTS, body, {
    Authorization: `Bearer ${await googleToken()}`,
  });
  const raw = await response.text();
  if (!response.ok) fail("Gemini-TTS", response.status, raw);
  const audioContent = (JSON.parse(raw) as { audioContent?: string }).audioContent;
  if (!audioContent) throw new HttpsError("internal", "Gemini-TTS returned no audio.");
  return {
    audioBase64: audioContent,
    signature: {
      provider: "gemini",
      voice: req.voice,
      language: req.language,
      model,
      style: styleKey,
    },
  };
}

/**
 * ElevenLabs.
 *
 * The only provider needing a credential of its own, which is precisely why it can only live here:
 * an API key in the app would be the same mistake the service-account key was.
 */
async function elevenlabs(text: string, req: VoiceRequest, apiKey: string): Promise<Rendered> {
  if (isUnset(apiKey)) {
    throw new HttpsError(
      "failed-precondition",
      "ElevenLabs is not configured. Set the real key with: " +
        "firebase functions:secrets:set ELEVENLABS_API_KEY"
    );
  }
  const model = req.model ?? "eleven_multilingual_v2";
  const settings = {
    stability: req.stability ?? 0.5,
    similarity_boost: req.similarityBoost ?? 0.75,
    style: req.styleExaggeration ?? 0,
    speed: req.speed,
    use_speaker_boost: true,
  };

  const response = await fetch(
    `${ELEVEN_TTS}/${encodeURIComponent(req.voice)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "xi-api-key": apiKey },
      body: JSON.stringify({ text, model_id: model, voice_settings: settings }),
    }
  );
  if (!response.ok) fail("ElevenLabs", response.status, await response.text());

  // Unlike the Google endpoints this returns the audio itself rather than JSON, so it is encoded
  // here to keep the response shape identical across providers.
  const audio = Buffer.from(await response.arrayBuffer());
  return {
    audioBase64: audio.toString("base64"),
    signature: {
      provider: "elevenlabs",
      voice: req.voice,
      model,
      speed: req.speed,
      stability: settings.stability,
      similarity: settings.similarity_boost,
      style: settings.style,
    },
  };
}

/**
 * The voices the emulator pretends each provider offers.
 *
 * Deliberately small and stable. Real catalogues change as providers add voices, which would make
 * "the second voice in the list" mean something different from one week to the next.
 */
const FIXTURE_VOICES: Record<ProviderId, unknown[]> = {
  chirp: [
    { name: "en-US-Chirp3-HD-Charon", languageCodes: ["en-US"], ssmlGender: "MALE" },
    { name: "en-US-Chirp3-HD-Leda", languageCodes: ["en-US"], ssmlGender: "FEMALE" },
  ],
  gemini: [
    { name: "Charon", languageCodes: ["en-US"], ssmlGender: "MALE" },
    { name: "Leda", languageCodes: ["en-US"], ssmlGender: "FEMALE" },
  ],
  elevenlabs: [
    { voice_id: "fixture-voice-1", name: "Fixture One" },
    { voice_id: "fixture-voice-2", name: "Fixture Two" },
  ],
};

/**
 * True when running under the Functions emulator rather than in the cloud.
 *
 * `FUNCTIONS_EMULATOR` is set by the emulator itself and cannot be set by a caller, so this cannot
 * be flipped by anything arriving over the wire.
 */
export const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === "true";

/**
 * What the emulator returns instead of speech.
 *
 * Local and CI runs must not reach Cloud TTS or ElevenLabs. Partly cost — a test suite that bills
 * per run is a test suite people stop running — but mostly determinism: a journey test should fail
 * because the app broke, not because a speech API was slow, rate-limited, or reworded a vowel.
 *
 * The signature still reflects what was actually asked for, so tests can assert that the right
 * provider and voice were selected even though nothing was synthesised.
 */
function fixture(req: VoiceRequest): Rendered {
  return {
    audioBase64: FIXTURE_MP3_BASE64,
    signature: {
      provider: req.provider,
      voice: req.voice,
      language: req.language,
      speed: req.speed,
      ...(req.style ? { style: req.style } : {}),
      ...(req.model ? { model: req.model } : {}),
      fixture: 1,
    },
  };
}

export async function synthesizeWith(
  text: string,
  req: VoiceRequest,
  elevenLabsKey: string
): Promise<Rendered> {
  if (IS_EMULATOR) return fixture(req);
  switch (req.provider) {
    case "chirp":
      return chirp(text, req);
    case "gemini":
      return gemini(text, req);
    case "elevenlabs":
      return elevenlabs(text, req, elevenLabsKey);
    default:
      throw new HttpsError("invalid-argument", `Unknown provider: ${req.provider}`);
  }
}

/** The voices each provider offers, so the settings screen can rebuild its pickers per provider. */
export async function voicesFor(
  provider: ProviderId,
  language: string,
  elevenLabsKey: string
): Promise<unknown[]> {
  // A fixed catalogue offline, so the settings screen has something to render and a test that
  // picks "the second voice" means the same thing on every run.
  if (IS_EMULATOR) return FIXTURE_VOICES[provider] ?? [];

  if (provider === "elevenlabs") {
    if (isUnset(elevenLabsKey)) return [];
    const response = await fetch("https://api.elevenlabs.io/v1/voices", {
      headers: { "xi-api-key": elevenLabsKey },
    });
    if (!response.ok) fail("ElevenLabs", response.status, await response.text());
    const body = (await response.json()) as { voices?: unknown[] };
    return body.voices ?? [];
  }

  // Chirp and Gemini voices both come from the Cloud TTS catalogue; the caller filters by family.
  const response = await fetch(`${CLOUD_TTS_VOICES}?languageCode=${encodeURIComponent(language)}`, {
    headers: { Authorization: `Bearer ${await googleToken()}` },
  });
  const raw = await response.text();
  if (!response.ok) fail("Cloud TTS", response.status, raw);
  return (JSON.parse(raw) as { voices?: unknown[] }).voices ?? [];
}
