import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { RenderItemResult, VoiceClusterId } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { ClustersService } from './clusters.service';
import { CorpusService } from './corpus.service';
import { McpService } from './mcp.service';

const CLUSTER_ORDER: VoiceClusterId[] = ['fieldnote', 'deep-field', 'far-country', 'close'];

/**
 * MCP & TTS Cache management console (`/mcp-console`).
 *
 * Route path is deliberately `/mcp-console` rather than `/mcp` so refreshing
 * the browser loads the Angular SPA instead of hitting the `/mcp` Firebase
 * Hosting rewrite to `mcpServer`.
 */
@Component({
  selector: 'app-mcp-page',
  imports: [FormsModule],
  template: `
    <h2>MCP &amp; TTS Audio Cache</h2>
    <p class="quiet">
      Connect an OAuth 2.1 MCP client (Claude, Cursor, etc.) to edit narration scripts
      and trigger durable Cloud Storage TTS caching. Every tool call runs behind an
      admin-approved OAuth grant and live revocation check.
    </p>

    <section class="card">
      <h3>MCP Endpoint</h3>
      <div class="endpoint-row">
        <code class="endpoint">{{ mcpUrl }}</code>
        <button (click)="copyUrl()">{{ copied() ? 'Copied' : 'Copy URL' }}</button>
      </div>
      <p class="quiet">
        Supports Streamable HTTP with automatic OAuth 2.1 discovery
        (<code>/.well-known/oauth-protected-resource</code>, Dynamic Client Registration, PKCE S256).
        Scopes: <code>scripts:read</code>, <code>scripts:write</code>, <code>tts:cache</code>.
      </p>
    </section>

    <section class="card">
      <h3>Authorized Agents</h3>
      @if (mcp.loading()) {
        <p class="quiet">Loading OAuth grants…</p>
      } @else if (mcp.grants().length === 0) {
        <p class="quiet">
          No AI agents have been authorized yet. Point an MCP client at the endpoint above
          to start an OAuth sign-in flow.
        </p>
      } @else {
        <table>
          <thead>
            <tr>
              <th>Client</th>
              <th>Admin</th>
              <th>Scopes</th>
              <th>Last used</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (grant of mcp.grants(); track grant.id) {
              <tr>
                <td>
                  <strong>{{ grant.clientName }}</strong>
                  <div class="quiet mono small">{{ grant.clientId }}</div>
                </td>
                <td class="mono small">{{ grant.email ?? grant.uid }}</td>
                <td class="mono small">{{ grant.scopes.join(', ') }}</td>
                <td class="mono small">{{ formatTime(grant.lastUsedAt ?? grant.createdAt) }}</td>
                <td>
                  @if (grant.revoked) {
                    <span class="error mono">revoked</span>
                  } @else {
                    <span class="ok mono">active</span>
                  }
                </td>
                <td>
                  @if (!grant.revoked) {
                    <button (click)="revoke(grant.id)" [disabled]="busyGrantId() === grant.id">
                      Revoke
                    </button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      }
      @if (grantError()) {
        <p class="error">{{ grantError() }}</p>
      }
    </section>

    <section class="card">
      <h3>TTS Audio Cache</h3>
      <p class="quiet">
        Durable Cloud Storage renders (<code>renders/…</code>) served directly by
        <code>synthesize</code> before falling back to live Cloud TTS.
        Indexed renders: <strong>{{ mcp.renders().length }}</strong> ·
        Enabled scripts: <strong>{{ enabledScripts().length }}</strong> ·
        Live clusters: <strong>{{ liveClusters().length }}</strong>
      </p>

      <div class="controls">
        <div class="field">
          <span class="eyebrow">Voice clusters</span>
          <div class="cluster-checks">
            @for (cluster of liveClusters(); track cluster.id) {
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="selectedClusters().includes(cluster.id)"
                  (change)="toggleCluster(cluster.id)"
                />
                <span>{{ cluster.label }} <span class="quiet mono">({{ cluster.id }})</span></span>
              </label>
            } @empty {
              <span class="quiet">No live voice clusters seeded.</span>
            }
          </div>
        </div>

        <label class="field">
          <span class="eyebrow">Target</span>
          <select name="targetScript" [ngModel]="targetScriptId()" (ngModelChange)="targetScriptId.set($event)">
            <option value="__all__">All enabled scripts (batch job)</option>
            @for (script of sortedScripts(); track script.id) {
              <option [value]="script.id">{{ script.id }} — {{ script.title }}</option>
            }
          </select>
        </label>

        <label class="check">
          <input type="checkbox" [checked]="forceRender()" (change)="forceRender.set(!forceRender())" />
          <span>Force re-render even if already cached</span>
        </label>

        <div class="actions">
          <button
            class="primary"
            (click)="triggerCache()"
            [disabled]="cacheBusy() || selectedClusters().length === 0"
          >
            {{ targetScriptId() === '__all__' ? 'Start batch cache job' : 'Cache script audio' }}
          </button>
        </div>
      </div>

      @if (cacheMessage()) {
        <p class="ok">{{ cacheMessage() }}</p>
      }
      @if (cacheError()) {
        <p class="error">{{ cacheError() }}</p>
      }
      @if (lastResults().length > 0) {
        <ul class="results mono small">
          @for (r of lastResults(); track r.scriptId + ':' + r.clusterId) {
            <li>
              {{ r.scriptId }} · {{ r.clusterId }} →
              <span [class.ok]="r.status === 'cached'" [class.error]="r.status === 'failed'">
                {{ r.status }}
              </span>
              @if (r.bytes) { ({{ r.bytes }} B) }
              @if (r.error) { — {{ r.error }} }
            </li>
          }
        </ul>
      }

      @if (mcp.jobs().length > 0) {
        <h4 class="subhead">Recent batch cache jobs</h4>
        <table>
          <thead>
            <tr>
              <th>Job</th>
              <th>Source</th>
              <th>Status</th>
              <th>Progress</th>
              <th>Cached / Skipped / Failed</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            @for (job of mcp.jobs(); track job.id) {
              <tr>
                <td class="mono small">{{ job.id }}</td>
                <td class="mono small">{{ job.source }}</td>
                <td class="mono small">
                  <span [class.ok]="job.status === 'done'" [class.error]="job.status === 'failed'">
                    {{ job.status }}
                  </span>
                </td>
                <td class="mono small">{{ job.completed }} / {{ job.total }}</td>
                <td class="mono small">{{ job.cached }} / {{ job.skipped }} / {{ job.failed }}</td>
                <td class="mono small">{{ formatTime(job.createdAt) }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
    </section>
  `,
  styles: `
    .endpoint-row { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; margin: 0.5rem 0; }
    .endpoint { padding: 0.45rem 0.75rem; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; }
    .small { font-size: 0.8rem; }
    .controls { display: grid; gap: 0.85rem; margin: 1rem 0; }
    .field { display: grid; gap: 0.3rem; max-width: 36rem; }
    .eyebrow { font: 500 0.72rem/1 var(--mono); text-transform: uppercase; letter-spacing: 0.08em; color: var(--quiet); }
    .cluster-checks { display: flex; gap: 1rem; flex-wrap: wrap; }
    .check { display: inline-flex; gap: 0.45rem; align-items: center; cursor: pointer; }
    .actions { display: flex; gap: 0.75rem; }
    .results { list-style: none; padding: 0; margin: 0.5rem 0 0; display: grid; gap: 0.25rem; }
    .subhead { margin: 1.25rem 0 0.5rem; font-size: 0.95rem; }
  `,
})
export class McpPage {
  protected readonly mcp = inject(McpService);
  private readonly clusters = inject(ClustersService);
  private readonly corpus = inject(CorpusService);
  private readonly backend = inject(BackendService);

