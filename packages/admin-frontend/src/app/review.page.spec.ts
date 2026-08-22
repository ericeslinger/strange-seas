import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { ReviewPage } from './review.page';

function script(overrides: Partial<ScriptRow>): ScriptRow {
  return {
    id: 'fx-open__sleep__any__01', objectId: 'fx-open', variant: '01',
    text: 'Close your eyes and let the dark be complete.',
    publishedVersionId: null, draftVersionId: 'v1', enabled: false, revision: 1,
    ...overrides,
  };
}

const ROWS: ScriptRow[] = [
  script({}),
  script({ id: 'fx-open__sleep__any__02', variant: '02', text: 'The weight has settled into the bed.' }),
  script({
    id: 'fx-settle__sleep__any__01', objectId: 'fx-settle', variant: '01', text: 'Here it is.',
  }),
  // Published already: not a draft, and not this page's business.
  script({ id: 'vega__sleep__any__01', objectId: 'vega', text: 'Vega.', publishedVersionId: 'v1' }),
  // No text at all — a half-written row would publish as silence.
  script({ id: 'ghost__sleep__any__01', objectId: 'ghost', text: '  ' }),
];

class CorpusStub {
  scripts = signal<ScriptRow[]>(ROWS);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

const backend = {
  publishScripts: vi.fn(async () => ({ ok: true, published: [] as string[], failed: [] })),
};

describe('ReviewPage', () => {
  beforeEach(() => {
    backend.publishScripts.mockClear();
    TestBed.configureTestingModule({
      imports: [ReviewPage],
      providers: [
        provideRouter([]),
        { provide: CorpusService, useClass: CorpusStub },
        { provide: BackendService, useValue: backend },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(ReviewPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('shows only never-published drafts that actually have words', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    expect(page['drafts']().map((s) => s.id).sort()).toEqual([
      'fx-open__sleep__any__01',
      'fx-open__sleep__any__02',
      'fx-settle__sleep__any__01',
    ]);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Close your eyes and let the dark be complete.');
    expect(text).not.toContain('Vega.');
  });

  it('groups by object so a family reads as a family', async () => {
    const fixture = await render();
    const groups = fixture.componentInstance['grouped']();
    expect(groups.map((g) => g.objectId)).toEqual(['fx-open', 'fx-settle']);
    expect(groups[0].rows.map((r) => r.variant)).toEqual(['01', '02']);
  });

  it('search reads the text, not just the ids', async () => {
    // The whole job is reading the words, so searching them is how you find the one you
    // remember disliking.
    const fixture = await render();
    fixture.componentInstance['search'].set('weight has settled');
    await fixture.whenStable();
    expect(fixture.componentInstance['shown']().map((s) => s.variant)).toEqual(['02']);
  });

  it('select-all adds across searches instead of replacing', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['search'].set('fx-settle');
    await fixture.whenStable();
    page['toggleAllShown']();
    page['search'].set('weight has settled');
    await fixture.whenStable();
    page['toggleAllShown']();
    expect([...page['selected']()].sort()).toEqual([
      'fx-open__sleep__any__02',
      'fx-settle__sleep__any__01',
    ]);
  });

  it('keeps what failed ticked and lets go of what went live', async () => {
    // A partial publish is the expected shape, not an error path: the next press is for
    // exactly the ones that did not make it, so losing them from the selection would mean
    // finding them again by hand.
    const fixture = await render();
    const page = fixture.componentInstance;
    page['toggleAllShown']();
    backend.publishScripts.mockResolvedValueOnce({
      ok: true,
      published: ['fx-open__sleep__any__01', 'fx-open__sleep__any__02'],
      failed: [{ id: 'fx-settle__sleep__any__01', reason: 'no draft to publish' }],
    } as never);

    await page['publish']();

    expect(backend.publishScripts).toHaveBeenCalledWith({
      ids: ['fx-open__sleep__any__01', 'fx-open__sleep__any__02', 'fx-settle__sleep__any__01'],
    });
    expect([...page['selected']()]).toEqual(['fx-settle__sleep__any__01']);
    expect(page['note']()).toContain('2 published');
    expect(page['note']()).toContain('1 would not');
    expect(page['failures']()[0].reason).toBe('no draft to publish');
  });

  it('reports a refusal rather than throwing', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['toggleAllShown']();
    backend.publishScripts.mockRejectedValueOnce(new Error('permission-denied'));
    await page['publish']();
    expect(page['note']()).toContain('permission-denied');
    expect(page['selected']().size).toBe(3);
  });
});
