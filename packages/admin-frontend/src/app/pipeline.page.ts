import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  DEFAULT_PIPELINE,
  LlmModelInfo,
  LlmProvider,
  PipelineSpec,
  UpdatePipelineRequest,
} from '@nightsky/schema';

import { BackendService } from './backend.service';
import { PipelineService } from './pipeline.service';

interface StageForm {
  id: string;
  title: string;
  system: string;
  prompt: string;
  factCheck: boolean;
}

/**
 * The pipeline editor (PLAN §8/M16, decision 15; slimmed by N5): the overall
 * prompt and the stage chain, saved as config/scriptPipeline with a
 * server-bumped version every run records. The chain's final output is the
 * sleep script — the old mode fork and its variant knob are gone.
 *
 * Templates substitute {{overallPrompt}}, {{object}}, {{catalogRow}},
 * {{type}}, {{typePrompt}}, {{prev}} and any earlier stage by its id.
 */
@Component({
  selector: 'app-pipeline',
  imports: [FormsModule],
  template: `
    <h2>Pipeline</h2>
    <p class="quiet">
      What a script run executes, in order — the last stage's output is the
      sleep script. Saving bumps the version; every run records the exact spec
      it used, so an old draft can always be traced to the wording that
      produced it.
      @if (version() !== null) { Currently <span class="mono">v{{ version() }}</span>. }
      @else { No saved config yet — showing the built-in default. }
    </p>

    <section class="card">
      <h3>Batch defaults <span class="quiet">(what "Generate all types" uses)</span></h3>
      <div class="grid3">
        <label>Model
          <select name="default-model" [(ngModel)]="defaultModelChoice">
            @for (choice of models(); track choice.id) {
              <option [value]="choice.id">{{ choice.label }} ({{ choice.provider }})</option>
            }
          </select>
        </label>
        <button class="primary self-end" (click)="saveDefaults()" [disabled]="busy() || !defaultModelChoice()">
          Save defaults
        </button>
      </div>
      @if (defaultsSaved()) { <p class="quiet">Defaults saved.</p> }
      @if (defaultsError()) { <p class="error">{{ defaultsError() }}</p> }
    </section>

    <section class="card">
      <label class="prompt">Overall prompt (the house style — {{ '{' }}{{ '{' }}overallPrompt{{ '}' }}{{ '}' }})
        <textarea name="overall" rows="10" [(ngModel)]="overallPrompt"></textarea>
      </label>
    </section>

    @for (stage of stages(); track $index; let i = $index) {
      <section class="card">
        <div class="bar">
          <h3>{{ i + 1 }}. {{ stage.title || stage.id }}</h3>
          <label class="inline">
            <input type="checkbox" name="fc-{{ i }}" [(ngModel)]="stage.factCheck" />
            fact-check (parse CORRECTED SCRIPT / FLAGS)
          </label>
          <span class="spacer"></span>
          <button (click)="move(i, -1)" [disabled]="i === 0">↑</button>
          <button (click)="move(i, 1)" [disabled]="i === stages().length - 1">↓</button>
          <button (click)="remove(i)" [disabled]="stages().length === 1">remove</button>
        </div>
        <div class="grid">
          <label>Id <input name="id-{{ i }}" [(ngModel)]="stage.id" class="mono" /></label>
          <label>Title <input name="title-{{ i }}" [(ngModel)]="stage.title" /></label>
        </div>
        <label class="prompt">System
          <textarea name="system-{{ i }}" rows="3" [(ngModel)]="stage.system"></textarea>
        </label>
        <label class="prompt">Prompt
          <textarea name="prompt-{{ i }}" rows="5" [(ngModel)]="stage.prompt"></textarea>
        </label>
      </section>
    }
    <p><button (click)="addStage()">Add stage</button></p>

    <div class="row">
      <button class="primary" (click)="save()" [disabled]="busy()">Save pipeline</button>
      <button (click)="resetToDefault()" [disabled]="busy()">Reset to default</button>
      @if (saved()) { <span class="quiet">Saved as v{{ version() }}.</span> }
      @if (error()) { <span class="error">{{ error() }}</span> }
    </div>
  `,
  styles: `
    .bar { display: flex; gap: 0.75rem; align-items: baseline; flex-wrap: wrap; }
    .spacer { flex: 1; }
    .inline { display: inline-flex; gap: 0.35rem; align-items: center; font-size: 0.9rem; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(8rem, 1fr)); gap: 0.75rem; }
    .grid3 { display: grid; grid-template-columns: 2fr auto; gap: 0.75rem; align-items: end; }
    .grid3 label { display: grid; gap: 0.15rem; }
    .self-end { align-self: end; }
    .grid label, .prompt { display: grid; gap: 0.15rem; }
    .prompt { margin-top: 0.75rem; }
    textarea { font-family: var(--mono); line-height: 1.45; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; }
  `,
})
export class PipelinePage {
  private readonly backend = inject(BackendService);
  private readonly pipeline = inject(PipelineService);

  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly version = signal<number | null>(null);

