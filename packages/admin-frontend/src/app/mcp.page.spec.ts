import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { OAuthGrantDoc, ScriptHead, TtsRenderDoc, VoiceCluster } from '@nightsky/schema';

import { BackendService } from './backend.service';
import { ClustersService } from './clusters.service';
import { CorpusService } from './corpus.service';
import { McpPage } from './mcp.page';
import { McpService, RenderJobRow } from './mcp.service';

describe('McpPage', () => {
  const sampleGrant: OAuthGrantDoc = {
    id: 'grant-1',
    clientId: 'mcp_1',
    clientName: 'Claude Code',
    uid: 'admin-1',
    email: 'eric@example.com',
    scopes: ['scripts:read', 'scripts:write', 'tts:cache'],
    createdAt: '2026-12-22T12:00:00.000Z',
    lastUsedAt: '2026-12-22T13:00:00.000Z',
    revoked: false,
  };

  const sampleCluster: VoiceCluster = {
    id: 'far-country',
    label: 'Far country',
    description: 'sleep register',
    provider: 'gemini',
    voiceName: 'Charon',
    promptText: 'Low and soft.',
    updatedAt: '2026-12-22T12:00:00.000Z',
    updatedBy: 'admin-1',
  };

  const sampleScript: ScriptHead = {
    id: 'vega__sleep__any__01',
    objectId: 'vega',
    mode: 'sleep',
    kind: 'any',
    variant: '01',
    tags: ['dreamy'],
    lang: 'en-US',
    enabled: true,
    revision: 1,
    text: 'Vega hangs high in Lyra.',
    title: 'Vega',
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: '2026-12-22T12:00:00.000Z',
    createdBy: 'admin-1',
    updatedAt: '2026-12-22T12:00:00.000Z',
    updatedBy: 'admin-1',
  };

  it('lists authorized agents, revokes grants, and queues batch TTS cache jobs', async () => {
    const backend = {
      revokeOAuthGrant: vi.fn(async () => ({ ok: true as const })),
      startRenderJob: vi.fn(async () => ({
        ok: true as const,
        jobId: 'job-42',
        total: 1,
        scriptCount: 1,
        clusterIds: ['far-country'] as const,
      })),
      cacheScriptAudio: vi.fn(),
    };

    const mcpStub = {
      grants: signal<OAuthGrantDoc[]>([sampleGrant]),
      renders: signal<TtsRenderDoc[]>([]),
      jobs: signal<RenderJobRow[]>([]),
      loading: signal(false),
      subscribe: vi.fn(),
    };

    const clustersStub = {
      clusters: signal<VoiceCluster[]>([sampleCluster]),
      loading: signal(false),
      subscribe: vi.fn(),
    };

    const corpusStub = {
      scripts: signal<ScriptHead[]>([sampleScript]),
      loading: signal(false),
      subscribe: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [McpPage],
      providers: [
        { provide: BackendService, useValue: backend },
        { provide: McpService, useValue: mcpStub },
        { provide: ClustersService, useValue: clustersStub },
        { provide: CorpusService, useValue: corpusStub },
      ],
    });

    const fixture = TestBed.createComponent(McpPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Claude Code');
    expect(el.textContent).toContain('/mcp');

    // Revoke the active grant
    const revokeBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Revoke'),
    )!;
    revokeBtn.click();
    await fixture.whenStable();
    expect(backend.revokeOAuthGrant).toHaveBeenCalledWith({ grantId: 'grant-1' });

    // Queue a batch render job
    const startBtn = el.querySelector('button.primary') as HTMLButtonElement;
    startBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(backend.startRenderJob).toHaveBeenCalledWith({
      clusterIds: ['far-country'],
      force: false,
    });
    expect(el.textContent).toContain('job-42');
  });
});
