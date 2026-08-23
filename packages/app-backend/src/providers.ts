/**
 * The speech providers, behind one interface.
 *
 * The listening test settled this. **Gemini-TTS is the product voice**: it is directed by a prose
 * instruction, which turns out to be the only control that actually changes how a line is read.
 * Chirp 3 HD stays as a fallback — it is cheaper and steadier, and worth having if Gemini's bill or
 * availability ever becomes a problem — but it has no expressive control at all.
 *
 * ElevenLabs was evaluated and dropped. It sounded good but not enough better to justify the cost
 * and a second credential, and the one thing it was uniquely good at (an ASMR register) is a
 * feature that is not being built yet. The implementation is in git history if that changes.
 *
 * Both return base64 MP3 so the app has exactly one decoding path and the on-disk cache stays small.
 */
import { createHash } from "node:crypto";

import { HttpsError } from "firebase-functions/v2/https";
import { GoogleAuth } from "google-auth-library";
import { FIXTURE_MP3_BASE64 } from "./fixture-audio";

export type ProviderId = "gemini" | "chirp";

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
  /**
   * Gemini only: a full prompt in place of a named style — the cluster path
   * (clusters.ts), where the admin console owns the wording. Never settable by
   * the app directly; resolveVoice does not read it.
   */
  promptOverride?: string;
}

export interface Rendered {
  audioBase64: string;
  /** Exactly what was rendered, so the app can key its cache off reality rather than intent. */
  signature: Record<string, string | number>;
  /**
   * Set only when the asked-for model refused and an older one spoke instead. The caller logs
   * it (`ttsFallbacks`): the listener hears a cue either way, so this is the only thing that
   * tells anyone the wording was declined.
   */
  refusedModel?: string;
}

const CLOUD_TTS = "https://texttospeech.googleapis.com/v1/text:synthesize";
const CLOUD_TTS_VOICES = "https://texttospeech.googleapis.com/v1/voices";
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
  /**
   * Retuned after listening. The first version asked for "long, easy pauses" and got a reading
   * that was almost too slow to stay with — so the pauses are no longer asked for explicitly and
   * the direction is about warmth and descent rather than pace.
   */
  sleep:
    "Read the following to someone who is drifting off. Low, soft, and calm, easing gently " +
    "downward toward the end. Never bright or emphatic, but keep it moving — do not draw it out.",
  /**
   * Named for what it is asked for, not what it delivers: it does not literally whisper, it drops
   * into a slower, lower register. That reading was the favourite in the listening test, so it
   * stays as written and keeps its name.
   */
  whisper:
    "Read the following in a soft whisper, close and intimate, as though not wanting to wake " +
    "anyone else in the room. Keep it slow and breathy throughout.",
};

/**
 * Gemini-TTS 3.1. Eric's verdict from the N16 audition: when it works it is clearly better than
 * 2.5, and Cloud TTS serves it directly — same `input.prompt`, same MP3 out, same prebuilt voice
 * names — so the switch costs nothing structural (probed 2026-08-22; the Vertex `generateContent`
 * path is for the pre-render's batch tier, not for this one).
 *
 * What it does cost is refusals. 3.1 declines soft direction on some voices under Vertex's usage
 * policy — 17 of 24 renders of a real 991-char script against 24 of 24 on 2.5 — so
 * `FALLBACK_GEMINI_MODEL` exists and `gemini()` uses it. See the comment there.
 *
 * The id is named here, in a function, and nowhere else: not in the app, not in a Firestore
 * setting, and deliberately not on the Voices page. CLAUDE.md's rule is that a role resolves to a
 * model server-side the way voices do, and `-preview` in this id is the reason the rule exists.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-tts-preview";

/**
 * Where a refused render goes. 2.5 has never refused anything in testing (24/24 on the same real
 * script, including the whisper register that 3.1 declines outright on Aoede), so it is the floor
 * rather than a second guess.
 *
 * A refusal on this path is not a retryable blip: it is deterministic for a given voice, prompt
 * and text, and the person it fails is lying in the dark waiting for a cue that never comes. A
 * silent cue is a worse outcome than a slightly worse voice, so the fallback is automatic and the
 * signature records which model actually spoke.
 */
export const FALLBACK_GEMINI_MODEL = "gemini-2.5-flash-tts";

/**
 * Cloud TTS's wording when the safety classifier declines a render. Matched on the stable half of
 * the sentence, not the support code, which varies. Worth matching at all because the status is a
 * bare 400 shared with genuinely malformed requests, and those must keep failing loudly.
 */
