import { describe, expect, it } from 'vitest';

import {
  NO_SOURCES_TEXT,
  SOURCES_PER_SOURCE_CHAR_CAP,
  SOURCES_TOTAL_CHAR_CAP,
  formatResearchSources,
  parseFactCheck,
  renderTemplate,
} from './pipeline.js';

describe('renderTemplate', () => {
  it('substitutes built-ins and stage outputs by name', () => {
    const out = renderTemplate('About {{object}}: {{researcher}} ({{type}})', {
      object: 'Vega',
      researcher: 'notes here',
      type: 'scientific',
    });
    expect(out).toBe('About Vega: notes here (scientific)');
  });

  it('leaves an unknown name in place — a typo should be visible, not eaten', () => {
    expect(renderTemplate('{{presearcher}} and {{prev}}', { prev: 'x' })).toBe(
      '{{presearcher}} and x',
    );
  });

  it('substitutes the same variable every time it appears', () => {
    expect(renderTemplate('{{prev}}/{{prev}}', { prev: 'a' })).toBe('a/a');
  });
});

// parseFactCheck moved here verbatim from prompts.ts (M16); the lenient-parse
// contract is unchanged: a malformed reply keeps the whole script, flags empty.
describe('parseFactCheck', () => {
  it('splits the corrected script from the flags', () => {
    const { script, flags } = parseFactCheck(
      'CORRECTED SCRIPT:\nThe star is 25 light-years away.\nFLAGS:\n- distance rounded',
    );
    expect(script).toBe('The star is 25 light-years away.');
    expect(flags).toEqual(['distance rounded']);
  });

  it('treats "none" as no flags', () => {
    expect(parseFactCheck('CORRECTED SCRIPT:\ntext\nFLAGS:\nnone').flags).toEqual([]);
  });

  it('keeps a malformed reply whole rather than losing the script', () => {
    const { script, flags } = parseFactCheck('Just prose, no sections at all.');
    expect(script).toBe('Just prose, no sections at all.');
    expect(flags).toEqual([]);
  });
});

describe('formatResearchSources', () => {
  const doc = (sourceId: string, text: string, title?: string) => ({
    sourceId,
    url: `https://example.org/${sourceId}`,
    text,
    ...(title ? { title } : {}),
  });

  it('labels each source with its name and url, in a deterministic order', () => {
    const out = formatResearchSources([
      doc('wikipedia', 'Vega is a star.', 'Vega'),
      doc('nssdc', 'Numbers live here.'),
    ]);
    // Sorted by id — Firestore listing order is not a contract.
    expect(out.indexOf('SOURCE nssdc')).toBeLessThan(out.indexOf('SOURCE wikipedia'));
    expect(out).toContain('SOURCE wikipedia: Vega (https://example.org/wikipedia)');
    expect(out).toContain('Vega is a star.');
  });

  it('caps each source and the total, and says so', () => {
    const big = 'x'.repeat(SOURCES_PER_SOURCE_CHAR_CAP * 2);
    const out = formatResearchSources([doc('a', big), doc('b', big), doc('c', big)]);
    expect(out.length).toBeLessThan(SOURCES_TOTAL_CHAR_CAP + 1000);
    expect(out).toContain('(truncated)');
    // One enormous page cannot starve the others: the second source appears.
    expect(out).toContain('SOURCE b');
  });

  it('names the no-sources state rather than substituting an empty string', () => {
    // A blanked {{sources}} would look like a template typo in the prompt;
    // the pipeline should instead tell the model what its ground truth is.
    expect(formatResearchSources([])).toBe(NO_SOURCES_TEXT);
  });
});
