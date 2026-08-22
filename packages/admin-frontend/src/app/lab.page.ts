import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import {
  DEFAULT_PIPELINE,
  LlmModelInfo,
  LlmProvider,
  PipelineStageSpec,
  ReasoningEffort,
  StageGenSettings,
} from '@nightsky/schema';

import { BackendService } from './backend.service';
import { CatalogObjectsService } from './catalog-objects.service';
import { ObjectPickerComponent } from './object-picker.component';
import { PipelineService } from './pipeline.service';
import { RunsService, RunRow } from './runs.service';
import { ScriptTypesService } from './script-types.service';

/** One experiment row: what each pipeline stage should run with. */
export interface LabRowSettings {
  /** Model choice id from the enumerated list; '' = not chosen yet. */
  model: string;
  /** As typed; '' = provider default. */
  temperature: string;
  reasoning: '' | ReasoningEffort;
}
export interface LabRow {
  key: number;
  byStage: Record<string, LabRowSettings>;
}

/**
 * Turn one row's UI state into the request's stageSettings, resolving each
 * model choice to its provider. Exported pure for the spec.
 */
export function stageSettingsOf(
  row: LabRow,
  stages: PipelineStageSpec[],
  models: LlmModelInfo[],
): Record<string, StageGenSettings> {
  const settings: Record<string, StageGenSettings> = {};
  for (const stage of stages) {
    const cell = row.byStage[stage.id];
    if (!cell) continue;
    const model = models.find((m) => m.id === cell.model);
    if (!model) continue;
    const temperature = cell.temperature.trim() === '' ? null : Number(cell.temperature);
    settings[stage.id] = {
      provider: model.provider,
      model: model.id,
      ...(temperature != null && Number.isFinite(temperature) ? { temperature } : {}),
      ...(cell.reasoning ? { reasoning: cell.reasoning } : {}),
    };
  }
  return settings;
}

/**
 * The Lab (PLAN §1 N9+N10): run the same object × type through N pipeline
 * configurations in parallel — a different model, temperature and reasoning
 * level per STAGE, so Anthropic can fact-check Gemini's writing and vice
 * versa — then read the results side by side. Experiment runs write no
 * drafts: the scripts live on the run docs until one is explicitly adopted.
 */
