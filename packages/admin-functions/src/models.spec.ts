import { describe, expect, it } from 'vitest';

import { geminiLabel, isTextGeminiModel } from './models.js';

// The filter is the risky part of enumeration: Vertex's catalog is one flat
// list of everything Google publishes, and a TTS or image model appearing in
// the Writer dropdown would 400 a run confusingly. Ids below are real entries
// from the live list probed 2026-08-18.

describe('isTextGeminiModel', () => {
  it.each([
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-3-pro-preview',
    'gemini-3.1-flash-lite',
  ])('keeps %s', (id) => {
    expect(isTextGeminiModel(id)).toBe(true);
  });

  it.each([
    'gemini-2.5-flash-tts',
    'gemini-2.5-flash-image',
    'gemini-3.1-flash-lite-image',
    'gemini-2.5-computer-use-preview-10-2025',
    'gemini-omni-flash-preview',
    'gemini-embedding-001',
    'imagen-4.0-generate-001',
    'veo-3.1-generate-preview',
    'chirp-3-hd',
  ])('drops %s', (id) => {
    expect(isTextGeminiModel(id)).toBe(false);
  });
});

describe('geminiLabel', () => {
  it('title-cases the words and leaves the version numbers alone', () => {
    expect(geminiLabel('gemini-2.5-flash-lite')).toBe('Gemini 2.5 Flash Lite');
    expect(geminiLabel('gemini-3-pro-preview')).toBe('Gemini 3 Pro Preview');
  });
});
