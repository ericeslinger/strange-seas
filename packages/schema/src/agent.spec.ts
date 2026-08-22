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
  it('accepts a run request', () => {
    expect(StartScriptRunRequest.safeParse(request).success).toBe(true);
  });

  it.each([
    ['the preview tag', { ...request, tag: 'preview' }],
    ['unknown provider', { ...request, provider: 'openai' }],
    ['empty prompt', { ...request, prompt: '' }],
  ])('rejects %s', (_name, payload) => {
    expect(StartScriptRunRequest.safeParse(payload).success).toBe(false);
  });

  // The Lab (N9a/N10): per-stage overrides ride the request keyed by stage id;
  // the values are validated here, the keys against the resolved spec in the
  // callable (the schema cannot know which pipeline will resolve).
  it('accepts experiment runs with per-stage generation settings', () => {
    const lab = {
      ...request,
      experiment: true,
      stageSettings: {
        writer: { provider: 'anthropic', model: 'claude-opus-5', temperature: 1 },
        'fact-checker': { provider: 'gemini', model: 'gemini-2.5-pro', reasoning: 'high' },
      },
    };
    expect(StartScriptRunRequest.safeParse(lab).success).toBe(true);
  });

  it('rejects stage settings with out-of-range values', () => {
    const bad = { ...request, stageSettings: { writer: { temperature: -1 } } };
    expect(StartScriptRunRequest.safeParse(bad).success).toBe(false);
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
