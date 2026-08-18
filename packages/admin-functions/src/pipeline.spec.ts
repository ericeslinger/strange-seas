import { describe, expect, it } from 'vitest';

import { parseFactCheck, renderTemplate } from './pipeline.js';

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
