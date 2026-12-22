/**
 * Shared Firestore bootstrap, flag parsing, audit logging, and render cache key
 * derivation for the Strange Seas corpus CLIs (`tools/corpus-scripts.mjs` and
 * `tools/corpus-renders.mjs`).
 *
 * Auth resolution order:
 *   1. `--emulator` flag or `FIRESTORE_EMULATOR_HOST` → local emulator
 *   2. `FIREBASE_SERVICE_ACCOUNT_JSON` (raw JSON or base64-encoded JSON) →
 *      parsed in memory via `cert()`, never written to disk or printed
 *   3. `GOOGLE_APPLICATION_CREDENTIALS` → credential file path
 *   4. Application Default Credentials (`gcloud auth application-default login`)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { AuditEntry } from '@nightsky/schema';

export const DEFAULT_PROJECT_ID = 'narrated-night-sky';

/**
 * Mirrors `packages/admin-functions/src/tts.ts` and `app-backend/src/providers.ts`
 * so `corpus-renders.mjs` computes identical `ttsRenders/` document IDs and
 * Cloud Storage paths.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-tts-preview';
export const VERTEX_TTS_MODEL = 'gemini-3.1-flash-tts-preview';
const DEFAULT_GEMINI_STYLE = 'sleep';
const MIN_SPEED = 0.25;
const MAX_SPEED = 2.0;
const SPEED_DECIMALS = 2;

export const CLUSTER_ORDER = ['fieldnote', 'deep-field', 'far-country', 'close'];

function decodeServiceAccountEnv(rawValue) {
  const trimmed = rawValue.trim();
  const jsonText = trimmed.startsWith('{')
    ? trimmed
    : Buffer.from(trimmed, 'base64').toString('utf8');
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON is neither valid JSON nor valid base64-encoded JSON.',
    );
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.client_email || !parsed.private_key) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON must be a Google service account JSON containing client_email and private_key.',
    );
  }
  return parsed;
}

export function initFirestore(flags = {}) {
  const useEmulator = Boolean(flags.emulator || process.env.FIRESTORE_EMULATOR_HOST);
  if (useEmulator) {
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  }

  let projectId = flags.project || process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  let authMode = 'adc';
  let serviceAccountEmail = null;

  if (getApps().length === 0) {
    if (useEmulator) {
      authMode = 'emulator';
      initializeApp({ projectId });
    } else if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
      const sa = decodeServiceAccountEnv(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
      projectId = flags.project || process.env.FIREBASE_PROJECT_ID || sa.project_id || DEFAULT_PROJECT_ID;
      authMode = 'service-account-env';
      serviceAccountEmail = sa.client_email;
      initializeApp({ credential: cert(sa), projectId });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
      const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS.trim();
      if (!existsSync(credPath)) {
        throw new Error(`GOOGLE_APPLICATION_CREDENTIALS points to a missing file: ${credPath}`);
      }
      authMode = 'google-application-credentials';
      try {
        const maybeSa = JSON.parse(readFileSync(credPath, 'utf8'));
        if (typeof maybeSa?.client_email === 'string') {
          serviceAccountEmail = maybeSa.client_email;
        }
      } catch {
        // Let applicationDefault() report any malformed file.
      }
      initializeApp({ credential: applicationDefault(), projectId });
    } else {
      authMode = 'adc';
      initializeApp({ credential: applicationDefault(), projectId });
    }
  } else {
    authMode = useEmulator ? 'emulator' : 'reused';
  }

  return {
    db: getFirestore(),
    projectId,
    authMode,
    serviceAccountEmail,
    isEmulator: useEmulator,
  };
}

/**
 * Minimal deterministic CLI argument parser.
 * Supports `--flag value`, `--flag=value`, boolean flags (`--flag`, `--flag=true`,
 * `--flag=false`), and positional args. Unknown flags are rejected so a typo
 * like `--dryrun` or `--confirm=false` can never silently fall back to a live write.
 */
