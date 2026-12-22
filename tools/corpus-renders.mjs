#!/usr/bin/env node
/**
 * Strange Seas TTS cache inspection & batch pre-render CLI (direct Firestore).
 *
 * Strictly separated from scriptwriting (`tools/corpus-scripts.mjs`): this tool
 * inspects durable Cloud Storage TTS cache coverage in `ttsRenders/` and queues
 * asynchronous `renderJobs/{jobId}` documents that wake up the live
 * `renderJobWorker` Cloud Function in Firebase.
 *
 * Usage:
 *   node tools/corpus-renders.mjs summary [--lang en-US] [--emulator]
 *   node tools/corpus-renders.mjs status <scriptId> [--lang en-US]
 *   node tools/corpus-renders.mjs queue (--scripts id1,id2 | --missing [--limit N]) [--clusters c1,c2] [--lang en-US] [--force] [--dry-run]
 *   node tools/corpus-renders.mjs job <jobId>
 */
import {
  Language,
  RenderJobDoc,
  ScriptId,
  StartRenderJobRequest,
  VoiceCluster,
} from '@nightsky/schema';

import {
  CLUSTER_ORDER,
  initFirestore,
  parseArgs,
  printJson,
  renderCacheCoordinates,
  resolveActor,
  resolveClusterVoice,
  writeAudit,
} from './lib/firestore-cli.mjs';

const VALUE_FLAGS = new Set([
  'project',
  'actor',
  'lang',
  'scripts',
  'clusters',
  'limit',
]);

const BOOLEAN_FLAGS = new Set([
  'emulator',
  'help',
  'missing',
  'force',
  'dry-run',
]);

async function loadTargetClusters(db, requestedIds) {
  if (requestedIds && requestedIds.length > 0) {
    const unique = [...new Set(requestedIds)];
    const snaps = await Promise.all(
      unique.map((id) => db.collection('voiceClusters').doc(id).get()),
    );
    const clusters = [];
    for (let i = 0; i < unique.length; i++) {
      const snap = snaps[i];
      if (!snap.exists) {
        throw new Error(
          `Voice cluster "${unique[i]}" is not configured — run tools/seed_clusters.mjs.`,
        );
      }
      clusters.push(VoiceCluster.parse(snap.data()));
    }
    return clusters;
  }

  const snap = await db.collection('voiceClusters').get();
  const parsed = [];
  for (const doc of snap.docs) {
    const result = VoiceCluster.safeParse(doc.data());
    if (result.success && result.data.provider !== 'vertex') {
      parsed.push(result.data);
    }
  }
  parsed.sort((a, b) => CLUSTER_ORDER.indexOf(a.id) - CLUSTER_ORDER.indexOf(b.id));
  if (parsed.length === 0) {
    throw new Error('No live voice clusters are configured — seed voiceClusters/ first.');
  }
  return parsed;
}

async function cmdSummary(ctx, flags) {
  const language = Language.parse(flags.lang ? String(flags.lang) : 'en-US');
  const [scriptsSnap, clusters, rendersSnap, jobsSnap] = await Promise.all([
    ctx.db.collection('scripts').where('lang', '==', language).where('enabled', '==', true).get(),
    loadTargetClusters(ctx.db),
    ctx.db.collection('ttsRenders').get(),
    ctx.db.collection('renderJobs').orderBy('createdAt', 'desc').limit(10).get(),
  ]);

  const indexedIds = new Set(rendersSnap.docs.map((d) => d.id));
  let totalPairs = 0;
  let cachedPairs = 0;
  let missingChars = 0;
  const missingSample = [];

  for (const doc of scriptsSnap.docs) {
    const data = doc.data();
    const text = data.text;
    if (typeof text !== 'string' || !text.trim()) continue;
    for (const cluster of clusters) {
      totalPairs++;
      const voice = resolveClusterVoice(cluster, language);
      const coords = renderCacheCoordinates(doc.id, text, voice, ctx.isEmulator);
      if (indexedIds.has(coords.renderDocId)) {
        cachedPairs++;
      } else {
        missingChars += text.length;
        if (missingSample.length < 25) {
          missingSample.push({ scriptId: doc.id, clusterId: cluster.id });
        }
      }
    }
  }

  printJson({
    language,
    enabledScripts: scriptsSnap.size,
    liveClusters: clusters.map((c) => c.id),
    totalPairs,
    cachedPairs,
    missingPairs: totalPairs - cachedPairs,
    estimatedMissingChars: missingChars,
    missingSample,
    recentJobs: jobsSnap.docs.map((d) => {
      const j = d.data();
      return {
        jobId: d.id,
        status: j.status,
        total: j.total,
        completed: j.completed,
        cached: j.cached,
        skipped: j.skipped,
        failed: j.failed,
        source: j.source,
        createdAt: j.createdAt,
        finishedAt: j.finishedAt ?? null,
      };
    }),
  });
}

