import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { DEFAULT_PIPELINE } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { PipelinePage } from './pipeline.page';
import { PipelineService } from './pipeline.service';

describe('PipelinePage', () => {
  let backend: {
    updatePipeline: ReturnType<typeof vi.fn>;
    listLlmModels: ReturnType<typeof vi.fn>;
    updateScriptgenDefaults: ReturnType<typeof vi.fn>;
  };
  let load: ReturnType<typeof vi.fn>;
  let loadDefaults: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    backend = {
      updatePipeline: vi.fn(async () => ({ ok: true, version: 2 })),
      listLlmModels: vi.fn(async () => ({
        models: [
          { provider: 'anthropic', id: 'claude-opus-5', label: 'Claude Opus 5' },
          { provider: 'gemini', id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
        ],
        errors: [],
      })),
      updateScriptgenDefaults: vi.fn(async () => ({ ok: true })),
    };
    load = vi.fn(async () => null);
    loadDefaults = vi.fn(async () => null);
    TestBed.configureTestingModule({
      imports: [PipelinePage],
      providers: [
        { provide: BackendService, useValue: backend },
        { provide: PipelineService, useValue: { load, loadDefaults } },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(PipelinePage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('shows the default spec when nothing is saved yet', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    expect(page['version']()).toBeNull();
    // Slimmed by N5: no proofreader, and no mode-shift editor anywhere.
    expect(page['stages']().map((s) => s.id)).toEqual([
      'researcher',
      'writer',
      'fact-checker',
    ]);
    expect(page['overallPrompt']()).toBe(DEFAULT_PIPELINE.overallPrompt);
  });

  it('a pre-N5 saved spec with modeShifts still fills the form', async () => {
    load.mockResolvedValueOnce({
      ...DEFAULT_PIPELINE,
      modeShifts: {
        sleep: { system: 'old', prompt: 'old' },
        stargazing: { system: 'old', prompt: 'old' },
      },
      version: 2,
    });
    const fixture = await render();
    const page = fixture.componentInstance;
    expect(page['version']()).toBe(2);
    expect(page['stages']().length).toBe(DEFAULT_PIPELINE.stages.length);
  });

  it('shows the saved spec and its version when one exists', async () => {
    load.mockResolvedValueOnce({
      ...DEFAULT_PIPELINE,
      overallPrompt: 'Saved style.',
      version: 4,
    });
    const fixture = await render();
    const page = fixture.componentInstance;
    expect(page['version']()).toBe(4);
    expect(page['overallPrompt']()).toBe('Saved style.');
  });

  it('saves the edited spec and adopts the server version', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['overallPrompt'].set('New house style.');
    await page['save']();
    expect(backend.updatePipeline).toHaveBeenCalledWith(
      expect.objectContaining({ overallPrompt: 'New house style.' }),
    );
    expect(page['version']()).toBe(2);
    expect(page['saved']()).toBe(true);
  });

  it('refuses a duplicate stage id client-side, before any callable', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['stages'].update((stages) => [...stages, { ...stages[0] }]);
    await page['save']();
    expect(backend.updatePipeline).not.toHaveBeenCalled();
    expect(page['error']()).toBeTruthy();
  });

  it('reset restores the default without saving', async () => {
    load.mockResolvedValueOnce({ ...DEFAULT_PIPELINE, overallPrompt: 'Saved.', version: 3 });
    const fixture = await render();
    const page = fixture.componentInstance;
    page['resetToDefault']();
    expect(page['overallPrompt']()).toBe(DEFAULT_PIPELINE.overallPrompt);
    expect(backend.updatePipeline).not.toHaveBeenCalled();
  });

  it('saves batch defaults with the provider resolved from the model list', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['defaultModelChoice'].set('gemini-2.5-flash');
    await page['saveDefaults']();
    expect(backend.updateScriptgenDefaults).toHaveBeenCalledWith({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
    });
  });

  it('stage reorder moves a stage without losing any', async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    page['move'](0, 1);
    expect(page['stages']().map((s) => s.id)).toEqual([
      'writer',
      'researcher',
      'fact-checker',
    ]);
  });
});
