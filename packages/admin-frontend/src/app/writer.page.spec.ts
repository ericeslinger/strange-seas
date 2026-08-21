import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { DEFAULT_PIPELINE } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { ScriptTypesService } from './script-types.service';
import { PipelineService } from './pipeline.service';
import { RunRow, RunsService } from './runs.service';
import { WriterPage } from './writer.page';

class CatalogStub {
  objects = signal<CatalogObjectRow[]>([
    { id: 'm4', displayName: 'Messier 4' },
    { id: 'm31', displayName: 'Andromeda Galaxy' },
  ]);
  loading = signal(false);
  error = signal<string | null>(null);
  byId = computed(() => new Map(this.objects().map((o) => [o.id, o])));
  subscribe = vi.fn();
}

class TypesStub {
  types = signal([
    { id: 'dreamy', enabled: true },
    { id: 'historical', enabled: true },
  ]);
  enabledTypes = computed(() => this.types().filter((t) => t.enabled));
  loading = signal(false);
  subscribe = vi.fn();
}

class PipelineStub {
  load = vi.fn(async () => null); // no saved spec: prefill falls to the default
  loadDefaults = vi.fn(async () => ({
    provider: 'anthropic',
    model: 'claude-opus-5',
    variant: 'a1',
    updatedAt: '2026-08-18T12:00:00.000Z',
    updatedBy: 'u1',
  }));
}

class RunsStub {
  runs = signal<RunRow[]>([]);
  loading = signal(false);
  subscribe = vi.fn();
}

const doneRun: RunRow = {
  id: 'run-1',
  objectId: 'vega', tag: 'scientific', provider: 'anthropic', model: 'claude-opus-5',
  prompt: 'p', promptVersion: 'stage-prompts@1', status: 'done',
  stages: [
    { name: 'researcher', status: 'done', output: 'notes' },
    { name: 'writer', status: 'done', output: 'draft' },
    { name: 'fact-checker', status: 'done', output: 'ok', flags: ['distance unverified'] },
    { name: 'proofreader', status: 'done', output: 'polished' },
    { name: 'tone-shift-sleep', status: 'done', output: 'sleep' },
    { name: 'tone-shift-stargazing', status: 'done', output: 'stars' },
  ],
  resultScriptIds: ['vega__sleep__any__a1', 'vega__stargazing__any__a1'],
  totalInputTokens: 1000, totalOutputTokens: 2500,
  createdAt: '2026-08-17T12:00:00.000Z', createdBy: 'u1',
};

describe('WriterPage', () => {
  let backend: {
    startScriptRun: ReturnType<typeof vi.fn>;
    startScriptBatch: ReturnType<typeof vi.fn>;
    listLlmModels: ReturnType<typeof vi.fn>;
  };
  let runs: RunsStub;

  beforeEach(() => {
    backend = {
      startScriptRun: vi.fn(async () => ({ ok: true, runId: 'run-9' })),
      startScriptBatch: vi.fn(async () => ({ ok: true, batchId: 'b-1', runIds: ['r1', 'r2'] })),
      // The enumerated list (decision 14) — first entry becomes the default.
      listLlmModels: vi.fn(async () => ({
        models: [
          { provider: 'anthropic', id: 'claude-opus-5', label: 'Claude Opus 5' },
          { provider: 'gemini', id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
        ],
        errors: [],
      })),
    };
    TestBed.configureTestingModule({
      imports: [WriterPage],
      providers: [
        provideRouter([]),
        { provide: RunsService, useClass: RunsStub },
        { provide: PipelineService, useClass: PipelineStub },
        { provide: ScriptTypesService, useClass: TypesStub },
        { provide: CatalogObjectsService, useClass: CatalogStub },
        { provide: BackendService, useValue: backend },
      ],
    });
    runs = TestBed.inject(RunsService) as unknown as RunsStub;
  });

  async function render() {
    const fixture = TestBed.createComponent(WriterPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('prefills the prompt from the default pipeline when nothing is saved', async () => {
    const fixture = await render();
    expect(fixture.componentInstance['prompt']()).toBe(DEFAULT_PIPELINE.overallPrompt);
  });

  it('the quick flow needs only the object — defaults do the rest', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['batchObjectId'].set('m4');
    await page['startBatch']();
    expect(backend.startScriptBatch).toHaveBeenCalledWith({ objectId: 'm4' });
    expect(page['batchStarted']()).toBe(true);
  });

  it('refuses an object the catalog does not know — in the UI, not the callable', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    expect(page['knownObject']('m4')).toBe(true);
    expect(page['knownObject']('planet-x')).toBe(false);
    expect(page['knownObject']('')).toBe(false);
    page['batchObjectId'].set('planet-x');
    await fixture.whenStable();
    fixture.detectChanges();
    const button = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('Generate all types'));
    expect(button?.disabled).toBe(true);
  });

  it('surfaces the batch refusal instead of pretending it started', async () => {
    backend.startScriptBatch.mockRejectedValueOnce(new Error('No model defaults set'));
    const fixture = await render();
    const page = fixture.componentInstance;
    page['batchObjectId'].set('m4');
    await page['startBatch']();
    expect(page['batchStarted']()).toBe(false);
    expect(page['batchError']()).toContain('defaults');
  });

  it('starts a run with the selected model and the edited prompt', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['objectId'].set('m31');
    page['tag'].set('historical');
    page['prompt'].set('Edited for this run.');
    await page['start']();
    expect(backend.startScriptRun).toHaveBeenCalledWith({
      objectId: 'm31', tag: 'historical', provider: 'anthropic',
      model: 'claude-opus-5', prompt: 'Edited for this run.', variant: 'a1',
    });
  });

  it('a custom model id rides its chosen provider', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['modelChoice'].set('custom');
    page['customProvider'].set('gemini');
    page['customModel'].set('gemini-experimental-9');
    expect(page['selected']()).toEqual({ provider: 'gemini', model: 'gemini-experimental-9' });
  });

  it('shows stages, fact-checker flags, and links to the drafts', async () => {
    runs.runs.set([doneRun]);
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('fact-checker');
    expect(text).toContain('distance unverified');
    expect(text).toContain('vega__sleep__any__a1');
    expect(text).toContain('review the diff');
  });
});