async function cmdStatus(ctx, positionals, flags) {
  const scriptId = ScriptId.parse(positionals[0]);
  const language = Language.parse(flags.lang ? String(flags.lang) : 'en-US');

  const [scriptSnap, clusters] = await Promise.all([
    ctx.db.collection('scripts').doc(scriptId).get(),
    loadTargetClusters(ctx.db),
  ]);
  if (!scriptSnap.exists) {
    throw new Error(`Script not found: ${scriptId}`);
  }
  const data = scriptSnap.data();
  const text = typeof data.text === 'string' ? data.text : '';

  const entries = await Promise.all(
    clusters.map(async (cluster) => {
      const voice = resolveClusterVoice(cluster, language);
      const coords = renderCacheCoordinates(scriptId, text, voice, ctx.isEmulator);
      const renderSnap = await ctx.db.collection('ttsRenders').doc(coords.renderDocId).get();
      if (!renderSnap.exists) {
        return {
          clusterId: cluster.id,
          voice: voice.voice,
          provider: voice.provider,
          cached: false,
          storagePath: coords.storagePath,
        };
      }
      const r = renderSnap.data();
      return {
        clusterId: cluster.id,
        voice: voice.voice,
        provider: voice.provider,
        cached: true,
        storagePath: r.storagePath,
        bytes: r.bytes,
        renderedAt: r.renderedAt,
        source: r.source,
      };
    }),
  );

  printJson({
    scriptId,
    revision: typeof data.revision === 'number' ? data.revision : 1,
    published: data.publishedVersionId != null,
    enabled: Boolean(data.enabled),
    language,
    hasUnpublishedDraft:
      typeof data.draftVersionId === 'string' && data.draftVersionId !== data.publishedVersionId,
    clusters: entries,
  });
}

