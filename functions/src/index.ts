/**
 * Server side for Narrated Night Sky.
 *
 * Exists so that no credential ships inside the app. The Android build used to carry a
 * service-account private key in `assets/`, recoverable with `unzip` and spendable against the
 * project's Text-to-Speech bill. Here the credentials are the function's own runtime identity and
 * a Secret Manager entry, neither of which leaves Google's infrastructure.
 *
 * The app cannot ask for arbitrary speech. It names a script that already exists in Firestore and
 * how it would like it read; the text is read here. That is what makes a signed-in caller safe
 * enough to serve without App Check for now — the endpoint is not a general TTS oracle, so the
 * worst an allowed account can do is re-render a fixed catalogue.
 */
import { onCall, HttpsError, CallableRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  GEMINI_STYLES,
  ProviderId,
  VoiceRequest,
  synthesizeWith,
  voicesFor,
} from "./providers";

initializeApp();
setGlobalOptions({ region: "us-central1", maxInstances: 10 });

const db = getFirestore();

/** Only read when the ElevenLabs provider is actually used. */
const ELEVENLABS_API_KEY = defineSecret("ELEVENLABS_API_KEY");

/** Firestore collection holding the narration corpus. One document per script variant. */
const SCRIPTS = "scripts";

/**
 * App Check is off while the audience is a fixed set of invited Google accounts.
 *
 * With sign-in required, sign-ups disabled in the console, and requests bounded to
 * (existing script × validated voice), an attacker needs one of a handful of allowed accounts and
 * still cannot synthesise text of their choosing. Turn this on before the audience stops being
 * people you know — that is when "who is calling" stops being answerable from the account alone.
 */
const ENFORCE_APP_CHECK = false;

const PROVIDERS: ProviderId[] = ["chirp", "gemini", "elevenlabs"];
const MIN_SPEED = 0.25;
const MAX_SPEED = 2.0;

/**
 * Speed is quantised, and this is a cost control rather than a nicety.
 *
 * Left as an arbitrary float it is an unbounded cache-buster: 0.9000001 and 0.9000002 are distinct
 * requests, so a retry loop could bill an unlimited number of syntheses against a fixed catalogue.
 * Two decimals is far finer than anyone can hear and makes the reachable request space finite.
 */
const SPEED_DECIMALS = 2;

const DEFAULT_LANGUAGE = "en-US";

function requireCaller(request: CallableRequest): string {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Sign in to synthesise narration.");
  }
  if (ENFORCE_APP_CHECK && !request.app) {
    throw new HttpsError("failed-precondition", "App Check token missing.");
  }
  return request.auth.uid;
}

/** The caller's language. Required, because serving the wrong language is worse than failing. */
function requireLanguage(data: unknown): string {
  const language = (data as { language?: unknown })?.language;
  if (typeof language !== "string" || language.trim().length === 0) {
    throw new HttpsError("invalid-argument", "language is required (for example 'en-US').");
  }
  return language;
}

function number(value: unknown, fallback: number, min: number, max: number, name: string): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new HttpsError("invalid-argument", `${name} must be a number.`);
  }
  if (value < min || value > max) {
    throw new HttpsError("invalid-argument", `${name} must be between ${min} and ${max}.`);
  }
  return value;
}

/**
 * Validates what the app asked for.
 *
 * Every provider's parameters are checked here rather than inside each provider, so that nothing
 * unvalidated can reach a paid API — and so the set of billable request shapes stays enumerable.
 */
function resolveVoice(raw: unknown, language: string): VoiceRequest {
  if (!raw || typeof raw !== "object") {
    throw new HttpsError("invalid-argument", "voiceParams is required.");
  }
  const params = raw as Record<string, unknown>;

  const provider = params.provider;
  if (typeof provider !== "string" || !PROVIDERS.includes(provider as ProviderId)) {
    throw new HttpsError(
      "invalid-argument",
      `voiceParams.provider must be one of: ${PROVIDERS.join(", ")}.`
    );
  }

  const voice = params.voice;
  if (typeof voice !== "string" || voice.trim().length === 0 || voice.length > 128) {
    throw new HttpsError("invalid-argument", "voiceParams.voice is required.");
  }

  const speed = Number(
    number(params.speed, 1.0, MIN_SPEED, MAX_SPEED, "voiceParams.speed").toFixed(SPEED_DECIMALS)
  );

  const style = params.style;
  if (style !== undefined && (typeof style !== "string" || !(style in GEMINI_STYLES))) {
    throw new HttpsError(
      "invalid-argument",
      `voiceParams.style must be one of: ${Object.keys(GEMINI_STYLES).join(", ")}.`
    );
  }

  const model = params.model;
  if (model !== undefined && (typeof model !== "string" || model.length > 64)) {
    throw new HttpsError("invalid-argument", "voiceParams.model must be a short string.");
  }

  return {
    provider: provider as ProviderId,
    voice,
    language,
    speed,
    style: style as string | undefined,
    model: model as string | undefined,
    stability: number(params.stability, 0.5, 0, 1, "voiceParams.stability"),
    similarityBoost: number(params.similarityBoost, 0.75, 0, 1, "voiceParams.similarityBoost"),
    styleExaggeration: number(params.styleExaggeration, 0, 0, 1, "voiceParams.styleExaggeration"),
  };
}

