/**
 * Word-level diff for script versions (PLAN §8/M6). A small LCS, in-repo rather
 * than a dependency: scripts are a few hundred words, so O(n·m) is nothing, and
 * reviewing an AI rewrite without a diff is not reviewing.
 */
export interface DiffSegment {
  type: 'same' | 'added' | 'removed';
  text: string;
}

/** Split into words and the whitespace between them, so joins reproduce the text. */
function tokens(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [];
}

export function diffWords(before: string, after: string): DiffSegment[] {
  const a = tokens(before);
  const b = tokens(after);

  // LCS table, then walk back.
  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] =
        a[i].trim() === b[j].trim()
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const segments: DiffSegment[] = [];
  const push = (type: DiffSegment['type'], text: string) => {
    const last = segments[segments.length - 1];
    if (last && last.type === type) last.text += text;
    else segments.push({ type, text });
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i].trim() === b[j].trim()) {
      push('same', b[j]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      push('removed', a[i]);
      i++;
    } else {
      push('added', b[j]);
      j++;
    }
  }
  while (i < n) push('removed', a[i++]);
  while (j < m) push('added', b[j++]);
  return segments;
}

/**
 * The same segment stream, dealt into two panes (N8): the left pane is the
 * older text (same + removed), the right the newer (same + added). Because
 * tokens keep their trailing whitespace, each pane's text joins back to its
 * source exactly — no second algorithm, just a filter.
 */
export function splitPanes(segments: DiffSegment[]): {
  left: DiffSegment[];
  right: DiffSegment[];
} {
  return {
    left: segments.filter((s) => s.type !== 'added'),
    right: segments.filter((s) => s.type !== 'removed'),
  };
}
