import { describe, expect, it } from 'vitest';

import { geminiRequestBody, vertexCountTokensUrl, vertexGenerateContentUrl } from './llm.js';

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
});
