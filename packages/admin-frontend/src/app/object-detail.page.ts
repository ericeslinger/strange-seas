import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { BackendService } from './backend.service';
import { CatalogObjectsService } from './catalog-objects.service';
import { CorpusService } from './corpus.service';
import { stateOf } from './scripts.page';

/**
 * One object, everything known about it (PLAN §1 N7): the catalogue row and
 * every script written against it, with the two ways to add more — the
 * scriptgen batch and a hand-written draft — right where the gap is visible.
 */
@Component({
  selector: 'app-object-detail',
  imports: [RouterLink],
  template: `
    <p class="crumbs"><a routerLink="/objects">← objects</a></p>
    @if (catalog.loading() || corpus.loading()) {
      <p class="quiet">Loading…</p>
    } @else if (!object()) {
      <p class="error">No catalogue object is named <span class="mono">{{ id() }}</span>.</p>
    } @else {
      <div class="bar">
        <h2>{{ object()!.displayName || id() }}</h2>
        <span class="mono quiet">{{ id() }}</span>
      </div>

      <section class="card">
        <dl class="facts">
          <div><dt>kind</dt><dd>{{ object()!.kind?.toLowerCase() }}</dd></div>
          @if (object()!.objectType) { <div><dt>type</dt><dd>{{ object()!.objectType }}</dd></div> }
          <div><dt>tier</dt><dd>{{ object()!.tier }}</dd></div>
          @if (object()!.constellation) { <div><dt>constellation</dt><dd>{{ object()!.constellation }}</dd></div> }
          <div><dt>magnitude</dt><dd>{{ object()!.magnitude }}</dd></div>
          @if (object()!.patternMagnitude != null) {
            <div><dt>faintest member</dt><dd>{{ object()!.patternMagnitude }}</dd></div>
          }
          @if (object()!.spanDegrees != null) {
            <div><dt>span</dt><dd>{{ object()!.spanDegrees }}°</dd></div>
          }
          <div><dt>ra / dec</dt><dd class="mono">{{ object()!.raHours }}h / {{ object()!.decDegrees }}°</dd></div>
          <div><dt>priority</dt><dd>{{ object()!.priority }}</dd></div>
          <div><dt>appeal</dt><dd>{{ object()!.appeal }}</dd></div>
        </dl>
        @if (object()!.aliases?.length) {
          <p class="quiet">Also answers to: {{ object()!.aliases!.join(', ') }}</p>
        }
        @if (designations()) {
          <p class="quiet mono">{{ designations() }}</p>
        }
        @if (object()!.note) {
          <p class="quiet">{{ object()!.note }}</p>
        }
      </section>

      <section class="card">
        <h3>Scripts</h3>
        @if (scripts().length) {
          <table>
            <thead>
              <tr><th>id</th><th>title</th><th>mode</th><th>tags</th><th>state</th></tr>
            </thead>
            <tbody>
              @for (script of scripts(); track script.id) {
                <tr>
                  <td class="mono"><a [routerLink]="['/scripts', script.id]">{{ script.id }}</a></td>
                  <td>{{ script.title }}</td>
                  <td>{{ script.mode }}</td>
                  <td class="quiet">{{ script.tags?.join(', ') }}</td>
                  <td>
                    @switch (stateOf(script)) {
                      @case ('disabled') { <span class="error">disabled</span> }
                      @case ('draft ahead') { <span class="draft">draft ahead</span> }
                      @case ('never published') { <span class="draft">never published</span> }
                      @default { <span class="quiet">{{ stateOf(script) }}</span> }
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="quiet">Nothing has been written about this object yet — it passes in silence.</p>
        }
        <div class="row">
          <button class="primary" (click)="generate()" [disabled]="busy()">Generate all types</button>
          <a [routerLink]="['/scripts/new']" [queryParams]="{ objectId: id() }">
            <button>New script by hand</button>
          </a>
        </div>
        @if (batchError()) { <p class="error">{{ batchError() }}</p> }
        @if (batchStarted()) {
          <p class="quiet">Batch started — watch the runs on the <a routerLink="/writer">Writer</a> page.</p>
        }
      </section>
    }
  `,
  styles: `
    .crumbs { margin: 0; }
    .bar { display: flex; gap: 1rem; align-items: baseline; }
    .facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: 0.75rem; margin: 0; }
    .facts div { display: grid; gap: 0.1rem; }
    .facts dt { font-size: 0.8rem; color: var(--quiet); }
    .facts dd { margin: 0; }
    .row { display: flex; gap: 0.75rem; align-items: center; margin-top: 0.75rem; }
    .draft { color: var(--accent); }
  `,
})
export class ObjectDetailPage {
  protected readonly catalog = inject(CatalogObjectsService);
  protected readonly corpus = inject(CorpusService);
  private readonly backend = inject(BackendService);

  readonly id = input.required<string>();

  protected readonly stateOf = stateOf;
  protected readonly busy = signal(false);
  protected readonly batchError = signal<string | null>(null);
  protected readonly batchStarted = signal(false);

  protected readonly object = computed(() => this.catalog.byId().get(this.id()));

  protected readonly scripts = computed(() =>
    this.corpus.scripts().filter((s) => s.objectId === this.id()),
  );

  protected readonly designations = computed(() => {
    const entries = Object.entries(this.object()?.catalog ?? {}).filter(([, v]) => v != null);
    return entries.map(([name, value]) => `${name}: ${value}`).join(' · ');
  });

  constructor() {
    this.catalog.subscribe();
    this.corpus.subscribe();
  }

  protected async generate(): Promise<void> {
    this.busy.set(true);
    this.batchError.set(null);
    this.batchStarted.set(false);
    try {
      await this.backend.startScriptBatch({ objectId: this.id() });
      this.batchStarted.set(true);
    } catch (err) {
      this.batchError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busy.set(false);
    }
  }
}