async function cmdQueue(ctx, flags) {
  const language = Language.parse(flags.lang ? String(flags.lang) : 'en-US');
  const force = Boolean(flags.force);
  const dryRun = Boolean(flags['dry-run']);

  const hasExplicit = Boolean(flags.scripts);
  const useMissing = Boolean(flags.missing);
  if (hasExplicit === useMissing) {
    throw new Error('Specify either --scripts id1,id2,... or --missing.');
  }

  const requestedClusters = flags.clusters
    ? String(flags.clusters)
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
    : undefined;

  const limit = flags.limit !== undefined ? Number(flags.limit) : 100;
  const parsedReq = StartRenderJobRequest.parse({
    ...(hasExplicit
      ? {
          scriptIds: String(flags.scripts)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : {}),
    ...(requestedClusters ? { clusterIds: requestedClusters } : {}),
    language,
    force,
    limit,
  });

  const clusters = await loadTargetClusters(ctx.db, parsedReq.clusterIds);
  const rendersSnap = await ctx.db.collection('ttsRenders').get();
  const indexedIds = new Set(rendersSnap.docs.map((d) => d.id));

  let targetDocs = [];
  if (parsedReq.scriptIds) {
    const unique = [...new Set(parsedReq.scriptIds)];
    const snaps = await Promise.all(
      unique.map((id) => ctx.db.collection('scripts').doc(id).get()),
    );
    for (let i = 0; i < unique.length; i++) {
      const snap = snaps[i];
      if (!snap.exists) {
        throw new Error(`Script not found: ${unique[i]}`);
      }
      const data = snap.data();
      // renderJobWorker always synthesizes `head.text`, which only receives
      // revised words upon publish (save-draft leaves head.text untouched).
      // Rejecting unpublished scripts avoids silently caching stale v1 text.
      if (data.publishedVersionId == null) {
        throw new Error(
          `Script "${unique[i]}" is unpublished. Publish it first (or audition drafts in the admin console).`,
        );
      }
      if (typeof data.text !== 'string' || !data.text.trim()) {
        throw new Error(`Script "${unique[i]}" has empty text.`);
      }
      targetDocs.push(snap);
    }
  } else {
    const snap = await ctx.db
      .collection('scripts')
      .where('lang', '==', language)
      .where('enabled', '==', true)
      .get();
    for (const doc of snap.docs) {
      const data = doc.data();
      if (data.publishedVersionId == null) continue;
      const text = data.text;
      if (typeof text !== 'string' || !text.trim()) continue;
      const needsRender =
        force ||
        clusters.some((cluster) => {
          const voice = resolveClusterVoice(cluster, language);
          const coords = renderCacheCoordinates(doc.id, text, voice, ctx.isEmulator);
          return !indexedIds.has(coords.renderDocId);
        });
      if (needsRender) {
        targetDocs.push(doc);
      }
    }
    targetDocs.sort((a, b) => a.id.localeCompare(b.id));
    targetDocs = targetDocs.slice(0, parsedReq.limit);
  }

  if (targetDocs.length === 0) {
    printJson({
      ok: true,
      dryRun,
      message: 'No matching scripts require rendering.',
      scriptCount: 0,
      clusterIds: clusters.map((c) => c.id),
      totalPairs: 0,
    });
    return;
  }

  let uncachedPairs = 0;
  let estimatedCharsToSynthesize = 0;
  for (const doc of targetDocs) {
    const text = doc.data().text;
    for (const cluster of clusters) {
      const voice = resolveClusterVoice(cluster, language);
      const coords = renderCacheCoordinates(doc.id, text, voice, ctx.isEmulator);
      if (force || !indexedIds.has(coords.renderDocId)) {
        uncachedPairs++;
        estimatedCharsToSynthesize += text.length;
      }
    }
  }

  const scriptIds = targetDocs.map((d) => d.id);
  const clusterIds = clusters.map((c) => c.id);
  const total = scriptIds.length * clusterIds.length;

  if (dryRun) {
    printJson({
      ok: true,
      dryRun: true,
      scriptCount: scriptIds.length,
      scriptIds,
      clusterIds,
      totalPairs: total,
      uncachedPairs,
      estimatedCharsToSynthesize,
      force,
      language,
    });
    return;
  }

  const actor = resolveActor(flags);
  const jobDoc = RenderJobDoc.parse({
    status: 'queued',
    scriptIds,
    clusterIds,
    language,
    force,
    total,
    completed: 0,
    cached: 0,
    skipped: 0,
    failed: 0,
    results: [],
    createdAt: new Date().toISOString(),
    createdBy: actor,
    source: 'admin',
  });

  const jobRef = await ctx.db.collection('renderJobs').add(jobDoc);

  await writeAudit(ctx.db, {
    actorUid: actor,
    action: 'tts.startRenderJob',
    target: jobRef.id,
    after: {
      scriptCount: scriptIds.length,
      clusterIds,
      total,
      force,
      via: 'firestore-cli',
    },
  });

  printJson({
    ok: true,
    jobId: jobRef.id,
    status: 'queued',
    scriptCount: scriptIds.length,
    clusterIds,
    totalPairs: total,
    uncachedPairs,
    estimatedCharsToSynthesize,
  });
}

async function cmdJob(ctx, positionals) {
  const jobId = positionals[0];
  if (!jobId) throw new Error('Usage: job <jobId>');
  const snap = await ctx.db.collection('renderJobs').doc(jobId).get();
  if (!snap.exists) {
    throw new Error(`Render job not found: ${jobId}`);
  }
  const j = snap.data();
  printJson({
    jobId: snap.id,
    status: j.status,
    language: j.language,
    force: j.force,
    clusterIds: j.clusterIds,
    total: j.total,
    completed: j.completed,
    cached: j.cached,
    skipped: j.skipped,
    failed: j.failed,
    createdAt: j.createdAt,
    startedAt: j.startedAt ?? null,
    finishedAt: j.finishedAt ?? null,
    error: j.error ?? null,
    failedItems: Array.isArray(j.results) ? j.results.filter((r) => r.status === 'failed') : [],
  });
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2), {
    valueFlags: VALUE_FLAGS,
    booleanFlags: BOOLEAN_FLAGS,
  });
  const [command, ...rest] = positionals;

  if (!command || flags.help) {
    console.error(
      [
        'Usage: node tools/corpus-renders.mjs <command> [args] [flags]',
        '',
        'Commands (TTS audio cache & prerendering only — separate from scriptwriting):',
        '  summary [--lang en-US]',
        '  status <scriptId> [--lang en-US]',
        '  queue (--scripts id1,id2 | --missing [--limit N]) [--clusters c1,c2] [--lang en-US] [--force] [--dry-run]',
        '  job <jobId>',
      ].join('\n'),
    );
    process.exit(command ? 0 : 1);
  }

  const ctx = initFirestore(flags);

  try {
    switch (command) {
      case 'summary':
        await cmdSummary(ctx, flags);
        break;
      case 'status':
        await cmdStatus(ctx, rest, flags);
        break;
      case 'queue':
        await cmdQueue(ctx, flags);
        break;
      case 'job':
        await cmdJob(ctx, rest);
        break;
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  } finally {
    await ctx.db.terminate();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