  protected readonly mcpUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp';

  protected readonly copied = signal(false);
  protected readonly busyGrantId = signal<string | null>(null);
  protected readonly grantError = signal<string | null>(null);

  protected readonly targetScriptId = signal<string>('__all__');
  protected readonly forceRender = signal(false);
  protected readonly deselectedClusters = signal<Set<VoiceClusterId>>(new Set());
  protected readonly cacheBusy = signal(false);
  protected readonly cacheMessage = signal<string | null>(null);
  protected readonly cacheError = signal<string | null>(null);
  protected readonly lastResults = signal<RenderItemResult[]>([]);

  protected readonly liveClusters = computed(() =>
    [...this.clusters.clusters()]
      .filter((c) => c.provider !== 'vertex')
      .sort((a, b) => CLUSTER_ORDER.indexOf(a.id) - CLUSTER_ORDER.indexOf(b.id)),
  );

  protected readonly selectedClusters = computed<VoiceClusterId[]>(() => {
    const deselected = this.deselectedClusters();
    return this.liveClusters()
      .map((c) => c.id)
      .filter((id) => !deselected.has(id));
  });

  protected readonly enabledScripts = computed(() =>
    this.corpus.scripts().filter((s) => s.enabled),
  );

  protected readonly sortedScripts = computed(() =>
    [...this.corpus.scripts()].sort((a, b) => a.id.localeCompare(b.id)),
  );

  constructor() {
    this.mcp.subscribe();
    this.clusters.subscribe();
    this.corpus.subscribe();
  }

  protected async copyUrl(): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(this.mcpUrl);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    }
  }

  protected toggleCluster(id: VoiceClusterId): void {
    const next = new Set(this.deselectedClusters());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.deselectedClusters.set(next);
  }

  protected async revoke(grantId: string): Promise<void> {
    this.busyGrantId.set(grantId);
    this.grantError.set(null);
    try {
      await this.backend.revokeOAuthGrant({ grantId });
    } catch (err) {
      this.grantError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.busyGrantId.set(null);
    }
  }

  protected async triggerCache(): Promise<void> {
    const clusterIds = this.selectedClusters();
    if (clusterIds.length === 0) return;

    this.cacheBusy.set(true);
    this.cacheMessage.set(null);
    this.cacheError.set(null);
    this.lastResults.set([]);

    try {
      const target = this.targetScriptId();
      if (target === '__all__') {
        const res = await this.backend.startRenderJob({
          clusterIds,
          force: this.forceRender(),
        });
        this.cacheMessage.set(
          `Queued batch render job ${res.jobId} (${res.scriptCount} scripts × ${res.clusterIds.length} clusters = ${res.total} clips).`,
        );
      } else {
        const res = await this.backend.cacheScriptAudio({
          scriptId: target,
          clusterIds,
          force: this.forceRender(),
        });
        this.lastResults.set(res.results);
        const cached = res.results.filter((r) => r.status === 'cached').length;
        const skipped = res.results.filter((r) => r.status === 'skipped').length;
        const failed = res.results.filter((r) => r.status === 'failed').length;
        this.cacheMessage.set(
          `${res.scriptId} (rev ${res.revision}): ${cached} cached, ${skipped} skipped, ${failed} failed.`,
        );
      }
    } catch (err) {
      this.cacheError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.cacheBusy.set(false);
    }
  }

  protected formatTime(iso: string | undefined): string {
    if (!iso) return '—';
    return iso.slice(0, 16).replace('T', ' ');
  }
}
