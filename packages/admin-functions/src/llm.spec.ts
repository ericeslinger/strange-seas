import { describe, expect, it } from 'vitest';

import {
  anthropicRequestBody,
  geminiRequestBody,
  usesAdaptiveThinking,
  vertexCountTokensUrl,
  vertexGenerateContentUrl,
} from './llm.js';

// The emulator specs never reach callGemini — the fixture path answers first,
// which is the point. These pin the parts the fixture blinds us to: the URL
// (global endpoint: bare hostname, `locations/global` in the path —
// docs/gcp-gemini.md's 404 trap) and the body shape Vertex shares with AI
// Studio.

describe('vertexGenerateContentUrl', () => {
  it('uses the global endpoint: no hostname prefix, locations/global in the path', () => {
    const url = vertexGenerateContentUrl('narrated-night-sky', 'gemini-2.5-flash');
    expect(url).toBe(
      'https://aiplatform.googleapis.com/v1/projects/narrated-night-sky' +
        '/locations/global/publishers/google/models/gemini-2.5-flash:generateContent',
    );
  });

  it('countTokens differs only in the method', () => {
    const generate = vertexGenerateContentUrl('p', 'm');
    const count = vertexCountTokensUrl('p', 'm');
    expect(count).toBe(generate.replace(':generateContent', ':countTokens'));
  });

  it('escapes a hostile model id rather than letting it reshape the path', () => {
    const url = vertexGenerateContentUrl('p', 'weird/model?x=1');
    expect(url).not.toContain('weird/model');
    expect(url).toContain(encodeURIComponent('weird/model?x=1'));
  });
});

describe('geminiRequestBody', () => {
  it('puts system and user text where Vertex reads them', () => {
    const body = geminiRequestBody({
      system: 'be calm',
      prompt: 'write about M4',
      model: 'gemini-2.5-flash',
    }) as {
      systemInstruction: { parts: { text: string }[] };
      contents: { role: string; parts: { text: string }[] }[];
      generationConfig: { maxOutputTokens: number };
    };
    expect(body.systemInstruction.parts[0].text).toBe('be calm');
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'write about M4' }] }]);
    expect(body.generationConfig.maxOutputTokens).toBe(4096);
  });

  it('honours an explicit token cap', () => {
    const body = geminiRequestBody({ system: 's', prompt: 'p', model: 'm', maxTokens: 512 }) as {
      generationConfig: { maxOutputTokens: number };
    };
    expect(body.generationConfig.maxOutputTokens).toBe(512);
  });

  // N10: generation settings. The emulator fixture blinds the suite to these,
  // so the body shapes are pinned pure.
  it('sends temperature only when asked', () => {
    const plain = geminiRequestBody({ system: 's', prompt: 'p', model: 'gemini-2.5-pro' }) as {
      generationConfig: Record<string, unknown>;
    };
    expect('temperature' in plain.generationConfig).toBe(false);
    const warm = geminiRequestBody({
      system: 's', prompt: 'p', model: 'gemini-2.5-pro', temperature: 1.2,
    }) as { generationConfig: Record<string, unknown> };
    expect(warm.generationConfig['temperature']).toBe(1.2);
  });

  it('maps reasoning to a budget for gemini-2.x and a level for gemini-3', () => {
    const budget = geminiRequestBody({
      system: 's', prompt: 'p', model: 'gemini-2.5-flash', reasoning: 'high',
    }) as { generationConfig: { thinkingConfig: { thinkingBudget: number } } };
    expect(budget.generationConfig.thinkingConfig.thinkingBudget).toBe(24576);

    const off = geminiRequestBody({
      system: 's', prompt: 'p', model: 'gemini-2.5-flash', reasoning: 'none',
    }) as { generationConfig: { thinkingConfig: { thinkingBudget: number } } };
    expect(off.generationConfig.thinkingConfig.thinkingBudget).toBe(0);

    const level = geminiRequestBody({
      system: 's', prompt: 'p', model: 'gemini-3-pro', reasoning: 'medium',
    }) as { generationConfig: { thinkingConfig: { thinkingLevel: string } } };
    expect(level.generationConfig.thinkingConfig.thinkingLevel).toBe('high');
  });
});

describe('usesAdaptiveThinking', () => {
  // The generation segment right after the family name decides the dialect.
  // claude-haiku-4-5-20251001 is the trap: its id ends in "-5-…" but it is a
  // 4.5 and takes the budget shape — found live as a 400 on claude-sonnet-5
  // being sent the old shape (2026-08-22).
  it.each([
    ['claude-opus-5', true],
    ['claude-sonnet-5', true],
    ['claude-fable-5', true],
    ['claude-opus-5-20260101', true],
    ['claude-haiku-4-5-20251001', false],
    ['claude-opus-4-1-20250805', false],
  ])('%s → adaptive: %s', (model, adaptive) => {
    expect(usesAdaptiveThinking(model)).toBe(adaptive);
  });
});

describe('anthropicRequestBody', () => {
  it('sends temperature on a non-thinking call and never alongside thinking', () => {
    const warm = anthropicRequestBody({
      system: 's', prompt: 'p', model: 'claude-opus-5', temperature: 0.3,
    });
    expect(warm.temperature).toBe(0.3);
    expect(warm.thinking).toBeUndefined();

    // The API refuses temperature ≠ 1 with thinking on; the body must drop it
    // rather than let one knob invalidate the other.
    const thinking = anthropicRequestBody({
      system: 's', prompt: 'p', model: 'claude-opus-5', temperature: 0.3, reasoning: 'medium',
    });
    expect(thinking.temperature).toBeUndefined();
    // A 5-family model: adaptive thinking, effort in output_config.
    expect(thinking.thinking).toEqual({ type: 'adaptive' });
    expect(thinking.output_config).toEqual({ effort: 'medium' });
    // Thinking headroom rides on top of the output cap, not inside it.
    expect(thinking.max_tokens).toBe(4096 + 8192);
  });

  it('keeps the budget shape for pre-5 models', () => {
    const body = anthropicRequestBody({
      system: 's', prompt: 'p', model: 'claude-haiku-4-5-20251001', reasoning: 'high',
    });
    expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 16384 });
    expect(body.output_config).toBeUndefined();
    expect(body.max_tokens).toBe(4096 + 16384);
  });

  it("reasoning 'none' switches a 5-family model's thinking off explicitly", () => {
    const body = anthropicRequestBody({
      system: 's', prompt: 'p', model: 'claude-opus-5', reasoning: 'none', temperature: 0.4,
    });
    // Omitting the field would leave adaptive thinking to the model's default.
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.temperature).toBe(0.4);
    expect(body.max_tokens).toBe(4096);

    const old = anthropicRequestBody({
      system: 's', prompt: 'p', model: 'claude-haiku-4-5-20251001', reasoning: 'none',
    });
    expect(old.thinking).toBeUndefined();
  });
});
