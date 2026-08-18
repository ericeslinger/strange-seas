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

  it('rejects an empty chain — something has to write the script', () => {
    expect(UpdatePipelineRequest.safeParse({ ...valid, stages: [] }).success).toBe(false);
  });
});
