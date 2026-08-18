import { diffWords } from './diff';

function render(segments: ReturnType<typeof diffWords>): string {
  return segments
    .map((s) => {
      const t = s.text.trim();
      return s.type === 'added' ? `[+${t}]` : s.type === 'removed' ? `[-${t}]` : t;
    })
    .join(' ');
}

describe('diffWords', () => {
  it('sees identical text as one same-segment', () => {
    const d = diffWords('the still white point', 'the still white point');
    expect(d).toHaveLength(1);
    expect(d[0].type).toBe('same');
  });

  it('marks an insertion', () => {
    expect(render(diffWords('a white star', 'a restless white star'))).toBe(
      'a [+restless] white star',
    );
  });

  it('marks a removal', () => {
    expect(render(diffWords('a restless white star', 'a white star'))).toBe(
      'a [-restless] white star',
    );
  });

  it('marks a replacement as remove + add', () => {
    const rendered = render(diffWords('twenty-five years of travelling', 'twenty-six years of travelling'));
    expect(rendered).toContain('[-twenty-five]');
    expect(rendered).toContain('[+twenty-six]');
    expect(rendered).toContain('years of travelling');
  });

  it('reconstructs both sides from the segments', () => {
    const before = 'Let it go on turning without you.\n\nIt has been managing.';
    const after = 'Let it keep turning without you. It manages perfectly well.';
    const segments = diffWords(before, after);
    const rebuiltBefore = segments
      .filter((s) => s.type !== 'added')
      .map((s) => s.text)
      .join('');
    const rebuiltAfter = segments
      .filter((s) => s.type !== 'removed')
      .map((s) => s.text)
      .join('');
    expect(rebuiltBefore.replace(/\s+/g, ' ').trim()).toBe(before.replace(/\s+/g, ' ').trim());
    expect(rebuiltAfter.replace(/\s+/g, ' ').trim()).toBe(after.replace(/\s+/g, ' ').trim());
  });

  it('handles empty sides', () => {
    expect(diffWords('', 'new words')[0].type).toBe('added');
    expect(diffWords('old words', '')[0].type).toBe('removed');
    expect(diffWords('', '')).toHaveLength(0);
  });
});
