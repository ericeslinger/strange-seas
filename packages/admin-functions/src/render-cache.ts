/**
 * Durable TTS render cache key derivation for admin-functions.
 *
 * Mirrors `packages/app-backend/src/render-cache.ts` byte-for-byte so clips
 * pre-rendered from the admin console or MCP are served directly by
 * `app-backend`'s `synthesize` without calling Cloud TTS again.
 *
 * Deliberately duplicated rather than imported from app-backend so the two
 * Firebase codebases keep independent deploy boundaries (PLAN §3).
 */
import { createHash } from 'node:crypto';

import { VoiceCluster } from '@nightsky/schema';

import { DEFAULT_GEMINI_MODEL, IS_EMULATOR, ResolvedVoice, VERTEX_TTS_MODEL } from './tts.js';

const DEFAULT_GEMINI_STYLE = 'sleep';
const MIN_SPEED = 0.25;
const MAX_SPEED = 2.0;
const SPEED_DECIMALS = 2;

export function textHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function promptHash(prompt: string): string {
  return createHash('sha256').update(prompt).digest('hex').slice(0, 16);
}

export function quantizeSpeed(rate: number | undefined | null): number {
  const value = typeof rate === 'number' && Number.isFinite(rate) ? rate : 1.0;
  const clamped = Math.min(MAX_SPEED, Math.max(MIN_SPEED, value));
  return Number(clamped.toFixed(SPEED_DECIMALS));
}

export function resolveClusterVoice(cluster: VoiceCluster, language: string): ResolvedVoice {
  return {
    provider: cluster.provider,
    voice: cluster.voiceName,
    promptText: cluster.promptText?.trim() || null,
    speed: cluster.provider === 'chirp' ? quantizeSpeed(cluster.speakingRate) : null,
    language,
  };
}

/**
 * The canonical signature object used both for the Storage cache key and for
 * object custom metadata read back by `app-backend`'s `synthesize`.
 */
export function voiceSignature(voice: ResolvedVoice): Record<string, string | number> {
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

/**
 * The signature written to GCS object metadata — mirrors `app-backend`
 * `providers.ts`, including `fixture: 1` when rendered by the emulator so
 * emulator tests observe the exact same rendered metadata shape.
 */
export function metadataSignature(voice: ResolvedVoice): Record<string, string | number> {
  const sig = voiceSignature(voice);
  return IS_EMULATOR ? { ...sig, fixture: 1 } : sig;
}

export function voiceCacheKey(voice: ResolvedVoice): string {
  const signature = voiceSignature(voice);
  const joined = Object.keys(signature)
    .sort()
    .map((key) => `${key}=${signature[key]}`)
    .join('|');
  return createHash('sha256').update(joined).digest('hex').slice(0, 16);
}

export function renderCacheCoordinates(
  scriptId: string,
  text: string,
  voice: ResolvedVoice,
): {
  renderDocId: string;
  textHash: string;
  voiceKey: string;
  storagePath: string;
  contentType: 'audio/mpeg' | 'audio/wav';
  model: string | undefined;
} {
  const tHash = textHash(text);
  const vKey = voiceCacheKey(voice);
  const isWav = voice.provider === 'vertex' && !IS_EMULATOR;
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