  protected readonly models = signal<LlmModelInfo[]>([]);
  protected readonly defaultModelChoice = signal('');
  protected readonly defaultsSaved = signal(false);
  protected readonly defaultsError = signal<string | null>(null);

  protected readonly overallPrompt = signal('');
  protected readonly stages = signal<StageForm[]>([]);

  constructor() {
    void this.backend.listLlmModels({}).then(
      (response) => {
        this.models.set(response.models);
        if (!this.defaultModelChoice() && response.models.length) {
          this.defaultModelChoice.set(response.models[0].id);
        }
      },
      () => undefined,
    );
    void this.pipeline.loadDefaults().then(
      (defaults) => {
        if (defaults) this.defaultModelChoice.set(defaults.model);
      },
      () => undefined,
    );
    void this.pipeline.load().then(
      (spec: PipelineSpec | null) => {
        this.fill(spec ?? DEFAULT_PIPELINE);
        if (spec) this.version.set(spec.version);
      },
      () => this.fill(DEFAULT_PIPELINE),
    );
  }

  private fill(spec: PipelineSpec): void {
    this.overallPrompt.set(spec.overallPrompt);
    this.stages.set(
      spec.stages.map((s) => ({
        id: s.id,
        title: s.title,
        system: s.system,
        prompt: s.prompt,
        factCheck: s.factCheck ?? false,
      })),
    );
    // A pre-N5 saved spec may still carry modeShifts; nothing edits or runs
    // them any more, and the next save drops them from the doc.
  }

  protected resetToDefault(): void {
    this.fill(DEFAULT_PIPELINE);
    this.saved.set(false);
  }

  protected addStage(): void {
    this.stages.update((stages) => [
      ...stages,
      { id: '', title: '', system: '', prompt: '{{prev}}', factCheck: false },
    ]);
  }

  protected remove(index: number): void {
    this.stages.update((stages) => stages.filter((_, i) => i !== index));
  }

  protected move(index: number, delta: number): void {
    this.stages.update((stages) => {
      const next = [...stages];
      const [stage] = next.splice(index, 1);
      next.splice(index + delta, 0, stage);
      return next;
    });
  }

  protected async saveDefaults(): Promise<void> {
    this.busy.set(true);
    this.defaultsSaved.set(false);
    this.defaultsError.set(null);
    try {
      const model = this.defaultModelChoice();
      const provider: LlmProvider | undefined = this.models().find((m) => m.id === model)
        ?.provider;
      if (!provider) throw new Error('Pick a model from the enumerated list.');
      await this.backend.updateScriptgenDefaults({ provider, model });
      this.defaultsSaved.set(true);
    } catch (err) {
      this.defaultsError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.saved.set(false);
    this.error.set(null);
    try {
      const payload: UpdatePipelineRequest = UpdatePipelineRequest.parse({
        overallPrompt: this.overallPrompt(),
        stages: this.stages().map((s) => ({
          id: s.id,
          title: s.title,
          system: s.system,
          prompt: s.prompt,
          ...(s.factCheck ? { factCheck: true } : {}),
        })),
      });
      const response = await this.backend.updatePipeline(payload);
      this.version.set(response.version);
      this.saved.set(true);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
