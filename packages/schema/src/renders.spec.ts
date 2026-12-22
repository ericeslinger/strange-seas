import { describe, expect, it } from 'vitest';

import {
  CacheScriptAudioRequest,
  RenderJobDoc,
  StartRenderJobRequest,
  TtsRenderDoc,
} from './renders.js';

describe('renders schema', () => {
  it('applies defaults on CacheScriptAudioRequest', () => {
    const parsed = CacheScriptAudioRequest.parse({ scriptId: 'vega__sleep__any__01' });
    expect(parsed.language).toBe('en-US');
    expect(parsed.force).toBe(false);
    expect(parsed.clusterIds).toBeUndefined();
  });

  it('rejects empty clusterIds array on CacheScriptAudioRequest', () => {
    expect(() =>
      CacheScriptAudioRequest.parse({ scriptId: 'vega__sleep__any__01', clusterIds: [] }),
    ).toThrow();
  });

  it('applies defaults on StartRenderJobRequest', () => {
    const parsed = StartRenderJobRequest.parse({});
    expect(parsed.language).toBe('en-US');
    expect(parsed.force).toBe(false);
    expect(parsed.limit).toBe(100);
  });

  it('validates TtsRenderDoc hashes and content types', () => {
    const doc = TtsRenderDoc.parse({
      id: 'vega__sleep__any__01__0123456789abcdef__fedcba9876543210',
      scriptId: 'vega__sleep__any__01',
      revision: 2,
      clusterId: 'far-country',
      language: 'en-US',
      provider: 'gemini',
      voice: 'Charon',
      model: 'gemini-3.1-flash-tts-preview',
      textHash: '0123456789abcdef',
      voiceKey: 'fedcba9876543210',
      storagePath: 'renders/vega__sleep__any__01/0123456789abcdef_fedcba9876543210.mp3',
      contentType: 'audio/mpeg',
      bytes: 8064,
      characters: 120,
      renderedAt: '2026-12-22T13:00:00.000Z',
      renderedBy: 'admin-uid',
      source: 'mcp',
    });
    expect(doc.source).toBe('mcp');
    expect(() => TtsRenderDoc.parse({ ...doc, textHash: 'not-hex' })).toThrow();
  });

  it('validates RenderJobDoc', () => {
    const job = RenderJobDoc.parse({
      status: 'queued',
      scriptIds: ['vega__sleep__any__01'],
      clusterIds: ['far-country'],
      language: 'en-US',
      force: false,
      total: 1,
      completed: 0,
      cached: 0,
      skipped: 0,
      failed: 0,
      results: [],
      createdAt: '2026-12-22T13:00:00.000Z',
      createdBy: 'admin-uid',
      source: 'admin',
    });
    expect(job.total).toBe(1);
  });
});
