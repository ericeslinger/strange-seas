/**
 * Server side for Strange Seas.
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
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  CLUSTER_IDS,
  clusterRenderKey,
  clusterVoiceRequest,
  requestedCluster,
  resolveCluster,
} from "./clusters";
import { recordFallbackSafely } from "./fallbacks";
import { meterSafely } from "./metering";
import { GEMINI_STYLES, ProviderId, synthesizeWith, voicesFor } from "./providers";
import {
  readCachedRender,
  renderStoragePath,
  requestedSignature,
  writeCachedRender,
} from "./render-cache";
import { PROVIDERS, requireItem, requireLanguage, resolveVoice } from "./validate";

initializeApp();
setGlobalOptions({ region: "us-central1", maxInstances: 10 });

const db = getFirestore();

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

const DEFAULT_LANGUAGE = "en-US";

/**
 * Every caller must be a signed-in account.
 *
 * With new sign-ups disabled in the console this is the whole access-control story for now, so it
 * is checked before anything that costs money. [ENFORCE_APP_CHECK] explains when that stops being
 * enough.
 */
function requireCaller(request: CallableRequest): string {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Sign in to synthesise narration.");
  }
  if (ENFORCE_APP_CHECK && !request.app) {
    throw new HttpsError("failed-precondition", "App Check token missing.");
  }
  return request.auth.uid;
}

/**
 * Reads one script and speaks it.
 *
 * `item` is a script id — a specific variant, not an object id. The app chooses the variant itself
 * from metadata it syncs separately, because that choice depends on viewing mode and event kind,
 * and because a server-side choice would make the audio non-deterministic and so uncacheable.
 */
export const synthesize = onCall(
  { timeoutSeconds: 120 },
  async (request) => {
    const uid = requireCaller(request);
    const language = requireLanguage(request.data);

    const item = requireItem(request.data);
    // Two ways to name a voice: a register — `voiceParams: { cluster: "far-country" }` —
    // resolved server-side from the console-tuned mapping (the intended path once
    // the app switches), or the explicit parameters the app sends today.
    const clusterId = requestedCluster(request.data?.voiceParams);
    const voice = clusterId
      ? await resolveCluster(db, clusterId, language)
      : resolveVoice(request.data?.voiceParams, language);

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

    const revision = script?.revision ?? 1;
    const { path: cachePath } = renderStoragePath(item, text, voice);
    const cached = await readCachedRender(cachePath);
    if (cached) {
      return {
        audioContent: cached.audioBase64,
        rendered: {
          item,
          revision,
          ...(cached.signature ?? requestedSignature(voice)),
        },
        cached: true,
      };
    }

    const rendered = await synthesizeWith(text, voice);

    // After the synthesis, so a failed request is never billed to the user; the
    // admin console's Spend panel reads what this writes (frontend/PLAN.md §8/M10).
    await meterSafely(db, uid, voice.provider, item, text.length);

    if (rendered.refusedModel) {
      // 3.1 declined this wording and 2.5 spoke it instead (PLAN §3.21). The listener heard a
      // cue, so nothing else would ever surface this — Health's panel reads what this writes.
      // Never cache a fallback under the 3.1 cache key, or listeners stay stuck on 2.5 after
      // the refusal goes away.
      await recordFallbackSafely(db, {
        scriptId: item,
        objectId: (snapshot.data()?.["objectId"] as string | undefined) ?? null,
        voice: voice.voice,
        language,
        // Whichever of the two named the wording: a style preset, or the hash of the cluster's
        // prompt text. The signature already worked this out; reuse it rather than re-deriving.
        style: String(rendered.signature["style"] ?? rendered.signature["promptHash"] ?? "unknown"),
        refusedModel: rendered.refusedModel,
        renderedModel: String(rendered.signature["model"] ?? ""),
      });
    } else {
      // Best-effort durable cache write-through (Issue #7): fails open if the
      // live function's runtime SA is read-only on Storage.
      await writeCachedRender(cachePath, rendered.audioBase64, {
        scriptId: item,
        revision,
        signature: rendered.signature,
        source: "live",
      });
    }

    return {
      audioContent: rendered.audioBase64,
      // Echoed so the app keys its cache off what was actually rendered rather than what it asked
      // for — those differ once speed has been quantised or a default filled in.
      rendered: { item, revision, ...rendered.signature },
      cached: false,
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
          // The script's register — historical, scientific, informative, dreamy. Both a listener
          // filter and a variety axis, so it travels with the metadata rather than the text.
          tags: data.tags ?? [],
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
export const listVoices = onCall(async (request) => {
  requireCaller(request);
  const language = requireLanguage(request.data);
  const provider = request.data?.provider;
  if (typeof provider !== "string" || !PROVIDERS.includes(provider as ProviderId)) {
    throw new HttpsError(
      "invalid-argument",
      `provider must be one of: ${PROVIDERS.join(", ")}.`
    );
  }
  const voices = await voicesFor(provider as ProviderId, language);
  return { provider, language, voices };
});

/**
 * The registers the app may name — id, label and description only. The
 * provider/voice mapping deliberately stays server-side: it is the console's to
 * tune, and a setting that names a provider voice becomes a lie the day that
 * voice is withdrawn (PROGRESS §2).
 */
export const listClusters = onCall(async (request) => {
  requireCaller(request);
  const language = requireLanguage(request.data);
  const snapshot = await db.collection("voiceClusters").get();
  const byId = new Map(snapshot.docs.map((doc) => [doc.id, doc.data()]));
  return {
    clusters: CLUSTER_IDS.filter((id) => byId.has(id)).map((id) => {
      // The digest of the resolved mapping — the app's cache key. Null for a
      // malformed doc: the register is listed but currently unspeakable, and
      // the app falls back to a name-keyed cache entry until it is fixed.
      let renderKey: string | null = null;
      try {
        renderKey = clusterRenderKey(clusterVoiceRequest(byId.get(id) ?? {}, id, language));
      } catch {
        renderKey = null;
      }
      return {
        id,
        label: byId.get(id)?.label ?? id,
        description: byId.get(id)?.description ?? "",
        renderKey,
      };
    }),
  };
});

/** The style presets Gemini-TTS can be asked for, so the settings screen need not hardcode them. */
export const listStyles = onCall(async (request) => {
  requireCaller(request);
  return {
    styles: Object.entries(GEMINI_STYLES).map(([id, prompt]) => ({ id, prompt })),
    defaultLanguage: DEFAULT_LANGUAGE,
  };
});
