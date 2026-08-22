import { describe, expect, it } from 'vitest';

import { DEFAULT_PIPELINE, PipelineSpec, UpdatePipelineRequest } from './pipeline.js';

describe('DEFAULT_PIPELINE', () => {
  it('parses under its own schema — the fallback can never be the invalid spec', () => {
    expect(PipelineSpec.safeParse(DEFAULT_PIPELINE).success).toBe(true);
  });

  it('keeps the fact-checker flagged, because the parse step hangs off that flag', () => {
    const checker = DEFAULT_PIPELINE.stages.find((s) => s.id === 'fact-checker');
    expect(checker?.factCheck).toBe(true);
  });
});

describe('PipelineSpec', () => {
  const valid = UpdatePipelineRequest.parse({ ...DEFAULT_PIPELINE, version: undefined });

  it('rejects duplicate stage ids', () => {
    const doubled = { ...valid, stages: [...valid.stages, valid.stages[0]] };
    expect(UpdatePipelineRequest.safeParse(doubled).success).toBe(false);
  });

  it('rejects a stage named after a built-in template variable', () => {
    const clash = {
      ...valid,
      stages: [{ ...valid.stages[0], id: 'prev' }, ...valid.stages.slice(1)],
    };
    expect(UpdatePipelineRequest.safeParse(clash).success).toBe(false);
  });

  it('reserves every built-in, neighbours included', () => {
    // A stage called `neighbours` would shadow the constellation's published narration (N11)
    // and the writer would silently differentiate against that stage's output instead. The
    // list and the renderer have to agree, and this is the half that can be tested cheaply.
    for (const builtIn of [
      'overallPrompt', 'object', 'catalogRow', 'type', 'typePrompt', 'sources', 'neighbours', 'prev',
    ]) {
      const clash = {
        ...valid,
        stages: [{ ...valid.stages[0], id: builtIn }, ...valid.stages.slice(1)],
      };
      expect(UpdatePipelineRequest.safeParse(clash).success, builtIn).toBe(false);
    }
  });

  it('rejects an empty chain — something has to write the script', () => {
    expect(UpdatePipelineRequest.safeParse({ ...valid, stages: [] }).success).toBe(false);
  });

  // N9a/N10: a stage may carry its own generation settings, so a run's
  // resolved spec records which model checked which stage's work.
  it('accepts per-stage generation settings and rejects nonsense values', () => {
    const tuned = {
      ...valid,
      stages: [
        {
          ...valid.stages[0],
          provider: 'gemini',
          model: 'gemini-2.5-pro',
          temperature: 0.2,
          reasoning: 'high',
        },
        ...valid.stages.slice(1),
      ],
    };
    expect(UpdatePipelineRequest.safeParse(tuned).success).toBe(true);
    expect(
      UpdatePipelineRequest.safeParse({
        ...valid,
        stages: [{ ...valid.stages[0], temperature: 3 }, ...valid.stages.slice(1)],
      }).success,
    ).toBe(false);
    expect(
      UpdatePipelineRequest.safeParse({
        ...valid,
        stages: [{ ...valid.stages[0], reasoning: 'ultra' }, ...valid.stages.slice(1)],
      }).success,
    ).toBe(false);
  });
});