export function parseArgs(argv, { valueFlags = new Set(), booleanFlags = new Set() } = {}) {
  const positionals = [];
  const flags = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const eqIndex = arg.indexOf('=');
    if (eqIndex !== -1) {
      const key = arg.slice(2, eqIndex);
      const val = arg.slice(eqIndex + 1);
      if (valueFlags.has(key)) {
        flags[key] = val;
        continue;
      }
      if (booleanFlags.has(key)) {
        if (val === 'true') {
          flags[key] = true;
          continue;
        }
        if (val === 'false') {
          flags[key] = false;
          continue;
        }
        throw new Error(`Invalid boolean value for --${key}: "${val}" (expected true or false)`);
      }
      throw new Error(`Unknown flag: --${key}`);
    }

    const key = arg.slice(2);
    if (valueFlags.has(key)) {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for --${key}`);
      }
      flags[key] = argv[++i];
    } else if (booleanFlags.has(key)) {
      flags[key] = true;
    } else {
      throw new Error(`Unknown flag: --${key}`);
    }
  }

  return { positionals, flags };
}

export function resolveActor(flags) {
  const raw = (typeof flags.actor === 'string' && flags.actor.trim()) ||
    process.env.CORPUS_ACTOR?.trim() ||
    'cloud-agent';
  return raw.slice(0, 128);
}

export function readTextInput(flags) {
  const sources = [
    flags.text !== undefined,
    flags['text-file'] !== undefined,
    Boolean(flags.stdin),
  ].filter(Boolean).length;

  if (sources === 0) {
    throw new Error('Provide script text via --text, --text-file <path>, or --stdin.');
  }
  if (sources > 1) {
    throw new Error('Specify only one of --text, --text-file, or --stdin.');
  }

  let raw;
  if (flags.text !== undefined) {
    raw = String(flags.text);
  } else if (flags['text-file'] !== undefined) {
    raw = readFileSync(String(flags['text-file']), 'utf8');
  } else {
    raw = readFileSync(0, 'utf8');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Script text must not be empty.');
  }
  return trimmed;
}

export function countWords(text) {
  if (typeof text !== 'string') return 0;
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export async function writeAudit(db, entry) {
  const full = { ...entry, at: new Date().toISOString() };
  if (full.before === undefined) delete full.before;
  if (full.after === undefined) delete full.after;
  await db.collection('auditLog').add(AuditEntry.parse(full));
}

export function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

// ---------------------------------------------------------------------------
// Render cache key math — mirrors packages/admin-functions/src/render-cache.ts

export function textHash(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function promptHash(prompt) {
  return createHash('sha256').update(prompt).digest('hex').slice(0, 16);
}

export function quantizeSpeed(rate) {
  const value = typeof rate === 'number' && Number.isFinite(rate) ? rate : 1.0;
  const clamped = Math.min(MAX_SPEED, Math.max(MIN_SPEED, value));
  return Number(clamped.toFixed(SPEED_DECIMALS));
}

export function resolveClusterVoice(cluster, language) {
  return {
    provider: cluster.provider,
    voice: cluster.voiceName,
    promptText: cluster.promptText?.trim() || null,
    speed: cluster.provider === 'chirp' ? quantizeSpeed(cluster.speakingRate) : null,
    language,
  };
}

export function voiceSignature(voice) {
  if (voice.provider === 'gemini') {
    return {
      provider: 'gemini',
      voice: voice.voice,
      language: voice.language,
      model: DEFAULT_GEMINI_MODEL,
      ...(voice.promptText
        ? { promptHash: promptHash(voice.promptText) }
        : { style: DEFAULT_GEMINI_STYLE }),
    };
  }
  if (voice.provider === 'vertex') {
    return {
      provider: 'vertex',
      voice: voice.voice,
      language: voice.language,
      model: VERTEX_TTS_MODEL,
      ...(voice.promptText ? { promptHash: promptHash(voice.promptText) } : {}),
    };
  }
  return {
    provider: 'chirp',
    voice: voice.voice,
    language: voice.language,
    speed: quantizeSpeed(voice.speed),
  };
}

export function voiceCacheKey(voice) {
  const signature = voiceSignature(voice);
  const joined = Object.keys(signature)
    .sort()
    .map((key) => `${key}=${signature[key]}`)
    .join('|');
  return createHash('sha256').update(joined).digest('hex').slice(0, 16);
}

export function renderCacheCoordinates(scriptId, text, voice, isEmulator = false) {
  const tHash = textHash(text);
  const vKey = voiceCacheKey(voice);
  const isWav = voice.provider === 'vertex' && !isEmulator;
  const ext = isWav ? 'wav' : 'mp3';
  const model =
    voice.provider === 'gemini'
      ? DEFAULT_GEMINI_MODEL
      : voice.provider === 'vertex'
        ? VERTEX_TTS_MODEL
        : undefined;
  return {
    renderDocId: `${scriptId}__${tHash}__${vKey}`,
    textHash: tHash,
    voiceKey: vKey,
    storagePath: `renders/${scriptId}/${tHash}_${vKey}.${ext}`,
    contentType: isWav ? 'audio/wav' : 'audio/mpeg',
    model,
  };
}