export function isContentRefusal(status: number, detail: string): boolean {
  return status === 400 && /violates Vertex AI's usage guidelines/i.test(detail);
}
export const DEFAULT_GEMINI_STYLE = "sleep";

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
 * Chirp 3: HD, through Cloud TTS. The fallback, not the product voice.
 *
 * It has no expressive control whatsoever — `speakingRate` and nothing else. Its documented pause
 * markup does **not** work through `input.text`: a listening test found it reads "[pause]" out
 * loud, word and brackets, which inflates the duration and looks from the outside like the pause
 * being honoured. If it is ever wanted, try `input.markup` instead of `input.text`; that is a
 * different field and is the likeliest explanation.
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
  const prompt = req.promptOverride ?? GEMINI_STYLES[styleKey];
  if (!prompt) {
    throw new HttpsError(
      "invalid-argument",
      `Unknown style '${styleKey}'. Known: ${Object.keys(GEMINI_STYLES).join(", ")}.`
    );
  }
  const requested = req.model ?? DEFAULT_GEMINI_MODEL;

  const render = async (model: string) => {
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
    return { ok: response.ok, status: response.status, raw: await response.text() };
  };

  let model = requested;
  let refusedModel: string | undefined;
  let result = await render(model);
  if (!result.ok && isContentRefusal(result.status, result.raw) && model !== FALLBACK_GEMINI_MODEL) {
    // Declined by the classifier, not broken. Speak it in the older voice rather than not at all.
    refusedModel = model;
    model = FALLBACK_GEMINI_MODEL;
    result = await render(model);
  }
  if (!result.ok) fail("Gemini-TTS", result.status, result.raw);
  const audioContent = (JSON.parse(result.raw) as { audioContent?: string }).audioContent;
  if (!audioContent) throw new HttpsError("internal", "Gemini-TTS returned no audio.");
  return {
    audioBase64: audioContent,
    ...(refusedModel ? { refusedModel } : {}),
    signature: {
      provider: "gemini",
      voice: req.voice,
      language: req.language,
      // The model that actually spoke, not the one asked for: a fallback render must not be
      // cached under the 3.1 key, or the phone keeps the 2.5 clip after the refusal goes away.
      model,
      // The cluster path carries free prompt text, so the signature carries its
      // hash: different wording must be a different cache entry, and the words
      // themselves are too long for a key the phone stores per clip.
      ...(req.promptOverride
        ? { promptHash: promptHash(req.promptOverride) }
        : { style: styleKey }),
    },
  };
}

/**
 * Cache-key stand-in for a free-text prompt. 16 hex chars of SHA-256 — a
 * collision here means one wrong-styled cached clip, not a security boundary.
 */
export function promptHash(prompt: string): string {
  return createHash("sha256").update(prompt).digest("hex").slice(0, 16);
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
      // Mirrors the real providers: a cluster's free prompt shows up as its
      // hash, so tests can assert the cluster name never reaches the cache key.
      ...(req.promptOverride
        ? { promptHash: promptHash(req.promptOverride) }
        : req.style
          ? { style: req.style }
          : {}),
      ...(req.model ? { model: req.model } : {}),
      fixture: 1,
    },
  };
}

export async function synthesizeWith(text: string, req: VoiceRequest): Promise<Rendered> {
  if (IS_EMULATOR) return fixture(req);
  switch (req.provider) {
    case "gemini":
      return gemini(text, req);
    case "chirp":
      return chirp(text, req);
    default:
      throw new HttpsError("invalid-argument", `Unknown provider: ${req.provider}`);
  }
}

/** The voices each provider offers, so the settings screen can rebuild its pickers per provider. */
export async function voicesFor(provider: ProviderId, language: string): Promise<unknown[]> {
  // A fixed catalogue offline, so the settings screen has something to render and a test that
  // picks "the second voice" means the same thing on every run.
  if (IS_EMULATOR) return FIXTURE_VOICES[provider] ?? [];

  const response = await fetch(`${CLOUD_TTS_VOICES}?languageCode=${encodeURIComponent(language)}`, {
    headers: { Authorization: `Bearer ${await googleToken()}` },
  });
  const raw = await response.text();
  if (!response.ok) fail("Cloud TTS", response.status, raw);
  const all = (JSON.parse(raw) as { voices?: VoiceListing[] }).voices ?? [];

  // Both providers are served by the same endpoint, so the caller's choice has to be honoured here
  // or the picker offers voices that provider cannot speak. Gemini's are single words —
  // "Leda", "Charon" — while every other family is hyphenated: "en-US-Chirp3-HD-Leda".
  return provider === "gemini"
    ? all.filter((v) => !v.name.includes("-"))
    : all.filter((v) => v.name.includes("Chirp3-HD"));
}

interface VoiceListing {
  name: string;
  languageCodes?: string[];
  ssmlGender?: string;
}