@Component({
  selector: 'app-lab',
  imports: [FormsModule, RouterLink, ObjectPickerComponent],
  template: `
    <h2>Lab</h2>
    <p class="quiet">
      One object, one type, N pipeline configurations run in parallel. Each row
      sets model, temperature and reasoning per stage — the cross-check
      hypothesis is a row whose fact-checker is not the writer's model. Results
      stay out of the corpus until you adopt one.
    </p>

    <section class="card">
      <div class="setup">
        <label>Object
          <app-object-picker name="labObjectId" label="Lab object id" [(value)]="objectId" />
        </label>
        <label>Type
          <select name="tag" [(ngModel)]="tag">
            @for (type of scriptTypes.enabledTypes(); track type.id) {
              <option [value]="type.id">{{ type.label }}</option>
            }
          </select>
        </label>
      </div>

      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              @for (stage of stages(); track stage.id) {
                <th>{{ stage.title }}</th>
              }
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.key; let i = $index) {
              <tr>
                <td class="mono rownum">{{ i + 1 }}</td>
                @for (stage of stages(); track stage.id) {
                  <td>
                    <select [attr.name]="'model-' + row.key + '-' + stage.id"
                            [(ngModel)]="row.byStage[stage.id].model" (ngModelChange)="touch()">
                      <option value="">— model —</option>
                      @for (choice of models(); track choice.id) {
                        <option [value]="choice.id">{{ choice.label }} ({{ choice.provider }})</option>
                      }
                    </select>
                    <div class="knobs">
                      <input [attr.name]="'temp-' + row.key + '-' + stage.id" type="number"
                             step="0.1" min="0" max="2" placeholder="temp"
                             title="temperature (blank = provider default; Anthropic ignores it when reasoning is on)"
                             [(ngModel)]="row.byStage[stage.id].temperature" (ngModelChange)="touch()" />
                      <select [attr.name]="'reason-' + row.key + '-' + stage.id"
                              title="reasoning effort"
                              [(ngModel)]="row.byStage[stage.id].reasoning" (ngModelChange)="touch()">
                        <option value="">reasoning: default</option>
                        <option value="none">none</option>
                        <option value="low">low</option>
                        <option value="medium">medium</option>
                        <option value="high">high</option>
                      </select>
                    </div>
                  </td>
                }
                <td class="rowactions">
                  <button class="link" (click)="duplicateRow(i)" title="duplicate this row">⧉</button>
                  <button class="link" (click)="removeRow(i)" [disabled]="rows().length === 1"
                          title="remove this row">✕</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <div class="row">
        <button class="link" (click)="addRow()">+ add a row</button>
        <button class="primary" (click)="runAll()" [disabled]="!runnable()">
          Run {{ rows().length }} experiment{{ rows().length === 1 ? '' : 's' }}
        </button>
        @if (modelListNote()) { <span class="quiet">{{ modelListNote() }}</span> }
        @if (error()) { <span class="error">{{ error() }}</span> }
        @if (started()) { <span class="quiet">Started — results appear below as the worker finishes.</span> }
      </div>
    </section>

    <h3>Experiment runs</h3>
    @for (run of labRuns(); track run.id) {
      <section class="card run">
        <div class="bar">
          <span class="mono">{{ run.objectId }} · {{ run.tag }}</span>
          <span class="quiet">{{ summarize(run) }}</span>
          <span [class]="'status ' + run.status">{{ run.status }}</span>
          @if (flagsOf(run).length) { <span class="error">{{ flagsOf(run).length }} flags</span> }
          <span class="quiet">{{ run.createdAt.slice(0, 16).replace('T', ' ') }}</span>
          @if (run.status === 'done' && run.finalText) {
            <button (click)="viewing.set(run)">view script</button>
          }
          @if (run.resultScriptIds.length) {
            <a class="mono" [routerLink]="['/scripts', run.resultScriptIds[0]]">adopted →</a>
          }
        </div>
        @if (run.error) { <p class="error">{{ run.error }}</p> }
      </section>
    } @empty {
      @if (!runs.loading()) { <p class="quiet">No experiments yet.</p> }
    }

    @if (viewing(); as run) {
      <div class="overlay" (click)="viewing.set(null)">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="bar">
            <h3>{{ run.objectId }} · {{ run.tag }}</h3>
            <button class="link close" (click)="viewing.set(null)">close</button>
          </div>
          <table class="settings">
            <thead><tr><th>stage</th><th>model</th><th>temp</th><th>reasoning</th><th>tokens</th></tr></thead>
            <tbody>
              @for (stage of run.pipeline?.stages ?? []; track stage.id) {
                <tr>
                  <td>{{ stage.title }}</td>
                  <td class="mono">{{ stage.model ?? run.model }} ({{ stage.provider ?? run.provider }})</td>
                  <td>{{ stage.temperature ?? '—' }}</td>
                  <td>{{ stage.reasoning ?? '—' }}</td>
                  <td class="quiet">{{ tokensOf(run, stage.id) }}</td>
                </tr>
              }
            </tbody>
          </table>
          @if (flagsOf(run).length) {
            <p class="error">Fact-checker flags:</p>
            <ul>
              @for (flag of flagsOf(run); track flag) { <li class="error">{{ flag }}</li> }
            </ul>
          }
          <pre>{{ run.finalText }}</pre>
          <div class="row">
            @if (run.resultScriptIds.length) {
              <a class="mono" [routerLink]="['/scripts', run.resultScriptIds[0]]">
                open the adopted draft →
              </a>
            } @else {
              <button class="primary" (click)="adopt(run)" [disabled]="adopting()">
                {{ adopting() ? 'Adopting…' : 'Adopt as draft on ' + draftIdOf(run) }}
              </button>
              <span class="quiet">writes an agent draft — publish stays a separate, human step</span>
            }
            @if (adoptError()) { <span class="error">{{ adoptError() }}</span> }
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .setup { display: grid; grid-template-columns: 2fr 1fr; gap: 0.75rem; max-width: 36rem; }
    .setup label { display: grid; gap: 0.15rem; }
    .tablewrap { overflow-x: auto; margin-top: 0.75rem; }
    table { border-collapse: collapse; width: 100%; }
    th { text-align: left; font-weight: 500; padding: 0.3rem 0.5rem; }
    td { padding: 0.3rem 0.5rem; vertical-align: top; }
    td select, td input { width: 100%; min-width: 9rem; }
    .knobs { display: flex; gap: 0.35rem; margin-top: 0.3rem; }
    .knobs input { min-width: 4.5rem; width: 4.5rem; }
    .knobs select { min-width: 0; }
    .rownum { padding-top: 0.65rem; }
    .rowactions { white-space: nowrap; padding-top: 0.55rem; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; flex-wrap: wrap; }
    .bar { display: flex; gap: 1rem; align-items: baseline; flex-wrap: wrap; }
    .status.done { color: var(--ok); }
    .status.error { color: var(--danger); }
    .status.running, .status.queued { color: var(--accent); }
    .run { margin-bottom: 0.5rem; }
    .overlay {
      position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.6);
      display: grid; place-items: center; padding: 2rem;
    }
    .modal {
      background: var(--panel); border: 1px solid var(--line); border-radius: 8px;
      padding: 1.25rem; max-width: 46rem; width: 100%; max-height: 85vh; overflow-y: auto;
    }
    .modal .close { margin-left: auto; }
    .modal pre { white-space: pre-wrap; background: var(--bg); border: 1px solid var(--line);
                 border-radius: 6px; padding: 0.75rem; line-height: 1.6; }
    .settings { margin: 0.75rem 0; }
    .settings td, .settings th { border-bottom: 1px solid var(--line); }
  `,
})
export class LabPage {
  protected readonly runs = inject(RunsService);
  protected readonly scriptTypes = inject(ScriptTypesService);
  protected readonly catalog = inject(CatalogObjectsService);
  private readonly pipeline = inject(PipelineService);
  private readonly backend = inject(BackendService);

