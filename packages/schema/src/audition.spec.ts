import { describe, expect, it } from 'vitest';

import { AuditionHistoryEntry, PreviewSynthesisRequest } from './audition.js';

const viaCluster = { scriptId: 'vega__sleep__any__01', clusterId: 'far-country' };
const viaParams = {
  rawText: 'A line to audition.',
  voiceParams: { provider: 'gemini', voice: 'Leda', promptText: 'Read gently.' },
};

describe('PreviewSynthesisRequest', () => {
  it('accepts script-through-cluster and rawText-through-params', () => {
    expect(PreviewSynthesisRequest.safeParse(viaCluster).success).toBe(true);
    expect(PreviewSynthesisRequest.safeParse(viaParams).success).toBe(true);
  });

  it('accepts a style override alongside a cluster', () => {
    const r = { ...viaCluster, stylePromptOverride: 'Try it colder.' };
    expect(PreviewSynthesisRequest.safeParse(r).success).toBe(true);
  });

  it.each([
    ['neither text source', { clusterId: 'close' }],
    ['both text sources', { ...viaCluster, rawText: 'also this' }],
    ['neither voice source', { rawText: 'words' }],
    ['both voice sources', { ...viaParams, clusterId: 'close' }],
    ['unknown cluster', { rawText: 'words', clusterId: 'morgan-freeman' }],
    ['empty rawText', { rawText: '', clusterId: 'close' }],
  ])('rejects %s', (_name, payload) => {
    expect(PreviewSynthesisRequest.safeParse(payload).success).toBe(false);
  });
});

describe('AuditionHistoryEntry', () => {
  const entry = {
    text: 'A line that was auditioned.',
    scriptId: null,
    clusterId: 'far-country',
    provider: 'gemini',
    voice: 'Leda',
    promptText: 'Read it as if the listener is nearly asleep.',
    speed: null,
    characters: 27,
    previewPath: 'previews/uid-0/1755800000000.mp3',
    createdAt: '2026-08-21T12:00:00.000Z',
    createdBy: 'uid-0',
  };

  it('accepts a history row with the resolved settings and the words', () => {
    expect(AuditionHistoryEntry.safeParse(entry).success).toBe(true);
  });

  it('accepts a row whose mp3 never reached Storage', () => {
    expect(AuditionHistoryEntry.safeParse({ ...entry, previewPath: null }).success).toBe(true);
  });

  it('rejects a row without the text — the whole point is replaying the take', () => {
    expect(AuditionHistoryEntry.safeParse({ ...entry, text: '' }).success).toBe(false);
  });
});
