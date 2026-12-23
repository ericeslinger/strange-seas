import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { CatalogObjectRow, CatalogObjectsService } from './catalog-objects.service';
import { TtsFallbacksService } from './tts-fallbacks.service';
import { CorpusService, ScriptRow } from './corpus.service';

/** Older than this, a draft is probably forgotten rather than in progress. */
export const STALE_DRAFT_DAYS = 7;

export interface HealthReport {
  orphanedScripts: ScriptRow[];
  silentObjects: CatalogObjectRow[];
  staleDrafts: ScriptRow[];
  neverPublished: ScriptRow[];
}

/**
 * The objects someone with the default settings can actually hear: a script
 * that is enabled, published, and audible in sleep mode (`mode` is a hard
 * filter and sleep is the default). Shared with the Objects page so its
 * "silent" filter means exactly what this panel means.
 */
export function sleepAudibleObjectIds(scripts: ScriptRow[]): Set<string> {
  return new Set(
    scripts
      .filter(
        (s) =>
          s.objectId &&
          s.enabled !== false &&
          s.publishedVersionId &&
          (s.mode === 'sleep' || s.mode === 'any'),
      )
      .map((s) => s.objectId!),
  );
}

/**
 * The standing corpus checks (PLAN §8/M7) — replacing `render_tts.py --dry-run`
 * as the thing that notices wiring rot. Narration is wired by front matter:
 * a script plays only if its objectId names a catalog object, and sleep is the
 * default mode with `mode` a hard filter — so an object with no sleep-audible
 * script is never heard by anyone, and nothing else anywhere says so.
 *
 * The catalog is a parameter (N7): it comes from `catalogObjects/` — the 688
 * imported objects, not the engine's static 55 — so silence is a backlog to
 * work through rather than an alarm.
 */
export function computeHealth(
  scripts: ScriptRow[],
  catalog: CatalogObjectRow[],
  now: Date,
): HealthReport {
  const real = scripts.filter((s) => s.objectId); // the preview doc belongs to no object
  const staleBefore = now.getTime() - STALE_DRAFT_DAYS * 24 * 3600 * 1000;

  const catalogIds = new Set(catalog.map((o) => o.id));
  const audibleInSleep = sleepAudibleObjectIds(real);

  return {
    orphanedScripts: real.filter((s) => !catalogIds.has(s.objectId!)),
    silentObjects: catalog.filter((o) => !audibleInSleep.has(o.id)),
    staleDrafts: real.filter(
      (s) =>
        s.publishedVersionId &&
        s.draftVersionId !== s.publishedVersionId &&
        !!s.updatedAt &&
        new Date(s.updatedAt).getTime() < staleBefore,
    ),
    neverPublished: real.filter((s) => s.latestVersion != null && !s.publishedVersionId),
  };
}

