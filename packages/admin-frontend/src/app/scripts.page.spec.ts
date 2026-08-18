import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { CorpusService, ScriptRow, VersionRow } from './corpus.service';
import { ScriptsPage, stateOf } from './scripts.page';

class CorpusStub {
  scripts = signal<ScriptRow[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
  watchVersions = vi.fn(() => ({ versions: signal<VersionRow[]>([]), stop: vi.fn() }));
}

const vega: ScriptRow = {
  id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep', kind: 'any',
  tags: ['dreamy'], revision: 3, enabled: true, title: 'Vega',
  text: 'a white star called Vega', publishedVersionId: 'v1', draftVersionId: 'v1',
  latestVersion: 1,
};
const saturn: ScriptRow = {
  id: 'saturn__stargazing__rising__01', objectId: 'saturn', mode: 'stargazing', kind: 'rising',
  tags: ['scientific'], revision: 1, enabled: true, title: 'Saturn rising',
  text: 'rings catching the light', publishedVersionId: 'v2', draftVersionId: 'v3',
  latestVersion: 3,
};

describe('stateOf', () => {
  it('ranks disabled above everything', () => {
    expect(stateOf({ ...vega, enabled: false })).toBe('disabled');
  });
  it('flags a draft ahead of published', () => {
    expect(stateOf(saturn)).toBe('draft ahead');
  });
  it('flags never-published and unmigrated', () => {
    expect(stateOf({ ...vega, publishedVersionId: null })).toBe('never published');
    expect(stateOf({ id: 'x', enabled: true })).toBe('unmigrated');
  });
  it('calls the steady state live', () => {
    expect(stateOf(vega)).toBe('live');
  });
});

describe('ScriptsPage', () => {
  let corpus: CorpusStub;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ScriptsPage],
      providers: [provideRouter([]), { provide: CorpusService, useClass: CorpusStub }],
    });
    corpus = TestBed.inject(CorpusService) as unknown as CorpusStub;
    corpus.scripts.set([vega, saturn]);
  });

  async function render() {
    const fixture = TestBed.createComponent(ScriptsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('renders every row with its state', async () => {
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('vega__sleep__any__01');
    expect(text).toContain('draft ahead');
    expect(text).toContain('2 of 2 scripts');
  });

  it('full-text search reaches the script body', async () => {
    const fixture = await render();
    fixture.componentInstance['search'].set('rings catching');
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('saturn__stargazing__rising__01');
    expect(text).not.toContain('vega__sleep__any__01');
  });

  it('filters by mode and tag', async () => {
    const fixture = await render();
    fixture.componentInstance['modeFilter'].set('sleep');
    fixture.detectChanges();
    let text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('1 of 2 scripts');
    expect(text).toContain('vega__sleep__any__01');

    fixture.componentInstance['modeFilter'].set('');
    fixture.componentInstance['tagFilter'].set('scientific');
    fixture.detectChanges();
    text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('saturn__stargazing__rising__01');
    expect(text).not.toContain('vega__sleep__any__01');
  });

  it('surfaces a read error instead of an empty table', async () => {
    corpus.error.set('Missing or insufficient permissions.');
    const fixture = await render();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Missing or insufficient permissions.',
    );
  });
});
