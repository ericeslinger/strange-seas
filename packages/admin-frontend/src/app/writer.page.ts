import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { DEFAULT_PIPELINE, LlmModelInfo, LlmProvider, ScriptgenDefaults } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { CatalogObjectsService } from './catalog-objects.service';
import { PipelineService } from './pipeline.service';
import { ScriptTypesService } from './script-types.service';
import { RunsService } from './runs.service';

/**
 * The scriptwriting harness (PLAN §8/M11): edit the overall prompt, pick a
 * model, start a run, watch the stages, review the drafts in the editor's diff.
 * Nothing here publishes anything.
 */
@Component({
  selector: 'app-writer',
  imports: [FormsModule, RouterLink],
  template: `
    <h2>Writer</h2>
    <p class="quiet">
      Runs researcher → writer → fact-checker → proofreader → tone-shifters, and
      leaves two <em>drafts</em> (sleep + stargazing) for review. The fact-checker
      is handed the catalog row; anything it cannot verify is flagged on the run.
    </p>

    <section class="card go">
      <h3>Generate scripts</h3>
      <div class="row">
        <label>Object
          <input
            name="batchObjectId"
            class="mono"
            list="catalog-objects"
            [(ngModel)]="batchObjectId"
            placeholder="m42"
            aria-label="Batch object id"
          />
        </label>
        <button class="primary" (click)="startBatch()" [disabled]="busy() || !knownObject(batchObjectId())">
          Generate all types
        </button>
        <span class="quiet">
          {{ scriptTypes.enabledTypes().length }} enabled types ·
          @if (defaults()) { {{ defaults()!.provider }} / {{ defaults()!.model }} · variant {{ defaults()!.variant }} }
          @else { no defaults saved — set them in the Pipeline panel }
        </span>
      </div>
      @if (batchError()) { <p class="error">{{ batchError() }}</p> }
      @if (batchStarted()) {
        <p class="quiet">Batch started — the runs appear below as the worker takes them.</p>
      }
    </section>

    <details class="advanced">
      <summary>Single run, all knobs — for finding out which models do best</summary>
    <section class="card">
      <div class="grid">
        <label>Object
          <input
            name="objectId"
            class="mono"
            list="catalog-objects"
            [(ngModel)]="objectId"
            placeholder="vega"
            aria-label="Run object id"
          />
        </label>
        <label>Type
          <select name="tag" [(ngModel)]="tag" (ngModelChange)="tagTouchedByUser()">
            @for (type of scriptTypes.enabledTypes(); track type.id) {
              <option [value]="type.id">{{ type.label }}</option>
            }
          </select>
        </label>
        <label>Model
          <select name="model" [(ngModel)]="modelChoice">
            @for (choice of models(); track choice.id) {
              <option [value]="choice.id">{{ choice.label }} ({{ choice.provider }})</option>
            }
            <option value="custom">custom…</option>
          </select>
          @if (modelListNote()) { <span class="quiet">{{ modelListNote() }}</span> }
        </label>
        @if (modelChoice() === 'custom') {
          <label>Provider
            <select name="customProvider" [(ngModel)]="customProvider">
              <option value="anthropic">anthropic</option>
              <option value="gemini">gemini</option>
            </select>
          </label>
          <label>Model id <input name="customModel" [(ngModel)]="customModel" class="mono" /></label>
        }
        <label>Variant <input name="variant" [(ngModel)]="variant" class="mono" /></label>
      </div>
      <label class="prompt">Overall prompt
        <span class="quiet">(prefilled from the saved pipeline — edit freely, the run records what was sent)</span>
        <textarea name="prompt" rows="10" [(ngModel)]="prompt"></textarea>
      </label>
      <div class="row">
        <button class="primary" (click)="start()"
          [disabled]="busy() || !prompt().trim() || !selected().model || !knownObject(objectId())">
          Start run
        </button>
        @if (error()) { <span class="error">{{ error() }}</span> }
      </div>
    </section>
    </details>

    <!-- Shared by both object inputs: type-ahead over all 688 catalogObjects. -->
    <datalist id="catalog-objects">
      @for (object of catalog.objects(); track object.id) {
        <option [value]="object.id">{{ object.displayName }}</option>
      }
    </datalist>

    <h3>Runs</h3>
    @for (run of runs.runs(); track run.id) {
      <section class="card">
        <div class="bar">
          <span class="mono">{{ run.objectId }} · {{ run.tag }}</span>
          @if (run.batchId) { <span class="chip batch" title="started by a batch">batch {{ run.batchId.slice(0, 6) }}</span> }
        <span class="quiet">{{ run.provider }} · {{ run.model }}</span>
          <span [class]="'status ' + run.status">{{ run.status }}</span>
          <span class="quiet">{{ run.createdAt.slice(0, 16).replace('T', ' ') }}</span>
        </div>
        <p class="stages">
          @for (stage of run.stages; track stage.name) {
            <span [class]="'chip ' + stage.status" [title]="stage.error ?? ''">{{ stage.name }}</span>
          }
        </p>
        @if (flagsOf(run).length) {
          <p class="error">
            Fact-checker flags:
            @for (flag of flagsOf(run); track flag) { <span>· {{ flag }} </span> }
          </p>
        }
        @if (run.resultScriptIds.length) {
          <p>
            Drafts:
            @for (id of run.resultScriptIds; track id) {
              <a class="mono" [routerLink]="['/scripts', id]">{{ id }}</a>&nbsp;
            }
            <span class="quiet">— review the diff, then publish or discard.</span>
          </p>
        }
        @if (run.error) { <p class="error">{{ run.error }}</p> }
        <details>
          <summary class="quiet">
            Stage outputs · {{ run.totalInputTokens }} in / {{ run.totalOutputTokens }} out tokens
          </summary>
          @for (stage of run.stages; track stage.name) {
            @if (stage.output) {
              <h4 class="mono">{{ stage.name }}</h4>
              <pre>{{ stage.output }}</pre>
            }
          }
        </details>
      </section>
    } @empty {
      @if (!runs.loading()) { <p class="quiet">No runs yet.</p> }
    }
  `,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.75rem; }
    .grid label, .prompt { display: grid; gap: 0.15rem; }
    .prompt { margin-top: 0.75rem; }
    textarea { font-family: var(--mono); line-height: 1.5; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; }
    .bar { display: flex; gap: 1rem; align-items: baseline; flex-wrap: wrap; }
    .status.done { color: var(--ok); }
    .status.error { color: var(--danger); }
    .status.running, .status.queued { color: var(--accent); }
    .stages { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .chip { border: 1px solid var(--line); border-radius: 999px; padding: 0.05rem 0.6rem;
            font-family: var(--mono); font-size: 0.8rem; }
    .chip.done { border-color: var(--ok); color: var(--ok); }
    .chip.running { border-color: var(--accent); color: var(--accent); }
    .chip.error { border-color: var(--danger); color: var(--danger); }
    .chip.batch { font-size: 0.8rem; opacity: 0.8; }
    .go .row { align-items: end; }
    .go label { display: grid; gap: 0.15rem; }
    .advanced { margin-top: 1rem; }
    .advanced summary { cursor: pointer; color: var(--accent); margin-bottom: 0.5rem; }
    pre { white-space: pre-wrap; background: var(--bg); border: 1px solid var(--line);
          border-radius: 6px; padding: 0.6rem; }
  `,
})
export class WriterPage {
  protected readonly runs = inject(RunsService);
  protected readonly scriptTypes = inject(ScriptTypesService);
  private readonly pipeline = inject(PipelineService);
  private readonly backend = inject(BackendService);

  // The 688-object collection, not the engine's static 55 (N7): the writer
  // can generate for anything the importer knows about.
  protected readonly catalog = inject(CatalogObjectsService);

  // Enumerated live (decision 14): the dropdown shows what the providers
  // actually serve; a provider whose listing failed is a note, not a blank UI.
  protected readonly models = signal<LlmModelInfo[]>([]);
  protected readonly modelListNote = signal<string | null>(null);

  protected readonly objectId = signal('');
  protected readonly batchObjectId = signal('');
  protected readonly defaults = signal<ScriptgenDefaults | null>(null);
  protected readonly batchError = signal<string | null>(null);
  protected readonly batchStarted = signal(false);
  protected readonly tag = signal<string>('dreamy');
  private tagTouched = false;
  protected readonly modelChoice = signal('custom');
  protected readonly customProvider = signal<LlmProvider>('anthropic');
  protected readonly customModel = signal('');
  protected readonly variant = signal('a1');
  protected readonly prompt = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly selected = computed<{ provider: LlmProvider; model: string }>(() => {
    const fromList = this.models().find((c) => c.id === this.modelChoice());
    if (this.modelChoice() === 'custom' || !fromList) {
      return { provider: this.customProvider(), model: this.customModel().trim() };
    }
    return { provider: fromList.provider, model: fromList.id };
  });

  /** A datalist input accepts any text; refuse a typo here, not as a callable error. */
  protected knownObject(id: string): boolean {
    return this.catalog.byId().has(id.trim());
  }

  constructor() {
    this.catalog.subscribe();
    this.runs.subscribe();
    this.scriptTypes.subscribe();
    // Live registry (M15): default to the first enabled type once it loads.
    effect(() => {
      const first = this.scriptTypes.enabledTypes()[0];
      if (first && !this.tagTouched) this.tag.set(first.id);
    });
    // The prompt is code-adjacent and lives in the repo; the textarea is where
    // a human disagrees with it for one run.
    void this.backend.listLlmModels({}).then(
      (response) => {
        this.models.set(response.models);
        if (this.modelChoice() === 'custom' && response.models.length) {
          this.modelChoice.set(response.models[0].id);
        }
        if (response.errors.length) {
          this.modelListNote.set(
            response.errors.map((e) => `${e.provider} list unavailable: ${e.message}`).join(' · '),
          );
        }
      },
      (err: unknown) =>
        this.modelListNote.set(err instanceof Error ? err.message : String(err)),
    );
    void this.pipeline.loadDefaults().then(
      (defaults) => this.defaults.set(defaults),
      () => undefined,
    );
    // The overall prompt is the saved pipeline's (M16), or the default's; the
    // textarea is where a human disagrees with it for one run.
    void this.pipeline.load().then(
      (spec) => {
        if (!this.prompt().trim()) {
          this.prompt.set((spec ?? DEFAULT_PIPELINE).overallPrompt);
        }
      },
      () => {
        if (!this.prompt().trim()) this.prompt.set(DEFAULT_PIPELINE.overallPrompt);
      },
    );
  }

  protected tagTouchedByUser(): void {
    this.tagTouched = true;
  }

  protected flagsOf(run: { stages: { name: string; flags?: string[] }[] }): string[] {
    return run.stages.find((s) => s.name === 'fact-checker')?.flags ?? [];
  }

  protected async startBatch(): Promise<void> {
    this.busy.set(true);
    this.batchError.set(null);
    this.batchStarted.set(false);
    try {
      await this.backend.startScriptBatch({ objectId: this.batchObjectId().trim() });
      this.batchStarted.set(true);
    } catch (err) {
      this.batchError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async start(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.backend.startScriptRun({
        objectId: this.objectId().trim(),
        tag: this.tag(),
        provider: this.selected().provider,
        model: this.selected().model,
        prompt: this.prompt(),
        variant: this.variant().trim() || 'a1',
      });
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
