/**
 * Durable TTS audio caching and batch pre-render pipeline (Issue #7 / PLAN N4).
 *
 * Pre-renders narration scripts into Cloud Storage under
 * `renders/{scriptId}/{textHash}_{voiceKey}.{ext}` and indexes each render in
 * `ttsRenders/{renderDocId}`. `app-backend`'s `synthesize` reads the exact same
 * Storage path, so pre-rendered clips serve immediately without waiting on live
 * Gemini-TTS synthesis.
 *
 * Shared by both the console callables (`cacheScriptAudio`, `startRenderJob`)
 * and the MCP tools (`cache_script_audio`, `start_tts_cache_job`).
 */
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  CacheScriptAudioInput,
  CacheScriptAudioRequest,
  CacheScriptAudioResponse,
  RenderItemResult,
  RenderJobDoc,
  RenderSource,
  StartRenderJobInput,
  StartRenderJobRequest,
  StartRenderJobResponse,
  TtsRenderDoc,
  VoiceCluster,
  VoiceClusterId,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';
import {
  metadataSignature,
  renderCacheCoordinates,
  resolveClusterVoice,
} from './render-cache.js';
import { synthesizePreview } from './tts.js';

/** Fallback daily render cap; config/limits.renderDailyChars overrides. */
export const DEFAULT_RENDER_DAILY_CHARS = 500_000;

export interface RenderOpContext {
  source: 'admin' | 'mcp';
  oauthClientId?: string;
}

const CLUSTER_ORDER: VoiceClusterId[] = ['fieldnote', 'deep-field', 'far-country', 'close'];

