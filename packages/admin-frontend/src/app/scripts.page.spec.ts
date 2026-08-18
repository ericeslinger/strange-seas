import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { CorpusService, ScriptRow } from './corpus.service';
import { ScriptsPage } from './scripts.page';

class CorpusStub {
  scripts = signal<ScriptRow[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

describe('ScriptsPage', () => {
  let corpus: CorpusStub;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ScriptsPage],
      providers: [{ provide: CorpusService, useClass: CorpusStub }],
    });
    corpus = TestBed.inject(CorpusService) as unknown as CorpusStub;
  });

  it('starts the live subscription', async () => {
    const fixture = TestBed.createComponent(ScriptsPage);
    await fixture.whenStable();
    expect(corpus.subscribe).toHaveBeenCalled();
  });

  it('renders rows with their state', async () => {
    corpus.scripts.set([
      { id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep', kind: 'any',
        tags: ['dreamy'], revision: 3, enabled: true },
      { id: 'moon__sleep__any__01', objectId: 'moon', mode: 'sleep', kind: 'any',
        tags: ['dreamy'], revision: 1, enabled: false },
    ]);
    const fixture = TestBed.createComponent(ScriptsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('vega__sleep__any__01');
    expect(text).toContain('2 scripts');
    expect(text).toContain('disabled');
  });

  it('explains an empty corpus', async () => {
    const fixture = TestBed.createComponent(ScriptsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('The corpus is empty');
  });

  it('surfaces a read error instead of an empty table', async () => {
    corpus.error.set('Missing or insufficient permissions.');
    const fixture = TestBed.createComponent(ScriptsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Missing or insufficient permissions.',
    );
  });
});