@Component({
  selector: 'app-health',
  imports: [RouterLink],
  template: `
    <h2>Corpus health</h2>
    @if (corpus.loading() || catalog.loading()) {
      <p class="quiet">Loading the corpus…</p>
    } @else {
      <section class="card">
        <h3>
          Silent objects
          <span [class]="report().silentObjects.length ? 'draft' : 'ok'">
            {{ report().silentObjects.length }}
          </span>
        </h3>
        <p class="quiet">
          Catalog objects with no published, enabled script audible in sleep mode.
          Sleep is the default and <code>mode</code> is a hard filter — these are
          never heard by anyone. At {{ catalogSize() }} objects this is the
          scriptwriting backlog, not an alarm.
        </p>
        <p>
          @if (report().silentObjects.length) {
            <a [routerLink]="['/objects']" [queryParams]="{ filter: 'silent' }">
              Work the queue →
            </a>
          } @else {
            <span class="ok">Every object has a voice.</span>
          }
        </p>
      </section>

      <section class="card">
        <h3>
          Orphaned scripts
          <span [class]="report().orphanedScripts.length ? 'error' : 'ok'">
            {{ report().orphanedScripts.length }}
          </span>
        </h3>
        <p class="quiet">
          Scripts whose <code>objectId</code> names nothing in the catalog —
          renamed or removed catalog ids orphan scripts silently.
        </p>
        <p>
          @for (script of report().orphanedScripts; track script.id) {
            <a class="chip mono" [routerLink]="['/scripts', script.id]">{{ script.id }}</a>
          } @empty {
            <span class="ok">Every script points at a real object.</span>
          }
        </p>
      </section>

      <section class="card">
        <h3>
          Refused renders
          <span [class]="fallbacks.rows().length ? 'error' : 'ok'">
            {{ fallbacks.rows().length }}
          </span>
        </h3>
        <p class="quiet">
          Clips Gemini 3.8 declined and 2.5 spoke instead (PLAN §3.21). The listener heard a cue either
          way, so this list is the only sign: the wording, the voice, or both are what the
          classifier refused. Reword the script or retune the cluster prompt, and the row stops
          coming back.
        </p>
        @if (fallbacks.error(); as err) { <p class="error">{{ err }}</p> }
        @if (fallbacks.rows().length) {
          <table>
            <thead>
              <tr><th>script</th><th>voice</th><th>style</th><th>times</th><th>last</th></tr>
            </thead>
            <tbody>
              @for (row of fallbacks.rows(); track row.id) {
                <tr>
                  <td><a class="mono" [routerLink]="['/scripts', row.scriptId]">{{ row.scriptId }}</a></td>
                  <td class="mono">{{ row.voice }}</td>
                  <td class="quiet mono">{{ row.style }}</td>
                  <td>{{ row.count }}</td>
                  <td class="quiet">{{ row.lastAt.slice(0, 16).replace('T', ' ') }}</td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p><span class="ok">Nothing has been refused.</span></p>
        }
      </section>

      <section class="card">
        <h3>Unpublished work</h3>
        <p class="quiet">
          Drafts ahead of published for over {{ staleDays }} days, and scripts
          never published at all.
        </p>
        <p>
          @for (script of report().staleDrafts; track script.id) {
            <a class="chip mono" [routerLink]="['/scripts', script.id]">{{ script.id }} (stale draft)</a>
          }
          @for (script of report().neverPublished; track script.id) {
            <a class="chip mono" [routerLink]="['/scripts', script.id]">{{ script.id }} (never published)</a>
          }
          @if (!report().staleDrafts.length && !report().neverPublished.length) {
            <span class="ok">Nothing waiting.</span>
          }
        </p>
      </section>

      <section class="card">
        <h3>Coverage</h3>
        <table>
          <thead>
            <tr><th>object</th><th>sleep</th><th>stargazing</th><th>tags</th></tr>
          </thead>
          <tbody>
            @for (row of coverage(); track row.object.id) {
              <tr>
                <td class="mono">{{ row.object.id }}</td>
                <td>{{ row.sleep || '—' }}</td>
                <td>{{ row.stargazing || '—' }}</td>
                <td class="quiet">{{ row.tags.join(', ') }}</td>
              </tr>
            }
          </tbody>
        </table>
        <p class="quiet">
          Showing objects with at least one script ({{ coverage().length }} of
          {{ catalogSize() }} catalog objects).
        </p>
      </section>
    }
  `,
  styles: `
    h3 { display: flex; gap: 0.5rem; align-items: baseline; }
    .ok { color: var(--ok); }
    .draft { color: var(--accent); }
    .chip { display: inline-block; border: 1px solid var(--line); border-radius: 999px;
            padding: 0.1rem 0.6rem; margin: 0.15rem;
            font-family: var(--mono); font-size: 0.82rem; }
  `,
})
export class HealthPage {
  protected readonly corpus = inject(CorpusService);
  protected readonly catalog = inject(CatalogObjectsService);
  protected readonly fallbacks = inject(TtsFallbacksService);
  protected readonly staleDays = STALE_DRAFT_DAYS;
  protected readonly catalogSize = computed(() => this.catalog.objects().length);

  protected readonly report = computed(() =>
    computeHealth(this.corpus.scripts(), this.catalog.objects(), new Date()),
  );

  protected readonly coverage = computed(() => {
    const byId = this.catalog.byId();
    const byObject = new Map<string, { sleep: number; stargazing: number; tags: Set<string> }>();
    for (const script of this.corpus.scripts()) {
      if (!script.objectId || script.enabled === false || !script.publishedVersionId) continue;
      const entry = byObject.get(script.objectId) ?? { sleep: 0, stargazing: 0, tags: new Set() };
      if (script.mode === 'sleep' || script.mode === 'any') entry.sleep += 1;
      if (script.mode === 'stargazing' || script.mode === 'any') entry.stargazing += 1;
      for (const tag of script.tags ?? []) entry.tags.add(tag);
      byObject.set(script.objectId, entry);
    }
    return [...byObject.entries()]
      .filter(([id]) => byId.has(id))
      .map(([id, entry]) => ({
        object: byId.get(id)!,
        sleep: entry.sleep,
        stargazing: entry.stargazing,
        tags: [...entry.tags].sort(),
      }))
      .sort((a, b) => a.object.id.localeCompare(b.object.id));
  });

  constructor() {
    this.corpus.subscribe();
    this.catalog.subscribe();
    this.fallbacks.subscribe();
  }
}
