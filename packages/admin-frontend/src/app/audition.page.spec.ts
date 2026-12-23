import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { VoiceCluster } from '@nightsky/schema';

import { AuditionHistoryRow, AuditionHistoryService } from './audition-history.service';
import { AuditionPage, base64ToObjectUrl } from './audition.page';
import { BackendService } from './backend.service';
import { ClustersService } from './clusters.service';
import { CorpusService, ScriptRow } from './corpus.service';
import { FIREBASE_STORAGE } from './firebase.providers';

const clusters: VoiceCluster[] = [
  { id: 'deep-field', label: 'Deep field', description: '', provider: 'gemini',
    voiceName: 'Leda', promptText: 'Low.', updatedAt: '2026-08-17T12:00:00.000Z', updatedBy: 'u' },
  { id: 'close', label: 'Close', description: '', provider: 'gemini',
    voiceName: 'Aoede', promptText: 'Soft.', updatedAt: '2026-08-17T12:00:00.000Z', updatedBy: 'u' },
];

class ClustersStub {
  clusters = signal<VoiceCluster[]>(clusters);
  loading = signal(false);
  subscribe = vi.fn();
  watchHistory = vi.fn();
}

class HistoryStub {
  entries = signal<AuditionHistoryRow[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

class CorpusStub {
  scripts = signal<ScriptRow[]>([
    { id: 'vega__sleep__any__01', enabled: true, publishedVersionId: 'v1', text: 'x'.repeat(200) },
    { id: 'draft__sleep__any__01', enabled: true, publishedVersionId: null, text: 'unpublished' },
  ]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

describe('AuditionPage', () => {
  let backend: { previewSynthesis: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:fake'),
    });
    backend = {
      previewSynthesis: vi.fn(async () => ({
        ok: true,
        audioBase64: btoa('mp3'),
        resolved: { provider: 'gemini', voice: 'Leda', promptText: 'Low.', speed: null, characters: 200 },
        previewPath: 'previews/u/1.mp3',
        remainingDailyChars: 99_800,
      })),
    };
    TestBed.configureTestingModule({
      imports: [AuditionPage],
      providers: [
        { provide: ClustersService, useClass: ClustersStub },
        { provide: CorpusService, useClass: CorpusStub },
        { provide: AuditionHistoryService, useClass: HistoryStub },
        { provide: FIREBASE_STORAGE, useValue: {} },
        { provide: BackendService, useValue: backend },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  async function render() {
    const fixture = TestBed.createComponent(AuditionPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('only offers published, enabled scripts', async () => {
    const fixture = await render();
    // ngModel on a multiple select rewrites option .value to "0: 'id'" tracking
    // strings — the rendered text is the stable thing to assert on.
    const options = [...(fixture.nativeElement as HTMLElement).querySelectorAll('option')]
      .map((o) => o.textContent?.trim());
    expect(options).toContain('vega__sleep__any__01');
    expect(options).not.toContain('draft__sleep__any__01');
  });

  it('bulk audition renders the full scripts × clusters matrix', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['selectedScripts'].set(['vega__sleep__any__01']);
    page['selectedClusters'].set(['deep-field', 'close']);
    expect(page['combos']()).toBe(2);
    expect(page['totalChars']()).toBe(400);

    await page['run']();
    expect(backend.previewSynthesis).toHaveBeenCalledTimes(2);
    expect(backend.previewSynthesis).toHaveBeenCalledWith({
      scriptId: 'vega__sleep__any__01', clusterId: 'deep-field',
    });
    expect(page['results']()).toHaveLength(2);
    expect(page['remaining']()).toBe(99_800);
  });

  it('raw text wins over selected scripts and carries the style override', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['selectedScripts'].set(['vega__sleep__any__01']);
    page['rawText'].set('Try these words instead.');
    page['selectedClusters'].set(['close']);
    page['styleOverride'].set('Colder.');

    await page['run']();
    expect(backend.previewSynthesis).toHaveBeenCalledTimes(1);
    expect(backend.previewSynthesis).toHaveBeenCalledWith({
      rawText: 'Try these words instead.',
      clusterId: 'close',
      stylePromptOverride: 'Colder.',
    });
  });

  it('a custom voice joins the matrix without a cluster', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['rawText'].set('words');
    page['customProvider'].set('chirp');
    page['customVoice'].set('en-US-Chirp3-HD-Leda');
    page['customSpeed'].set(0.9);

    await page['run']();
    expect(backend.previewSynthesis).toHaveBeenCalledWith({
      rawText: 'words',
      voiceParams: { provider: 'chirp', voice: 'en-US-Chirp3-HD-Leda', speed: 0.9 },
    });
  });

  it('detects MP3 vs WAV bytes in base64ToObjectUrl', () => {
    const createObjectURL = vi.mocked(URL.createObjectURL);
    createObjectURL.mockClear();

    base64ToObjectUrl(btoa('ID3\x03\x00mp3'));
    expect((createObjectURL.mock.calls[0][0] as Blob).type).toBe('audio/mpeg');

    base64ToObjectUrl(btoa('RIFF\x24\x00\x00\x00WAVEfmt '));
    expect((createObjectURL.mock.calls[1][0] as Blob).type).toBe('audio/wav');
  });
});
