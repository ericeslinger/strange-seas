import { describe, expect, it } from 'vitest';

import { DEFAULT_PIPELINE, LlmModelInfo } from '@nightsky/schema';

import { LabRow, stageSettingsOf } from './lab.page';

const MODELS: LlmModelInfo[] = [
  { provider: 'anthropic', id: 'claude-opus-5', label: 'Claude Opus 5' },
  { provider: 'gemini', id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
];

const row = (byStage: LabRow['byStage']): LabRow => ({ key: 1, byStage });

describe('stageSettingsOf', () => {
  it('resolves each model choice to its provider and keeps only set knobs', () => {
    const settings = stageSettingsOf(
      row({
        researcher: { model: 'gemini-2.5-pro', temperature: '', reasoning: '' },
        writer: { model: 'claude-opus-5', temperature: '1.1', reasoning: '' },
        // The cross-check shape: the checker is not the writer's model.
        'fact-checker': { model: 'gemini-2.5-pro', temperature: '0', reasoning: 'high' },
      }),
      DEFAULT_PIPELINE.stages,
      MODELS,
    );
    expect(settings['researcher']).toEqual({ provider: 'gemini', model: 'gemini-2.5-pro' });
    expect(settings['writer']).toEqual({
      provider: 'anthropic',
      model: 'claude-opus-5',
      temperature: 1.1,
    });
    // temperature '0' is a real choice, not an unset field.
    expect(settings['fact-checker']).toEqual({
      provider: 'gemini',
      model: 'gemini-2.5-pro',
      temperature: 0,
      reasoning: 'high',
    });
  });

  it('skips stages with no model chosen rather than sending half a setting', () => {
    const settings = stageSettingsOf(
      row({
        researcher: { model: '', temperature: '0.5', reasoning: 'low' },
        writer: { model: 'claude-opus-5', temperature: '', reasoning: '' },
        'fact-checker': { model: '', temperature: '', reasoning: '' },
      }),
      DEFAULT_PIPELINE.stages,
      MODELS,
    );
    expect(Object.keys(settings)).toEqual(['writer']);
  });
});
