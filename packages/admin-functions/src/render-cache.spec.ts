import { describe, expect, it } from 'vitest';

import {
  promptHash,
  renderCacheCoordinates,
  textHash,
  voiceCacheKey,
} from './render-cache.js';

describe('admin-functions render-cache', () => {
  it('derives deterministic 16-char hashes and Storage paths matching app-backend', () => {
    const voice = {
      provider: 'gemini' as const,
      voice: 'Charon',
      promptText: 'Low and unhurried.',
      speed: null,
      language: 'en-US',
    };
    const coords = renderCacheCoordinates('vega__sleep__any__01', 'First wording.', voice);
    expect(coords.textHash).toMatch(/^[0-9a-f]{16}$/);
    expect(coords.voiceKey).toMatch(/^[0-9a-f]{16}$/);
    expect(coords.storagePath).toBe(
      `renders/vega__sleep__any__01/${coords.textHash}_${coords.voiceKey}.mp3`,
    );
    expect(coords.renderDocId).toBe(
      `vega__sleep__any__01__${coords.textHash}__${coords.voiceKey}`,
    );
    expect(coords.contentType).toBe('audio/mpeg');
    expect(coords.model).toBe('gemini-3.8-flash-tts');
    expect(promptHash('Low and unhurried.')).toMatch(/^[0-9a-f]{16}$/);
    expect(textHash('First wording.')).toBe(coords.textHash);
  });

  it('uses native MP3 coordinates for the legacy vertex alias under Gemini 3.8', () => {
    const coords = renderCacheCoordinates('vega__sleep__any__01', 'First wording.', {
      provider: 'vertex',
      voice: 'Charon',
      promptText: 'Low and unhurried.',
      speed: null,
      language: 'en-US',
    });
    expect(coords.contentType).toBe('audio/mpeg');
    expect(coords.storagePath).toMatch(/\.mp3$/);
    expect(coords.model).toBe('gemini-3.8-flash-tts');
  });

  it('quantizes chirp speaking rate so cache keys stay bounded', () => {
    const a = voiceCacheKey({
      provider: 'chirp',
      voice: 'en-US-Chirp3-HD-Leda',
      promptText: null,
      speed: 0.8500001,
      language: 'en-US',
    });
    const b = voiceCacheKey({
      provider: 'chirp',
      voice: 'en-US-Chirp3-HD-Leda',
      promptText: null,
      speed: 0.85,
      language: 'en-US',
    });
    expect(a).toBe(b);
  });
});