async function reserveRenderDailyChars(uid: string, characters: number): Promise<number> {
  const db = getFirestore();
  const day = new Date().toISOString().slice(0, 10);
  const ref = db.collection('adminUsage').doc(uid).collection('days').doc(day);

  return db.runTransaction(async (tx) => {
    const limits = await tx.get(db.collection('config').doc('limits'));
    const cap =
      (limits.data()?.['renderDailyChars'] as number | undefined) ?? DEFAULT_RENDER_DAILY_CHARS;
    const today = (await tx.get(ref)).data();
    const spent = (today?.['renderCharacters'] as number | undefined) ?? 0;
    if (spent + characters > cap) {
      throw new HttpsError(
        'resource-exhausted',
        `Daily render cache cap: ${spent} of ${cap} characters used, ${characters} requested.`,
      );
    }
    tx.set(
      ref,
      {
        renderCharacters: spent + characters,
        renderRequests: ((today?.['renderRequests'] as number | undefined) ?? 0) + 1,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
    return cap - spent - characters;
  });
}

async function remainingRenderDailyChars(uid: string): Promise<number> {
  const db = getFirestore();
  const day = new Date().toISOString().slice(0, 10);
  const [limits, today] = await Promise.all([
    db.collection('config').doc('limits').get(),
    db.collection('adminUsage').doc(uid).collection('days').doc(day).get(),
  ]);
  const cap =
    (limits.data()?.['renderDailyChars'] as number | undefined) ?? DEFAULT_RENDER_DAILY_CHARS;
  const spent = (today.data()?.['renderCharacters'] as number | undefined) ?? 0;
  return Math.max(0, cap - spent);
}

/** Loads the requested clusters, or all configured live (non-vertex) clusters when omitted. */
async function loadTargetClusters(
  requestedIds?: VoiceClusterId[],
): Promise<VoiceCluster[]> {
  const db = getFirestore();
  if (requestedIds && requestedIds.length > 0) {
    const unique = [...new Set(requestedIds)];
    const snaps = await Promise.all(
      unique.map((id) => db.collection('voiceClusters').doc(id).get()),
    );
    const clusters: VoiceCluster[] = [];
    for (let i = 0; i < unique.length; i++) {
      const snap = snaps[i];
      if (!snap.exists) {
        throw new HttpsError(
          'failed-precondition',
          `Voice cluster ${unique[i]} is not configured — run tools/seed_clusters.mjs.`,
        );
      }
      clusters.push(VoiceCluster.parse(snap.data()));
    }
    return clusters;
  }

  const snap = await db.collection('voiceClusters').get();
  const parsed: VoiceCluster[] = [];
  for (const doc of snap.docs) {
    const result = VoiceCluster.safeParse(doc.data());
    if (result.success && result.data.provider !== 'vertex') {
      parsed.push(result.data);
    }
  }
  parsed.sort((a, b) => CLUSTER_ORDER.indexOf(a.id) - CLUSTER_ORDER.indexOf(b.id));
  if (parsed.length === 0) {
    throw new HttpsError(
      'failed-precondition',
      'No live voice clusters are configured — seed voiceClusters/ first.',
    );
  }
  return parsed;
}

interface RenderSingleOutcome {
  result: RenderItemResult;
  remainingChars?: number;
}

/**
 * Renders (or confirms already cached) one `(script, cluster)` pair into Cloud Storage
 * and indexes it in `ttsRenders/`.
 */
async function cacheOneScriptCluster(params: {
  actor: string;
  scriptId: string;
  text: string;
  revision: number;
  cluster: VoiceCluster;
  language: string;
  force: boolean;
  source: RenderSource;
}): Promise<RenderSingleOutcome> {
  const { actor, scriptId, text, revision, cluster, language, force, source } = params;
  const voice = resolveClusterVoice(cluster, language);
  const coords = renderCacheCoordinates(scriptId, text, voice);
  const bucket = getStorage().bucket();
  const file = bucket.file(coords.storagePath);
  const db = getFirestore();

  if (!force) {
    const [exists] = await file.exists();
    if (exists) {
      let bytes = 0;
      try {
        const [meta] = await file.getMetadata();
        bytes = Number(meta?.size ?? 0) || 0;
      } catch {
        bytes = 0;
      }
      // Ensure the Firestore index doc exists even if the file arrived via live write-through.
      const indexRef = db.collection('ttsRenders').doc(coords.renderDocId);
      if (!(await indexRef.get()).exists) {
        const doc: TtsRenderDoc = TtsRenderDoc.parse({
          id: coords.renderDocId,
          scriptId,
          revision,
          clusterId: cluster.id,
          language,
          provider: voice.provider,
          voice: voice.voice,
          ...(coords.model ? { model: coords.model } : {}),
          textHash: coords.textHash,
          voiceKey: coords.voiceKey,
          storagePath: coords.storagePath,
          contentType: coords.contentType,
          bytes,
          characters: text.length,
          renderedAt: new Date().toISOString(),
          renderedBy: actor,
          source,
        });
        await indexRef.set(doc);
      }
      return {
        result: {
          scriptId,
          clusterId: cluster.id,
          status: 'skipped',
          storagePath: coords.storagePath,
          bytes,
        },
      };
    }
  }

  const remainingChars = await reserveRenderDailyChars(actor, text.length);
  const audioBase64 = await synthesizePreview(text, voice);
  const audioBuffer = Buffer.from(audioBase64, 'base64');
  const now = new Date().toISOString();

  await file.save(audioBuffer, {
    contentType: coords.contentType,
    resumable: false,
    metadata: {
      metadata: {
        scriptId,
        revision: String(revision),
        signature: JSON.stringify(metadataSignature(voice)),
        renderedAt: now,
        source,
      },
    },
  });

  const renderDoc: TtsRenderDoc = TtsRenderDoc.parse({
    id: coords.renderDocId,
    scriptId,
    revision,
    clusterId: cluster.id,
    language,
    provider: voice.provider,
    voice: voice.voice,
    ...(coords.model ? { model: coords.model } : {}),
    textHash: coords.textHash,
    voiceKey: coords.voiceKey,
    storagePath: coords.storagePath,
    contentType: coords.contentType,
    bytes: audioBuffer.length,
    characters: text.length,
    renderedAt: now,
    renderedBy: actor,
    source,
  });
  await db.collection('ttsRenders').doc(coords.renderDocId).set(renderDoc);

  return {
    result: {
      scriptId,
      clusterId: cluster.id,
      status: 'cached',
      storagePath: coords.storagePath,
      bytes: audioBuffer.length,
    },
    remainingChars,
  };
}

export async function cacheScriptAudioOp(
  actor: string,
  payload: CacheScriptAudioInput,
  ctx: RenderOpContext,
): Promise<CacheScriptAudioResponse> {
  const db = getFirestore();
  const snap = await db.collection('scripts').doc(payload.scriptId).get();
  if (!snap.exists) {
    throw new HttpsError('not-found', `No script called ${payload.scriptId}.`);
  }
  const data = snap.data()!;
  const text = data['text'];
  if (typeof text !== 'string' || !text.trim()) {
    throw new HttpsError('failed-precondition', `Script ${payload.scriptId} has no text.`);
  }
  const revision = typeof data['revision'] === 'number' ? data['revision'] : 1;
  const clusters = await loadTargetClusters(payload.clusterIds);

  const results: RenderItemResult[] = [];
  let remaining: number | undefined;

  for (const cluster of clusters) {
    try {
      const outcome = await cacheOneScriptCluster({
        actor,
        scriptId: payload.scriptId,
        text,
        revision,
        cluster,
        language: payload.language,
        force: payload.force,
        source: ctx.source,
      });
      results.push(outcome.result);
      if (outcome.remainingChars !== undefined) {
        remaining = outcome.remainingChars;
      }
    } catch (error) {
      results.push({
        scriptId: payload.scriptId,
        clusterId: cluster.id,
        status: 'failed',
        error: error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
      });
    }
  }

  const remainingDailyChars = remaining ?? (await remainingRenderDailyChars(actor));

  await writeAudit({
    actorUid: actor,
    action: 'tts.cache',
    target: payload.scriptId,
    after: {
      language: payload.language,
      force: payload.force,
      clusterIds: clusters.map((c) => c.id),
      cached: results.filter((r) => r.status === 'cached').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      failed: results.filter((r) => r.status === 'failed').length,
      source: ctx.source,
      ...(ctx.oauthClientId ? { oauthClientId: ctx.oauthClientId } : {}),
    },
  });

  return {
    ok: true,
    scriptId: payload.scriptId,
    revision,
    results,
    remainingDailyChars,
  };
}

export async function startRenderJobOp(
  actor: string,
  payload: StartRenderJobInput,
  ctx: RenderOpContext,
): Promise<StartRenderJobResponse> {
  const db = getFirestore();
  const clusters = await loadTargetClusters(payload.clusterIds);
  const clusterIds = clusters.map((c) => c.id);

  let scriptIds: string[];
  if (payload.scriptIds && payload.scriptIds.length > 0) {
    scriptIds = [...new Set(payload.scriptIds)];
  } else {
    const snap = await db
      .collection('scripts')
      .where('lang', '==', payload.language)
      .where('enabled', '==', true)
      .get();
    scriptIds = snap.docs
      .filter((doc) => {
        const d = doc.data();
        return typeof d['text'] === 'string' && d['text'].trim().length > 0;
      })
      .map((doc) => doc.id)
      .sort()
      .slice(0, payload.limit);
  }

  if (scriptIds.length === 0) {
    throw new HttpsError(
      'failed-precondition',
      `No enabled scripts found for language ${payload.language}.`,
    );
  }

  const total = scriptIds.length * clusterIds.length;
  const now = new Date().toISOString();
  const job: RenderJobDoc = RenderJobDoc.parse({
    status: 'queued',
    scriptIds,
    clusterIds,
    language: payload.language,
    force: payload.force,
    total,
    completed: 0,
    cached: 0,
    skipped: 0,
    failed: 0,
    results: [],
    createdAt: now,
    createdBy: actor,
    source: ctx.source,
  });

  const ref = await db.collection('renderJobs').add(job);

  await writeAudit({
    actorUid: actor,
    action: 'tts.startRenderJob',
    target: ref.id,
    after: {
      scriptCount: scriptIds.length,
      clusterIds,
      total,
      language: payload.language,
      force: payload.force,
      source: ctx.source,
      ...(ctx.oauthClientId ? { oauthClientId: ctx.oauthClientId } : {}),
    },
  });

  return {
    ok: true,
    jobId: ref.id,
    total,
    scriptCount: scriptIds.length,
    clusterIds,
  };
}

/** Cache coverage for a single script across all configured clusters. */
export async function getScriptCacheStatus(scriptId: string, language = 'en-US') {
  const db = getFirestore();
  const [scriptSnap, clustersSnap] = await Promise.all([
    db.collection('scripts').doc(scriptId).get(),
    db.collection('voiceClusters').get(),
  ]);
  if (!scriptSnap.exists) {
    throw new HttpsError('not-found', `No script called ${scriptId}.`);
  }
  const data = scriptSnap.data()!;
  const text = String(data['text'] ?? '');
  const revision = typeof data['revision'] === 'number' ? data['revision'] : 1;

  const clusters = clustersSnap.docs
    .map((d) => VoiceCluster.safeParse(d.data()))
    .filter((r): r is { success: true; data: VoiceCluster } => r.success)
    .map((r) => r.data)
    .sort((a, b) => CLUSTER_ORDER.indexOf(a.id) - CLUSTER_ORDER.indexOf(b.id));

  const entries = await Promise.all(
    clusters.map(async (cluster) => {
      const voice = resolveClusterVoice(cluster, language);
      const coords = renderCacheCoordinates(scriptId, text, voice);
      const renderSnap = await db.collection('ttsRenders').doc(coords.renderDocId).get();
      const renderDoc = renderSnap.exists ? renderSnap.data() : null;
      return {
        clusterId: cluster.id,
        provider: cluster.provider,
        voiceName: cluster.voiceName,
        voiceKey: coords.voiceKey,
        storagePath: coords.storagePath,
        cached: renderSnap.exists,
        renderedAt: (renderDoc?.['renderedAt'] as string | undefined) ?? null,
        bytes: (renderDoc?.['bytes'] as number | undefined) ?? null,
      };
    }),
  );

  return {
    scriptId,
    revision,
    language,
    hasUnpublishedDraft:
      typeof data['draftVersionId'] === 'string' &&
      data['draftVersionId'] !== data['publishedVersionId'],
    clusters: entries,
  };
}

/** High-level cache coverage summary across enabled scripts and live clusters. */
export async function getCorpusCacheSummary(language = 'en-US') {
  const db = getFirestore();
  const [scriptsSnap, clustersSnap, rendersSnap, jobsSnap] = await Promise.all([
    db.collection('scripts').where('lang', '==', language).where('enabled', '==', true).get(),
    db.collection('voiceClusters').get(),
    db.collection('ttsRenders').get(),
    db.collection('renderJobs').orderBy('createdAt', 'desc').limit(10).get(),
  ]);

  const clusters = clustersSnap.docs
    .map((d) => VoiceCluster.safeParse(d.data()))
    .filter((r): r is { success: true; data: VoiceCluster } => r.success && r.data.provider !== 'vertex')
    .map((r) => r.data)
    .sort((a, b) => CLUSTER_ORDER.indexOf(a.id) - CLUSTER_ORDER.indexOf(b.id));

  const indexedIds = new Set(rendersSnap.docs.map((d) => d.id));
  let totalPairs = 0;
  let cachedPairs = 0;
  const missingSample: Array<{ scriptId: string; clusterId: VoiceClusterId }> = [];

  for (const doc of scriptsSnap.docs) {
    const text = doc.data()['text'];
    if (typeof text !== 'string' || !text.trim()) continue;
    for (const cluster of clusters) {
      totalPairs++;
      const voice = resolveClusterVoice(cluster, language);
      const coords = renderCacheCoordinates(doc.id, text, voice);
      if (indexedIds.has(coords.renderDocId)) {
        cachedPairs++;
      } else if (missingSample.length < 25) {
        missingSample.push({ scriptId: doc.id, clusterId: cluster.id });
      }
    }
  }

  return {
    language,
    enabledScripts: scriptsSnap.size,
    liveClusters: clusters.map((c) => c.id),
    totalPairs,
    cachedPairs,
    missingPairs: totalPairs - cachedPairs,
    missingSample,
    recentJobs: jobsSnap.docs.map((d) => {
      const j = d.data();
      return {
        jobId: d.id,
        status: j['status'],
        total: j['total'],
        completed: j['completed'],
        cached: j['cached'],
        skipped: j['skipped'],
        failed: j['failed'],
        source: j['source'],
        createdAt: j['createdAt'],
        finishedAt: j['finishedAt'] ?? null,
      };
    }),
  };
}

export const cacheScriptAudio = onCall({ timeoutSeconds: 120 }, async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(CacheScriptAudioRequest, request.data);
  await requireLiveGrant(actor);
  return cacheScriptAudioOp(actor, payload, { source: 'admin' });
});

export const startRenderJob = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(StartRenderJobRequest, request.data);
  await requireLiveGrant(actor);
  return startRenderJobOp(actor, payload, { source: 'admin' });
});

