import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { VoiceCluster, VoiceClusterHistoryEntry } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { ClustersPage } from './clusters.page';
import { ClustersService } from './clusters.service';
import { CorpusService, ScriptRow } from './corpus.service';

const farCountry: VoiceCluster = {
  id: 'far-country', label: 'Far country', description: 'distant register',
  provider: 'gemini', voiceName: 'Orus', promptText: 'Read slowly.',
  updatedAt: '2026-08-17T12:00:00.000Z', updatedBy: 'u1',
};

class ClustersStub {
  clusters = signal<VoiceCluster[]>([farCountry]);
  loading = signal(false);
  subscribe = vi.fn();
  historySignal = signal<VoiceClusterHistoryEntry[]>([]);
  stop = vi.fn();
  watchHistory = vi.fn(() => ({ history: this.historySignal, stop: this.stop }));
}

class CorpusStub {
  scripts = signal<ScriptRow[]>([
    { id: 'a', enabled: true, publishedVersionId: 'v1', text: 'x'.repeat(1000) },
    { id: 'b', enabled: true, publishedVersionId: 'v1', text: 'y'.repeat(1000) },
    { id: 'c', enabled: false, publishedVersionId: 'v1', text: 'hidden' },
    { id: 'd', enabled: true, publishedVersionId: null },
  ]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
}

describe('ClustersPage', () => {
  let backend: { upsertVoiceCluster: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    backend = { upsertVoiceCluster: vi.fn(async () => ({ ok: true })) };
    TestBed.configureTestingModule({
      imports: [ClustersPage],
      providers: [
        { provide: ClustersService, useClass: ClustersStub },
        { provide: CorpusService, useClass: CorpusStub },
        { provide: BackendService, useValue: backend },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(ClustersPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('renders the cluster with its prompt and the orphan estimate', async () => {
    const fixture = await render();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('far-country');
    // ngModel values live on the controls, not in text content.
    expect(el.querySelector('textarea')?.value).toBe('Read slowly.');
    // Only enabled + published scripts count toward the orphan estimate.
    expect(text).toContain('≈ 2 cached clips per device');
  });

  it('saving warns about the orphaned cache and sends the mapping', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = await render();
    const form = fixture.componentInstance['forms']()[0];
    form.voiceName = 'Leda';
    await fixture.componentInstance['save'](form);
    expect(confirm.mock.calls[0][0]).toContain('re-synthesise');
    expect(backend.upsertVoiceCluster).toHaveBeenCalledWith({
      id: 'far-country', label: 'Far country', description: 'distant register',
      provider: 'gemini', voiceName: 'Leda', promptText: 'Read slowly.',
    });
    confirm.mockRestore();
  });

  it('a refused confirm saves nothing', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const fixture = await render();
    await fixture.componentInstance['save'](fixture.componentInstance['forms']()[0]);
    expect(backend.upsertVoiceCluster).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
});