/**
 * Reads one script and speaks it.
 *
 * `item` is a script id — a specific variant, not an object id. The app chooses the variant itself
 * from metadata it syncs separately, because that choice depends on viewing mode and event kind,
 * and because a server-side choice would make the audio non-deterministic and so uncacheable.
 */
export const synthesize = onCall(
  { timeoutSeconds: 120, secrets: [ELEVENLABS_API_KEY] },
  async (request) => {
    requireCaller(request);
    const language = requireLanguage(request.data);

    const item = request.data?.item;
    if (typeof item !== "string" || item.trim().length === 0) {
      throw new HttpsError("invalid-argument", "item (a script id) is required.");
    }
    const voice = resolveVoice(request.data?.voiceParams, language);

    const snapshot = await db.collection(SCRIPTS).doc(item).get();
    if (!snapshot.exists) {
      throw new HttpsError("not-found", `No script called ${item}.`);
    }
    const script = snapshot.data() as
      | { text?: string; enabled?: boolean; lang?: string; revision?: number }
      | undefined;
    if (script?.enabled === false) {
      throw new HttpsError("failed-precondition", `Script ${item} is disabled.`);
    }
    const text = script?.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new HttpsError("failed-precondition", `Script ${item} has no text.`);
    }

    const rendered = await synthesizeWith(text, voice, ELEVENLABS_API_KEY.value());

    return {
      audioContent: rendered.audioBase64,
      // Echoed so the app keys its cache off what was actually rendered rather than what it asked
      // for — those differ once speed has been quantised or a default filled in.
      rendered: { item, revision: script?.revision ?? 1, ...rendered.signature },
    };
  }
);

/**
 * Script metadata — everything the app needs to *choose* a script, and no text.
 *
 * Selection stays on the device because it depends on viewing mode and event kind, which the app
 * already models. Withholding the text keeps this from being a way to read the corpus for free.
 */
export const listScripts = onCall(async (request) => {
  requireCaller(request);
  const language = requireLanguage(request.data);

  const snapshot = await db.collection(SCRIPTS).where("lang", "==", language).get();
  return {
    language,
    scripts: snapshot.docs
      .filter((doc) => doc.data().enabled !== false)
      .map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          objectId: data.objectId ?? null,
          mode: data.mode ?? null,
          kind: data.kind ?? null,
          variant: data.variant ?? null,
          // Lets the app notice a script changed and drop its cached audio for it.
          revision: data.revision ?? 1,
        };
      }),
  };
});

/**
 * The voices one provider offers, so the settings screen can rebuild its pickers when the provider
 * changes. Each provider names and parameterises voices differently, which is the whole reason the
 * picker cannot be static.
 */
export const listVoices = onCall({ secrets: [ELEVENLABS_API_KEY] }, async (request) => {
  requireCaller(request);
  const language = requireLanguage(request.data);
  const provider = request.data?.provider;
  if (typeof provider !== "string" || !PROVIDERS.includes(provider as ProviderId)) {
    throw new HttpsError(
      "invalid-argument",
      `provider must be one of: ${PROVIDERS.join(", ")}.`
    );
  }
  const voices = await voicesFor(provider as ProviderId, language, ELEVENLABS_API_KEY.value());
  return { provider, language, voices };
});

/** The style presets Gemini-TTS can be asked for, so the settings screen need not hardcode them. */
export const listStyles = onCall(async (request) => {
  requireCaller(request);
  return {
    styles: Object.entries(GEMINI_STYLES).map(([id, prompt]) => ({ id, prompt })),
    defaultLanguage: DEFAULT_LANGUAGE,
  };
});