  protected readonly objectId = signal('');
  protected readonly tag = signal('dreamy');
  private tagDefaulted = false;

  protected readonly stages = signal<PipelineStageSpec[]>(DEFAULT_PIPELINE.stages);
  protected readonly overallPrompt = signal(DEFAULT_PIPELINE.overallPrompt);
  protected readonly models = signal<LlmModelInfo[]>([]);
  protected readonly modelListNote = signal<string | null>(null);

  private nextKey = 1;
  protected readonly rows = signal<LabRow[]>([]);

  protected readonly busy = signal(false);
  protected readonly started = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly viewing = signal<RunRow | null>(null);
  protected readonly adopting = signal(false);
  protected readonly adoptError = signal<string | null>(null);

  protected readonly labRuns = computed(() => this.runs.runs().filter((r) => r.experiment));

  /** Runnable when the object is real and every stage of every row has a model. */
  protected readonly runnable = computed(() => {
    if (this.busy()) return false;
    if (!this.catalog.byId().has(this.objectId().trim())) return false;
    return this.rows().every((row) =>
      this.stages().every((stage) => !!row.byStage[stage.id]?.model),
    );
  });

  constructor() {
    this.catalog.subscribe();
    this.runs.subscribe();
    this.scriptTypes.subscribe();
    this.rows.set([this.blankRow()]);
    effect(() => {
      const first = this.scriptTypes.enabledTypes()[0];
      if (first && !this.tagDefaulted) {
        this.tag.set(first.id);
        this.tagDefaulted = true;
      }
    });
    void this.pipeline.load().then(
      (spec) => {
        const resolved = spec ?? DEFAULT_PIPELINE;
        this.stages.set(resolved.stages);
        this.overallPrompt.set(resolved.overallPrompt);
        this.rows.set(this.rows().map((row) => this.reshape(row)));
      },
      () => undefined,
    );
    void this.backend.listLlmModels({}).then(
      (response) => {
        this.models.set(response.models);
        if (response.errors.length) {
          this.modelListNote.set(
            response.errors.map((e) => `${e.provider} list unavailable: ${e.message}`).join(' · '),
          );
        }
      },
      (err: unknown) => this.modelListNote.set(err instanceof Error ? err.message : String(err)),
    );
  }

