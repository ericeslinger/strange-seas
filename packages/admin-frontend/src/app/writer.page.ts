import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { CATALOG, LlmProvider, ScriptTag } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { RunsService } from './runs.service';

/**
 * Models offered by default (PLAN §3.5): easy knobs, expected to change over
 * time, so the list is a UI constant and the custom field takes anything.
 * Verify Gemini ids against Google's current catalogue before relying on them.
 */
export const MODEL_CHOICES: { provider: LlmProvider; model: string; label: string }[] = [
  { provider: 'anthropic', model: 'claude-opus-5', label: 'Claude Opus 5' },
  { provider: 'anthropic', model: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
  { provider: 'gemini', model: 'gemini-flash-latest', label: 'Gemini Flash (latest)' },
];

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

    <section class="card">
      <div class="grid">
        <label>Object
          <select name="objectId" [(ngModel)]="objectId">
            @for (object of catalog; track object.id) {
              <option [value]="object.id">{{ object.id }} — {{ object.displayName }}</option>
            }
          </select>
        </label>
        <label>Register
          <select name="tag" [(ngModel)]="tag">
            <option value="dreamy">dreamy</option>
            <option value="historical">historical</option>
            <option value="scientific">scientific</option>
            <option value="informative">informative</option>
          </select>
        </label>
        <label>Model
          <select name="model" [(ngModel)]="modelChoice">
            @for (choice of modelChoices; track choice.model) {
              <option [value]="choice.model">{{ choice.label }}</option>
            }
            <option value="custom">custom…</option>
          </select>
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
        <span class="quiet">(prefilled from prompts/scriptwriter.md — edit freely, the run records what was sent)</span>
        <textarea name="prompt" rows="10" [(ngModel)]="prompt"></textarea>
      </label>
      <div class="row">
        <button class="primary" (click)="start()" [disabled]="busy() || !prompt().trim()">
          Start run
        </button>
        @if (error()) { <span class="error">{{ error() }}</span> }
      </div>
    </section>

    <h3>Runs</h3>
    @for (run of runs.runs(); track run.id) {
      <section class="card">
        <div class="bar">
          <span class="mono">{{ run.objectId }} · {{ run.tag }}</span>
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
    .chip { border: 1px solid var(--line); border-radius: 999px; padding: 0.05rem 0.6rem; font-size: 0.85rem; }
    .chip.done { border-color: var(--ok); color: var(--ok); }
    .chip.running { border-color: var(--accent); color: var(--accent); }
    .chip.error { border-color: var(--danger); color: var(--danger); }
    pre { white-space: pre-wrap; background: var(--bg); border: 1px solid var(--line);
          border-radius: 6px; padding: 0.6rem; }
  `,
})
export class WriterPage {
  protected readonly runs = inject(RunsService);
  private readonly backend = inject(BackendService);
  private readonly http = inject(HttpClient);

  protected readonly catalog = CATALOG;
  protected readonly modelChoices = MODEL_CHOICES;

  protected readonly objectId = signal(CATALOG[0]?.id ?? '');
  protected readonly tag = signal<Exclude<ScriptTag, 'preview'>>('dreamy');
  protected readonly modelChoice = signal(MODEL_CHOICES[0].model);
  protected readonly customProvider = signal<LlmProvider>('anthropic');
  protected readonly customModel = signal('');
  protected readonly variant = signal('a1');
  protected readonly prompt = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly selected = computed<{ provider: LlmProvider; model: string }>(() => {
    if (this.modelChoice() === 'custom') {
      return { provider: this.customProvider(), model: this.customModel().trim() };
    }
    const choice = MODEL_CHOICES.find((c) => c.model === this.modelChoice())!;
    return { provider: choice.provider, model: choice.model };
  });

  constructor() {
    this.runs.subscribe();
    // The prompt is code-adjacent and lives in the repo; the textarea is where
    // a human disagrees with it for one run.
    this.http.get('prompts/scriptwriter.md', { responseType: 'text' }).subscribe({
      next: (text) => {
        if (!this.prompt().trim()) this.prompt.set(text);
      },
      error: () => this.error.set('Could not load prompts/scriptwriter.md.'),
    });
  }

  protected flagsOf(run: { stages: { name: string; flags?: string[] }[] }): string[] {
    return run.stages.find((s) => s.name === 'fact-checker')?.flags ?? [];
  }

  protected async start(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.backend.startScriptRun({
        objectId: this.objectId(),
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
