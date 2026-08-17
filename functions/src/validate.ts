/**
 * Request validation, kept apart from the callables that use it.
 *
 * Separate for two reasons. It is the security-relevant half of this service — everything that
 * bounds what a signed-in caller can spend money on lives here — and it is pure, so it can be
 * tested exhaustively without a network, an emulator, or a cent.
 */
import { HttpsError } from "firebase-functions/v2/https";
import { GEMINI_STYLES, ProviderId, VoiceRequest } from "./providers";

export const PROVIDERS: ProviderId[] = ["chirp", "gemini", "elevenlabs"];

/** Google's documented range. Outside it we reject rather than clamp silently. */
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 2.0;

/**
 * Speed is quantised, and this is a cost control rather than a nicety.
 *
 * Left as an arbitrary float it is an unbounded cache-buster: 0.9000001 and 0.9000002 are distinct
 * billable syntheses against a fixed catalogue, so a retry loop could spend without limit. Two
 * decimals is far finer than anyone can hear and makes the reachable request space finite.
 */
export const SPEED_DECIMALS = 2;

export const MAX_VOICE_NAME = 128;
export const MAX_MODEL_NAME = 64;

/** The caller's language. Required, because serving the wrong language is worse than failing. */
export function requireLanguage(data: unknown): string {
  const language = (data as { language?: unknown })?.language;
  if (typeof language !== "string" || language.trim().length === 0) {
    throw new HttpsError("invalid-argument", "language is required (for example 'en-US').");
  }
  return language;
}

/** A script id, which is a specific variant rather than an object id. */
export function requireItem(data: unknown): string {
  const item = (data as { item?: unknown })?.item;
  if (typeof item !== "string" || item.trim().length === 0) {
    throw new HttpsError("invalid-argument", "item (a script id) is required.");
  }
  return item;
}

export function boundedNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  name: string
): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new HttpsError("invalid-argument", `${name} must be a number.`);
  }
  if (value < min || value > max) {
    throw new HttpsError("invalid-argument", `${name} must be between ${min} and ${max}.`);
  }
  return value;
}

export function requireProvider(value: unknown): ProviderId {
  if (typeof value !== "string" || !PROVIDERS.includes(value as ProviderId)) {
    throw new HttpsError(
      "invalid-argument",
      `voiceParams.provider must be one of: ${PROVIDERS.join(", ")}.`
    );
  }
  return value as ProviderId;
}

/**
 * Validates everything the app asked for, in one place.
 *
 * Every provider's parameters are checked here rather than inside each provider, so nothing
 * unvalidated can reach a paid API and the set of billable request shapes stays enumerable.
 */
export function resolveVoice(raw: unknown, language: string): VoiceRequest {
  if (!raw || typeof raw !== "object") {
    throw new HttpsError("invalid-argument", "voiceParams is required.");
  }
  const params = raw as Record<string, unknown>;

  const provider = requireProvider(params.provider);

  const voice = params.voice;
  if (typeof voice !== "string" || voice.trim().length === 0 || voice.length > MAX_VOICE_NAME) {
    throw new HttpsError("invalid-argument", "voiceParams.voice is required.");
  }

  const speed = Number(
    boundedNumber(params.speed, 1.0, MIN_SPEED, MAX_SPEED, "voiceParams.speed").toFixed(
      SPEED_DECIMALS
    )
  );

  const style = params.style;
  if (style !== undefined && (typeof style !== "string" || !(style in GEMINI_STYLES))) {
    throw new HttpsError(
      "invalid-argument",
      `voiceParams.style must be one of: ${Object.keys(GEMINI_STYLES).join(", ")}.`
    );
  }

  const model = params.model;
  if (model !== undefined && (typeof model !== "string" || model.length > MAX_MODEL_NAME)) {
    throw new HttpsError("invalid-argument", "voiceParams.model must be a short string.");
  }

  return {
    provider,
    voice,
    language,
    speed,
    style: style as string | undefined,
    model: model as string | undefined,
    stability: boundedNumber(params.stability, 0.5, 0, 1, "voiceParams.stability"),
    similarityBoost: boundedNumber(params.similarityBoost, 0.75, 0, 1, "voiceParams.similarityBoost"),
    styleExaggeration: boundedNumber(params.styleExaggeration, 0, 0, 1, "voiceParams.styleExaggeration"),
  };
}
