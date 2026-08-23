import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { HealthPage, computeHealth, sleepAudibleObjectIds } from './health.page';
import { TtsFallbackRow, TtsFallbacksService } from './tts-fallbacks.service';

const NOW = new Date('2026-08-17T12:00:00.000Z');

// The catalog is a parameter now (N7) — an explicit fixture, not the static 55.
const FIXTURE_CATALOG: CatalogObjectRow[] = [
  { id: 'vega', displayName: 'Vega' },
  { id: 'jupiter', displayName: 'Jupiter' },
  { id: 'deneb', displayName: 'Deneb' },
];

function script(overrides: Partial<ScriptRow>): ScriptRow {
  return {
    id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep', kind: 'any',
    tags: ['dreamy'], enabled: true, revision: 1, publishedVersionId: 'v1',
    draftVersionId: 'v1', latestVersion: 1, updatedAt: '2026-08-16T12:00:00.000Z',
    ...overrides,
  };
}

describe('sleepAudibleObjectIds', () => {
  it('demands enabled, published, and a sleep-audible mode', () => {
    expect(sleepAudibleObjectIds([script({})])).toEqual(new Set(['vega']));
    expect(sleepAudibleObjectIds([script({ mode: 'any' })])).toEqual(new Set(['vega']));
    expect(sleepAudibleObjectIds([script({ mode: 'stargazing' })])).toEqual(new Set());
    expect(sleepAudibleObjectIds([script({ enabled: false })])).toEqual(new Set());
    expect(sleepAudibleObjectIds([script({ publishedVersionId: null })])).toEqual(new Set());
  });
});

describe('computeHealth', () => {
  it('finds orphaned scripts — objectId not in the catalog', () => {
    const report = computeHealth([script({ objectId: 'planet-x' })], FIXTURE_CATALOG, NOW);
    expect(report.orphanedScripts.map((s) => s.id)).toEqual(['vega__sleep__any__01']);
  });

  it('counts a sleep-audible object as heard, and everything else as silent', () => {
    const report = computeHealth([script({})], FIXTURE_CATALOG, NOW);
    expect(report.silentObjects.map((o) => o.id)).toEqual(['jupiter', 'deneb']);
  });

  it('a stargazing-only object is still silent: mode is a hard filter', () => {
    const report = computeHealth([script({ mode: 'stargazing' })], FIXTURE_CATALOG, NOW);
    expect(report.silentObjects.map((o) => o.id)).toContain('vega');
  });

  it('a disabled or unpublished script does not make an object heard', () => {
    expect(
      computeHealth([script({ enabled: false })], FIXTURE_CATALOG, NOW)
        .silentObjects.map((o) => o.id),
    ).toContain('vega');
    expect(
      computeHealth([script({ publishedVersionId: null })], FIXTURE_CATALOG, NOW)
        .silentObjects.map((o) => o.id),
    ).toContain('vega');
  });

  it('mode:any counts for sleep', () => {
    const report = computeHealth([script({ mode: 'any' })], FIXTURE_CATALOG, NOW);
    expect(report.silentObjects.map((o) => o.id)).not.toContain('vega');
  });

  it('ignores the preview doc (no objectId)', () => {
    const report = computeHealth([script({ id: 'preview', objectId: '' })], FIXTURE_CATALOG, NOW);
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
    const report = computeHealth([stale, fresh], FIXTURE_CATALOG, NOW);
    expect(report.staleDrafts.map((s) => s.id)).toEqual(['old__sleep__any__01']);
  });

  it('lists never-published scripts', () => {
    const report = computeHealth([script({ publishedVersionId: null })], FIXTURE_CATALOG, NOW);
    expect(report.neverPublished.map((s) => s.id)).toEqual(['vega__sleep__any__01']);
  });
});

/** No refusals by default; the populated case gets its own suite below. */
class FallbacksStub {
  rows = signal<TtsFallbackRow[]>([]);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

describe('HealthPage', () => {
  class CorpusStub {
    scripts = signal<ScriptRow[]>([script({})]);
    loading = signal(false);
    error = signal<string | null>(null);
    subscribe = vi.fn();
  }

  class CatalogStub {
    objects = signal<CatalogObjectRow[]>(FIXTURE_CATALOG);
    loading = signal(false);
    error = signal<string | null>(null);
    byId = signal(new Map(FIXTURE_CATALOG.map((o) => [o.id, o])));
    subscribe = vi.fn();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HealthPage],
      providers: [
        provideRouter([]),
        { provide: CorpusService, useClass: CorpusStub },
        { provide: CatalogObjectsService, useClass: CatalogStub },
        { provide: TtsFallbacksService, useClass: FallbacksStub },
      ],
    });
  });

  it('renders the checks, the queue link, and the coverage table', async () => {
    const fixture = TestBed.createComponent(HealthPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('Silent objects');
    // Silence is a queue into the Objects page now, not a chip wall.
    expect(text).toContain('Work the queue');
    expect(text).not.toContain('jupiter');
    expect(text).toContain('Every script points at a real object.');
    expect(text).toContain('1 of 3 catalog objects');
  });

  it('waits for the catalog before reporting — no orphan flash', async () => {
    TestBed.overrideProvider(CatalogObjectsService, {
      useValue: {
        objects: signal<CatalogObjectRow[]>([]),
        loading: signal(true),
        error: signal<string | null>(null),
        byId: signal(new Map()),
        subscribe: vi.fn(),
      },
    });
    const fixture = TestBed.createComponent(HealthPage);
    await fixture.whenStable();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Loading the corpus…');
    expect(text).not.toContain('Orphaned scripts');
  });
});

describe('HealthPage — refused renders', () => {
  const row: TtsFallbackRow = {
    id: 'albireo__sleep__any__01__Aoede__sleep',
    scriptId: 'albireo__sleep__any__01',
    objectId: 'albireo',
    voice: 'Aoede',
    style: 'sleep',
    refusedModel: 'gemini-3.1-flash-tts-preview',
    renderedModel: 'gemini-2.5-flash-tts',
    count: 3,
    lastAt: '2026-08-22T21:14:00.000Z',
  };

  function render(rows: TtsFallbackRow[]) {
    TestBed.configureTestingModule({
      imports: [HealthPage],
      providers: [
        provideRouter([]),
        {
          provide: CorpusService,
          useValue: { scripts: signal([]), loading: signal(false), error: signal(null), subscribe: () => {} },
        },
        {
          provide: CatalogObjectsService,
          useValue: {
            objects: signal([]), loading: signal(false), error: signal(null),
            byId: signal(new Map()), subscribe: () => {},
          },
        },
        {
          provide: TtsFallbacksService,
          useValue: { rows: signal(rows), error: signal(null), subscribe: () => {} },
        },
      ],
    });
    const fixture = TestBed.createComponent(HealthPage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('says so plainly when nothing has been refused', () => {
    expect(render([]).textContent).toContain('Nothing has been refused');
  });

  it('lists the script, the voice and how often — what a reword needs', () => {
    const text = render([row]).textContent ?? '';
    expect(text).toContain('albireo__sleep__any__01');
    expect(text).toContain('Aoede');
    expect(text).toContain('3');
    expect(text).not.toContain('Nothing has been refused');
  });
});