  private blankRow(): LabRow {
    const byStage: Record<string, LabRowSettings> = {};
    for (const stage of this.stages()) {
      byStage[stage.id] = { model: '', temperature: '', reasoning: '' };
    }
    return { key: this.nextKey++, byStage };
  }

  /** Keep a row's cells aligned with the loaded pipeline's stages. */
  private reshape(row: LabRow): LabRow {
    const byStage: Record<string, LabRowSettings> = {};
    for (const stage of this.stages()) {
      byStage[stage.id] = row.byStage[stage.id] ?? { model: '', temperature: '', reasoning: '' };
    }
    return { ...row, byStage };
  }

  /**
   * ngModel writes into the row objects in place, which no signal can see —
   * republish the array so runnable() and friends recompute. The row objects
   * themselves are unchanged, so the inputs keep their DOM state.
   */
  protected touch(): void {
    this.rows.update((rows) => [...rows]);
  }

  protected addRow(): void {
    this.rows.update((rows) => [...rows, this.blankRow()]);
  }

  protected duplicateRow(index: number): void {
    this.rows.update((rows) => {
      const copy: LabRow = {
        key: this.nextKey++,
        byStage: Object.fromEntries(
          Object.entries(rows[index].byStage).map(([id, s]) => [id, { ...s }]),
        ),
      };
      return [...rows.slice(0, index + 1), copy, ...rows.slice(index + 1)];
    });
  }

  protected removeRow(index: number): void {
    this.rows.update((rows) => rows.filter((_, i) => i !== index));
  }

  protected flagsOf(run: RunRow): string[] {
    return run.stages.flatMap((s) => s.flags ?? []);
  }

  protected tokensOf(run: RunRow, stageId: string): string {
    const stage = run.stages.find((s) => s.name === stageId);
    if (!stage?.outputTokens) return '';
    return `${stage.inputTokens ?? 0} in / ${stage.outputTokens} out`;
  }

  protected draftIdOf(run: RunRow): string {
    return `${run.objectId}__sleep__any__${run.tag}`;
  }

  /** "writer: claude-opus-5 · fact-checker: gemini-2.5-pro" for the run bar. */
  protected summarize(run: RunRow): string {
    return (run.pipeline?.stages ?? [])
      .map((s) => `${s.id}: ${s.model ?? run.model}`)
      .join(' · ');
  }

  protected async runAll(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.started.set(false);
    const objectId = this.objectId().trim();
    const requests = this.rows().map((row) => {
      const stageSettings = stageSettingsOf(row, this.stages(), this.models());
      // The run-level provider/model is only the fallback; the first stage's
      // choice is as good a value as any and keeps the run bar honest.
      const first = stageSettings[this.stages()[0].id];
      return this.backend.startScriptRun({
        objectId,
        tag: this.tag(),
        provider: (first?.provider ?? 'anthropic') as LlmProvider,
        model: first?.model ?? 'unset',
        prompt: this.overallPrompt(),
        experiment: true,
        stageSettings,
      });
    });
    try {
      await Promise.all(requests);
      this.started.set(true);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async adopt(run: RunRow): Promise<void> {
    this.adopting.set(true);
    this.adoptError.set(null);
    try {
      await this.backend.adoptExperimentScript({ runId: run.id });
      this.viewing.set(null);
    } catch (err) {
      this.adoptError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.adopting.set(false);
    }
  }
}
