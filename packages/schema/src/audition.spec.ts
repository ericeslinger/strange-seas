import { describe, expect, it } from 'vitest';

import { PreviewSynthesisRequest } from './audition.js';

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
