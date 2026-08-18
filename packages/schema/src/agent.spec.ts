import { describe, expect, it } from 'vitest';

import { AgentRun, StartScriptRunRequest } from './agent.js';

const request = {
  objectId: 'vega',
  tag: 'scientific',
  provider: 'anthropic',
  model: 'claude-opus-5',
  prompt: 'Write a narration about the object for a sleep app.',
};

describe('StartScriptRunRequest', () => {
  it('accepts a run request and defaults the variant to a1', () => {
    const parsed = StartScriptRunRequest.parse(request);
    expect(parsed.variant).toBe('a1');
  });

  it.each([
    ['the preview tag', { ...request, tag: 'preview' }],
    ['unknown provider', { ...request, provider: 'openai' }],
    ['empty prompt', { ...request, prompt: '' }],
    ['variant with separators', { ...request, variant: 'a_1' }],
  ])('rejects %s', (_name, payload) => {
    expect(StartScriptRunRequest.safeParse(payload).success).toBe(false);
  });
});

describe('AgentRun', () => {
  it('accepts a finished run with staged provenance', () => {
    const run = {
      ...request,
      variant: 'a1',
      promptVersion: 'stage-prompts@1',
      status: 'done',
      stages: [
        { name: 'researcher', status: 'done', output: 'notes', inputTokens: 100, outputTokens: 400 },
        { name: 'fact-checker', status: 'done', output: 'ok', flags: ['distance unverified'] },
      ],
      resultScriptIds: ['vega__sleep__any__a1'],
      totalInputTokens: 100,
      totalOutputTokens: 400,
      createdAt: '2026-08-17T12:00:00.000Z',
      createdBy: 'uid-0',
      finishedAt: '2026-08-17T12:03:00.000Z',
    };
    expect(AgentRun.safeParse(run).success).toBe(true);
  });

  it('rejects a malformed stage name — the set is open (M16), the shape is not', () => {
    const run = {
      ...request,
      variant: 'a1',
      promptVersion: 'v',
      status: 'running',
      stages: [{ name: 'Not A Stage', status: 'running' }],
      resultScriptIds: [],
      totalInputTokens: 0,
      totalOutputTokens: 0,
      createdAt: '2026-08-17T12:00:00.000Z',
      createdBy: 'uid-0',
    };
    expect(AgentRun.safeParse(run).success).toBe(false);
  });
});
