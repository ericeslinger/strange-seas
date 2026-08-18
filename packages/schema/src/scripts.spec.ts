import { describe, expect, it } from 'vitest';

import { ScriptHead, ScriptVersion } from './scripts.js';

const head = {
  id: 'vega__sleep__any__01',
  objectId: 'vega',
  mode: 'sleep',
  kind: 'any',
  variant: '01',
  tags: ['dreamy'],
  lang: 'en-US',
  enabled: true,
  revision: 1,
  text: 'Somewhere above the roof there is a white star called Vega.',
  title: 'Vega — twenty-five years of travelling',
  publishedVersionId: 'v1',
  draftVersionId: 'v1',
  latestVersion: 1,
  createdAt: '2026-08-17T12:00:00.000Z',
  createdBy: 'uid-0',
  updatedAt: '2026-08-17T12:00:00.000Z',
  updatedBy: 'uid-0',
};

describe('ScriptHead', () => {
  it('accepts a known-good head document', () => {
    expect(ScriptHead.safeParse(head).success).toBe(true);
  });

  it('accepts a never-published head (null pointer)', () => {
    expect(ScriptHead.safeParse({ ...head, publishedVersionId: null }).success).toBe(true);
  });

  it.each([
    ['unknown mode', { ...head, mode: 'awake' }],
    ['unknown kind', { ...head, kind: 'setting' }],
    ['unknown tag', { ...head, tags: ['spooky'] }],
    ['zero revision', { ...head, revision: 0 }],
    ['fractional revision', { ...head, revision: 1.5 }],
    ['empty text', { ...head, text: '' }],
    ['bad language', { ...head, lang: 'english' }],
    ['script id with spaces', { ...head, id: 'vega sleep' }],
  ])('rejects %s', (_name, doc) => {
    expect(ScriptHead.safeParse(doc).success).toBe(false);
  });
});

const version = {
  text: 'Somewhere above the roof there is a white star called Vega.',
  version: 2,
  prevVersionId: 'v1',
  nextVersionId: null,
  authorKind: 'human',
  createdAt: '2026-08-17T12:00:00.000Z',
  createdBy: 'uid-0',
  notes: 'softened the opening',
};

describe('ScriptVersion', () => {
  it('accepts a human-authored version', () => {
    expect(ScriptVersion.safeParse(version).success).toBe(true);
  });

  it('accepts an agent-authored version carrying provenance', () => {
    const agent = {
      ...version,
      authorKind: 'agent',
      agentRunId: 'run-1',
      model: 'claude-x',
      promptVersion: 'scriptwriter@3',
    };
    expect(ScriptVersion.safeParse(agent).success).toBe(true);
  });

  it.each([
    ['unknown authorKind', { ...version, authorKind: 'robot' }],
    ['empty text', { ...version, text: '' }],
    ['version zero', { ...version, version: 0 }],
    ['missing createdBy', { ...version, createdBy: undefined }],
  ])('rejects %s', (_name, doc) => {
    expect(ScriptVersion.safeParse(doc).success).toBe(false);
  });
});
