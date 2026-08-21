import { diffWords, splitPanes } from './diff';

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

describe('splitPanes', () => {
  const join = (segments: { text: string }[]) => segments.map((s) => s.text).join('');

  it('reconstructs each source exactly from its pane', () => {
    const before = 'The star has been there all along, patient and white.';
    const after = 'The star waits there still, patient, white, and very far away.';
    const { left, right } = splitPanes(diffWords(before, after));
    expect(join(left)).toBe(before);
    expect(join(right)).toBe(after);
  });

  it('keeps removals on the left and additions on the right', () => {
    const { left, right } = splitPanes(diffWords('a restless star', 'a quiet star'));
    expect(left.some((s) => s.type === 'removed')).toBe(true);
    expect(left.some((s) => s.type === 'added')).toBe(false);
    expect(right.some((s) => s.type === 'added')).toBe(true);
    expect(right.some((s) => s.type === 'removed')).toBe(false);
  });

  it('handles a wholly new or wholly deleted text', () => {
    const added = splitPanes(diffWords('', 'new words'));
    expect(join(added.left)).toBe('');
    expect(join(added.right)).toBe('new words');
    const removed = splitPanes(diffWords('old words', ''));
    expect(join(removed.left)).toBe('old words');
    expect(join(removed.right)).toBe('');
  });
});
