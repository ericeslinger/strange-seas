import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { BackendService } from './backend.service';
import { ScriptTypesService } from './script-types.service';
import { RunRow, RunsService } from './runs.service';
import { WriterPage } from './writer.page';

class TypesStub {
  types = signal([
    { id: 'dreamy', enabled: true },
    { id: 'historical', enabled: true },
  ]);
  enabledTypes = computed(() => this.types().filter((t) => t.enabled));
  loading = signal(false);
  subscribe = vi.fn();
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
    listLlmModels: ReturnType<typeof vi.fn>;
  };
  let http: HttpTestingController;
  let runs: RunsStub;

  beforeEach(() => {
    backend = {
      startScriptRun: vi.fn(async () => ({ ok: true, runId: 'run-9' })),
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
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RunsService, useClass: RunsStub },
        { provide: ScriptTypesService, useClass: TypesStub },
        { provide: BackendService, useValue: backend },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    runs = TestBed.inject(RunsService) as unknown as RunsStub;
  });

  async function render() {
    const fixture = TestBed.createComponent(WriterPage);
    await fixture.whenStable();
    http.expectOne('prompts/scriptwriter.md').flush('The house style prompt.');
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('prefills the prompt from the repo asset', async () => {
    const fixture = await render();
    expect(fixture.componentInstance['prompt']()).toBe('The house style prompt.');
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
