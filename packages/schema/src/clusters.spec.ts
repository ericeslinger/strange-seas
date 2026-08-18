import { describe, expect, it } from 'vitest';

import { UpsertVoiceClusterRequest, VoiceCluster } from './clusters.js';

const cluster = {
  id: 'far-country',
  label: 'Far country',
  description: 'Distant, unhurried, for deep-sky objects.',
  provider: 'gemini',
  voiceName: 'Leda',
  promptText: 'Read slowly, as though describing something very far away.',
  updatedAt: '2026-08-17T12:00:00.000Z',
  updatedBy: 'uid-0',
};

describe('VoiceCluster', () => {
  it('accepts a gemini cluster with a prompt', () => {
    expect(VoiceCluster.safeParse(cluster).success).toBe(true);
  });

  it('accepts a chirp cluster with a speaking rate', () => {
    const chirp = { ...cluster, provider: 'chirp', promptText: undefined, speakingRate: 0.9 };
    expect(VoiceCluster.safeParse(chirp).success).toBe(true);
  });

  it.each([
    ['unknown cluster id', { ...cluster, id: 'attenborough' }],
    ['unknown provider', { ...cluster, provider: 'elevenlabs' }],
    ['empty voice', { ...cluster, voiceName: '' }],
    ['speaking rate beyond range', { ...cluster, speakingRate: 3 }],
    ['prompt too long', { ...cluster, promptText: 'x'.repeat(2001) }],
  ])('rejects %s', (_name, doc) => {
    expect(VoiceCluster.safeParse(doc).success).toBe(false);
  });
});

describe('UpsertVoiceClusterRequest', () => {
  it('is the cluster without its server-written fields', () => {
    const { updatedAt: _a, updatedBy: _b, ...request } = cluster;
    const parsed = UpsertVoiceClusterRequest.safeParse(request);
    expect(parsed.success).toBe(true);
    // Server-written fields cannot be smuggled in through the request: zod
    // strips unknown keys, so even a payload carrying them loses them.
    const smuggled = UpsertVoiceClusterRequest.parse(cluster);
    expect('updatedAt' in smuggled).toBe(false);
  });
});
