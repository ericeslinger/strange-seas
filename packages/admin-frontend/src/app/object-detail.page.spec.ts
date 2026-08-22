import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { FIREBASE_FIRESTORE } from './firebase.providers';
import { ObjectDetailPage } from './object-detail.page';

const VEGA: CatalogObjectRow = {
  id: 'vega', displayName: 'Vega', kind: 'STAR', tier: 1,
  raHours: 18.62, decDegrees: 38.78, magnitude: 0.03, constellation: 'Lyra',
  appeal: 0.9, priority: 0.95, aliases: ['Alpha Lyrae'], catalog: { hip: 91262 },
};

class CatalogStub {
  objects = signal<CatalogObjectRow[]>([VEGA]);
  loading = signal(false);
  error = signal<string | null>(null);
  byId = computed(() => new Map(this.objects().map((o) => [o.id, o])));
  subscribe = vi.fn();
}
class CorpusStub {
  scripts = signal<ScriptRow[]>([
    {
      id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep', title: 'Vega',
      tags: ['dreamy'], enabled: true, publishedVersionId: 'v1', draftVersionId: 'v1',
      latestVersion: 1,
    },
    { id: 'moon__sleep__any__01', objectId: 'moon', mode: 'sleep', title: 'The Moon' },
  ]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

describe('ObjectDetailPage', () => {
  let backend: { startScriptBatch: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    backend = {
      startScriptBatch: vi.fn(async () => ({ ok: true, batchId: 'b-1', runIds: ['r1'] })),
    };
    TestBed.configureTestingModule({
      imports: [ObjectDetailPage],
      providers: [
        provideRouter([]),
        { provide: CatalogObjectsService, useClass: CatalogStub },
        { provide: CorpusService, useClass: CorpusStub },
        { provide: BackendService, useValue: backend },
        // An empty object: collection() throws on it, and the page's research
        // effect treats that as "no sources fetched".
        { provide: FIREBASE_FIRESTORE, useValue: {} },
      ],
    });
  });

  async function render(id = 'vega') {
    const fixture = TestBed.createComponent(ObjectDetailPage);
    fixture.componentRef.setInput('id', id);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('shows the facts, aliases, and only this object’s scripts', async () => {
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Vega');
    expect(text).toContain('Lyra');
    expect(text).toContain('Alpha Lyrae');
    expect(text).toContain('hip: 91262');
    expect(text).toContain('vega__sleep__any__01');
    expect(text).not.toContain('moon__sleep__any__01');
  });

  it('generates all types for exactly this object', async () => {
    const fixture = await render();
    await fixture.componentInstance['generate']();
    expect(backend.startScriptBatch).toHaveBeenCalledWith({ objectId: 'vega' });
    expect(fixture.componentInstance['batchStarted']()).toBe(true);
  });

  it('an unknown id says so instead of rendering an empty shell', async () => {
    const fixture = await render('planet-x');
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('No catalogue object is named');
  });
});