/**
 * Executes a queued `renderJobs/{jobId}` batch. Only `startRenderJob` (and the
 * `start_tts_cache_job` MCP tool) can create docs in `renderJobs/`; client
 * writes are denied by firestore.rules.
 */
export const renderJobWorker = onDocumentCreated(
  { document: 'renderJobs/{jobId}', timeoutSeconds: 540 },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const parsed = RenderJobDoc.safeParse(snapshot.data());
    if (!parsed.success || parsed.data.status !== 'queued') return;

    const job = parsed.data;
    const ref = snapshot.ref;
    const db = getFirestore();

    await ref.update({ status: 'running', startedAt: new Date().toISOString() });

    let completed = 0;
    let cached = 0;
    let skipped = 0;
    let failed = 0;
    const results: RenderItemResult[] = [];

    try {
      const clusters = await loadTargetClusters(job.clusterIds);
      for (const scriptId of job.scriptIds) {
        const scriptSnap = await db.collection('scripts').doc(scriptId).get();
        const data = scriptSnap.data();
        const text = data?.['text'];
        const revision = typeof data?.['revision'] === 'number' ? data['revision'] : 1;

        for (const cluster of clusters) {
          let itemResult: RenderItemResult;
          if (!scriptSnap.exists || typeof text !== 'string' || !text.trim()) {
            itemResult = {
              scriptId,
              clusterId: cluster.id,
              status: 'failed',
              error: `Script ${scriptId} not found or empty.`,
            };
          } else {
            try {
              const outcome = await cacheOneScriptCluster({
                actor: job.createdBy,
                scriptId,
                text,
                revision,
                cluster,
                language: job.language,
                force: job.force,
                source: 'batch',
              });
              itemResult = outcome.result;
            } catch (error) {
              itemResult = {
                scriptId,
                clusterId: cluster.id,
                status: 'failed',
                error:
                  error instanceof Error
                    ? error.message.slice(0, 1000)
                    : String(error).slice(0, 1000),
              };
            }
          }

          completed++;
          if (itemResult.status === 'cached') cached++;
          else if (itemResult.status === 'skipped') skipped++;
          else failed++;

          // Cap stored per-item rows so very large batch jobs stay well under Firestore's 1 MiB doc limit.
          if (results.length < 500) {
            results.push(itemResult);
          }

          await ref.update({ completed, cached, skipped, failed, results });
        }
      }

      await ref.update({
        status: 'done',
        completed,
        cached,
        skipped,
        failed,
        results,
        finishedAt: new Date().toISOString(),
      });
    } catch (error) {
      await ref.update({
        status: 'failed',
        completed,
        cached,
        skipped,
        failed,
        results,
        finishedAt: new Date().toISOString(),
        error:
          error instanceof Error ? error.message.slice(0, 2000) : String(error).slice(0, 2000),
      });
    }
  },
);
