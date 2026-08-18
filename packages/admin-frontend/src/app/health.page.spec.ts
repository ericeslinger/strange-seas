import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { CATALOG } from '@nightsky/schema';

import { CorpusService, ScriptRow } from './corpus.service';
import { HealthPage, computeHealth } from './health.page';

const NOW = new Date('2026-08-17T12:00:00.000Z');

function script(overrides: Partial<ScriptRow>): ScriptRow {
  return {
    id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep', kind: 'any',
    tags: ['dreamy'], enabled: true, revision: 1, publishedVersionId: 'v1',
    draftVersionId: 'v1', latestVersion: 1, updatedAt: '2026-08-16T12:00:00.000Z',
    ...overrides,
  };
}

describe('computeHealth', () => {
  it('finds orphaned scripts — objectId not in the catalog', () => {
    const report = computeHealth([script({ objectId: 'planet-x' })], NOW);
    expect(report.orphanedScripts.map((s) => s.id)).toEqual(['vega__sleep__any__01']);
  });

  it('counts a sleep-audible object as heard, and everything else as silent', () => {
    const report = computeHealth([script({})], NOW);
    expect(report.silentObjects.map((o) => o.id)).not.toContain('vega');
    // Everything without a script is silent — including bright planets.
    expect(report.silentObjects.map((o) => o.id)).toContain('jupiter');
    expect(report.silentObjects).toHaveLength(CATALOG.length - 1);
  });

  it('a stargazing-only object is still silent: mode is a hard filter', () => {
    const report = computeHealth([script({ mode: 'stargazing' })], NOW);
    expect(report.silentObjects.map((o) => o.id)).toContain('vega');
  });

  it('a disabled or unpublished script does not make an object heard', () => {
    expect(
      computeHealth([script({ enabled: false })], NOW).silentObjects.map((o) => o.id),
    ).toContain('vega');
    expect(
      computeHealth([script({ publishedVersionId: null })], NOW).silentObjects.map((o) => o.id),
    ).toContain('vega');
  });

  it('mode:any counts for sleep', () => {
    const report = computeHealth([script({ mode: 'any' })], NOW);
    expect(report.silentObjects.map((o) => o.id)).not.toContain('vega');
  });

  it('ignores the preview doc (no objectId)', () => {
    const report = computeHealth([script({ id: 'preview', objectId: '' })], NOW);
    expect(report.orphanedScripts).toHaveLength(0);
  });

  it('flags drafts stale beyond the window, not fresh ones', () => {
    const stale = script({
      id: 'old__sleep__any__01', draftVersionId: 'v2',
      updatedAt: '2026-08-01T12:00:00.000Z',
    });
    const fresh = script({
      id: 'new__sleep__any__01', objectId: 'deneb', draftVersionId: 'v2',
      updatedAt: '2026-08-16T12:00:00.000Z',
    });
    const report = computeHealth([stale, fresh], NOW);
    expect(report.staleDrafts.map((s) => s.id)).toEqual(['old__sleep__any__01']);
  });

  it('lists never-published scripts', () => {
    const report = computeHealth([script({ publishedVersionId: null })], NOW);
    expect(report.neverPublished.map((s) => s.id)).toEqual(['vega__sleep__any__01']);
  });
});

describe('HealthPage', () => {
  class CorpusStub {
    scripts = signal<ScriptRow[]>([script({})]);
    loading = signal(false);
    error = signal<string | null>(null);
    subscribe = vi.fn();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HealthPage],
      providers: [provideRouter([]), { provide: CorpusService, useClass: CorpusStub }],
    });
  });

  it('renders the checks and the coverage table', async () => {
    const fixture = TestBed.createComponent(HealthPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Silent objects');
    expect(text).toContain('jupiter');
    expect(text).toContain('Every script points at a real object.');
    expect(text).toContain(`1 of ${CATALOG.length} catalog objects`);
  });
});
