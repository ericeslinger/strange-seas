import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { ScriptTypesService } from './script-types.service';
import { CorpusService, ScriptRow, VersionRow } from './corpus.service';
import { ScriptEditorPage } from './script-editor.page';

const head: ScriptRow = {
  id: 'vega__sleep__any__01', objectId: 'vega', mode: 'sleep', kind: 'any',
  tags: ['dreamy'], revision: 2, enabled: true, title: 'Vega',
  text: 'published words', publishedVersionId: 'v1', draftVersionId: 'v2', latestVersion: 2,
};

const versions: VersionRow[] = [
  { id: 'v2', text: 'draft words', version: 2, prevVersionId: 'v1', nextVersionId: null,
    authorKind: 'human', createdAt: '2026-08-17T12:00:00.000Z', createdBy: 'u1', notes: 'tweak' },
  { id: 'v1', text: 'published words', version: 1, prevVersionId: null, nextVersionId: 'v2',
    authorKind: 'human', createdAt: '2026-08-16T12:00:00.000Z', createdBy: 'u1' },
];

class CorpusStub {
  scripts = signal<ScriptRow[]>([head]);
  loading = signal(false);
  error = signal<string | null>(null);
  subscribe = vi.fn();
  versionsSignal = signal<VersionRow[]>(versions);
  stop = vi.fn();
  watchVersions = vi.fn(() => ({ versions: this.versionsSignal, stop: this.stop }));
}


class TypesStub {
  types = signal<{ id: string; enabled: boolean }[]>([
    { id: 'dreamy', enabled: true },
    { id: 'historical', enabled: true },
    { id: 'scientific', enabled: true },
    { id: 'informative', enabled: true },
  ]);
  enabledTypes = computed(() => this.types().filter((t) => t.enabled));
  loading = signal(false);
  subscribe = vi.fn();
}

describe('ScriptEditorPage', () => {
  let corpus: CorpusStub;
  let backend: {
    saveDraft: ReturnType<typeof vi.fn>;
    publishScript: ReturnType<typeof vi.fn>;
    rollbackScript: ReturnType<typeof vi.fn>;
    updateScriptMetadata: ReturnType<typeof vi.fn>;
    setScriptEnabled: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    backend = {
      saveDraft: vi.fn(async () => ({ ok: true, versionId: 'v3', version: 3 })),
      publishScript: vi.fn(async () => ({ ok: true, publishedVersionId: 'v2', revision: 3 })),
      rollbackScript: vi.fn(async () => ({ ok: true, publishedVersionId: 'v1', revision: 3 })),
      updateScriptMetadata: vi.fn(async () => ({ ok: true })),
      setScriptEnabled: vi.fn(async () => ({ ok: true })),
    };
    TestBed.configureTestingModule({
      imports: [ScriptEditorPage],
      providers: [
        provideRouter([]),
        { provide: CorpusService, useClass: CorpusStub },
        { provide: BackendService, useValue: backend },
        { provide: ScriptTypesService, useClass: TypesStub },
      ],
    });
    corpus = TestBed.inject(CorpusService) as unknown as CorpusStub;
  });

  async function render() {
    const fixture = TestBed.createComponent(ScriptEditorPage);
    fixture.componentRef.setInput('id', head.id);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('hydrates the body from the draft version, not the published head', async () => {
    const fixture = await render();
    const textarea = (fixture.nativeElement as HTMLElement).querySelector('textarea')!;
    expect(textarea.value).toBe('draft words');
    expect(corpus.watchVersions).toHaveBeenCalledWith(head.id);
  });

  it('shows the draft-ahead state and both version markers', async () => {
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('draft ahead of published');
    expect(text).toContain('· published');
    expect(text).toContain('· draft');
  });

  it('saves a draft with the edited body', async () => {
    const fixture = await render();
    fixture.componentInstance['body'].set('new words entirely');
    await fixture.componentInstance['onSaveDraft']();
    expect(backend.saveDraft).toHaveBeenCalledWith({ id: head.id, text: 'new words entirely' });
  });

  it('publishing warns about the bill and respects a refusal', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const fixture = await render();
    await fixture.componentInstance['onPublish']();
    expect(confirm.mock.calls[0][0]).toContain('re-synthesises');
    expect(backend.publishScript).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('publishing a dirty body saves the draft first', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = await render();
    fixture.componentInstance['body'].set('edited since draft');
    await fixture.componentInstance['onPublish']();
    expect(backend.saveDraft).toHaveBeenCalledWith({ id: head.id, text: 'edited since draft' });
    expect(backend.publishScript).toHaveBeenCalledWith({ id: head.id });
    confirm.mockRestore();
  });

  it('metadata save sends the form fields and never the body', async () => {
    const fixture = await render();
    fixture.componentInstance['title'].set('Vega, renamed');
    await fixture.componentInstance['saveMetadata']();
    const sent = backend.updateScriptMetadata.mock.calls[0][0];
    expect(sent.title).toBe('Vega, renamed');
    expect('text' in sent).toBe(false);
    expect('revision' in sent).toBe(false);
  });

  it('rollback goes through its own confirm and callable', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = await render();
    await fixture.componentInstance['onRollback']('v1');
    expect(backend.rollbackScript).toHaveBeenCalledWith({ id: head.id, versionId: 'v1' });
    confirm.mockRestore();
  });

  it('defaults the diff to published → draft', async () => {
    const fixture = await render();
    expect(fixture.componentInstance['diffFrom']()).toBe('v1');
    expect(fixture.componentInstance['diffTo']()).toBe('v2');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ins')?.textContent).toContain('draft');
    expect(el.querySelector('del')?.textContent).toContain('published');
  });

  it('defaults to side-by-side panes and toggles to the word diff (N8)', async () => {
    const fixture = await render();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.panes')).not.toBeNull();
    fixture.componentInstance['diffMode'].set('words');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.panes')).toBeNull();
    expect(el.querySelector('ins')).not.toBeNull();
    expect(el.querySelector('del')).not.toBeNull();
  });
});
