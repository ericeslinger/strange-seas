#!/usr/bin/env node
/**
 * Strange Seas scriptwriting & corpus comparison CLI (direct Firestore).
 *
 * Deliberately decoupled from TTS rendering: this tool ONLY reads catalog/research
 * context and writes schema-validated scripts and immutable draft versions. It has
 * zero access to Cloud TTS or `renderJobs/`. Use `tools/corpus-renders.mjs` for
 * TTS prerendering as a separate step.
 *
 * Usage:
 *   node tools/corpus-scripts.mjs check-auth [--emulator]
 *   node tools/corpus-scripts.mjs list-objects [--tier N] [--constellation NAME] [--kind KIND] [--search Q] [--silent-only] [--no-drafts] [--include-fixtures] [--limit N]
 *   node tools/corpus-scripts.mjs get-object <objectId> [--with-research] [--with-neighbours] [--max-research-chars N]
 *   node tools/corpus-scripts.mjs list-types
 *   node tools/corpus-scripts.mjs list-scripts [--object ID] [--mode sleep|stargazing|any] [--tag TAG] [--variant V] [--drafts-only] [--unpublished-only] [--enabled true|false] [--search Q] [--include-text] [--limit N]
 *   node tools/corpus-scripts.mjs get-script <scriptId> [--no-versions]
 *   node tools/corpus-scripts.mjs compare <objectId>
 *   node tools/corpus-scripts.mjs create-draft --object <id> --variant <slug> --title <title> --tags <t1,t2> [--id <scriptId>] [--mode sleep] [--kind any] [--lang en-US] [--model <name>] [--notes <text>] (--text <text> | --text-file <path> | --stdin)
 *   node tools/corpus-scripts.mjs save-draft <scriptId> [--model <name>] [--notes <text>] (--text <text> | --text-file <path> | --stdin)
 *   node tools/corpus-scripts.mjs publish <scriptId> [--version vN] --confirm
 */
import {
  CreateScriptRequest,
  DEFAULT_PIPELINE,
  SCRIPT_TYPE_SEED,
  SaveDraftRequest,
  ScriptHead,
  ScriptId,
  ScriptVersion,
} from '@nightsky/schema';

import {
  countWords,
  initFirestore,
  parseArgs,
  printJson,
  readTextInput,
  resolveActor,
  writeAudit,
} from './lib/firestore-cli.mjs';

const VALUE_FLAGS = new Set([
  'project',
  'actor',
  'tier',
  'constellation',
  'kind',
  'search',
  'limit',
  'max-research-chars',
  'object',
  'mode',
  'tag',
  'variant',
  'enabled',
  'id',
  'title',
  'tags',
  'lang',
  'model',
  'prompt-version',
  'notes',
  'text',
  'text-file',
  'version',
]);

const BOOLEAN_FLAGS = new Set([
  'emulator',
  'help',
  'silent-only',
  'no-drafts',
  'include-fixtures',
  'with-research',
  'with-neighbours',
  'drafts-only',
  'unpublished-only',
  'include-text',
  'no-versions',
  'stdin',
  'allow-unknown-object',
  'confirm',
]);

const versionId = (n) => `v${n}`;

function parsePositiveInt(raw, fallback, max = 500) {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new Error(`Expected an integer between 1 and ${max}, got: ${raw}`);
  }
  return n;
}

function parseBoolFlag(raw) {
  if (raw === undefined) return undefined;
  if (raw === 'true' || raw === true) return true;
  if (raw === 'false') return false;
  throw new Error(`Expected true or false, got: ${raw}`);
}

async function cmdCheckAuth(ctx) {
  // Lightweight read to confirm credentials reach Firestore cleanly.
  const snap = await ctx.db.collection('scriptTypes').limit(1).get();
  printJson({
    ok: true,
    projectId: ctx.projectId,
    authMode: ctx.authMode,
    ...(ctx.serviceAccountEmail ? { serviceAccountEmail: ctx.serviceAccountEmail } : {}),
    firestoreReachable: true,
    sampleScriptTypesCount: snap.size,
  });
}

async function cmdListTypes(ctx) {
  const [typesSnap, pipelineSnap] = await Promise.all([
    ctx.db.collection('scriptTypes').get(),
    ctx.db.collection('config').doc('scriptPipeline').get(),
  ]);

  const types = typesSnap.empty
    ? SCRIPT_TYPE_SEED.map((t) => ({ ...t, source: 'seed-fallback' }))
    : typesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

  const pipelineData = pipelineSnap.exists ? pipelineSnap.data() : null;
  const overallPrompt =
    typeof pipelineData?.overallPrompt === 'string' && pipelineData.overallPrompt.trim()
      ? pipelineData.overallPrompt
      : DEFAULT_PIPELINE.overallPrompt;

  printJson({
    overallPrompt,
    pipelineVersion: pipelineData?.version ?? DEFAULT_PIPELINE.version,
    pipelineSource: pipelineSnap.exists ? 'firestore' : 'default-fallback',
    scriptTypes: types.map((t) => ({
      id: t.id,
      label: t.label,
      description: t.description,
      promptAddendum: t.promptAddendum,
      enabled: t.enabled ?? true,
      sortOrder: t.sortOrder ?? 0,
    })),
  });
}

async function cmdListObjects(ctx, flags) {
  const limit = parsePositiveInt(flags.limit, 50, 1000);
  const tierFilter = flags.tier !== undefined ? Number(flags.tier) : undefined;
  if (tierFilter !== undefined && (!Number.isInteger(tierFilter) || tierFilter < 1 || tierFilter > 6)) {
    throw new Error(`--tier must be an integer 1..6, got: ${flags.tier}`);
  }
  const constellationNeedle = flags.constellation?.trim().toLowerCase();
  const kindFilter = flags.kind?.trim().toUpperCase();
  const searchNeedle = flags.search?.trim().toLowerCase();
  const includeFixtures = Boolean(flags['include-fixtures']);
  const silentOnly = Boolean(flags['silent-only']);
  const noDrafts = Boolean(flags['no-drafts']);

  const [objectsSnap, scriptsSnap] = await Promise.all([
    ctx.db.collection('catalogObjects').get(),
    ctx.db.collection('scripts').where('mode', 'in', ['sleep', 'any']).get(),
  ]);

  const scriptsByObject = new Map();
  for (const doc of scriptsSnap.docs) {
    const s = doc.data();
    const objId = s.objectId;
    if (!objId) continue;
    const list = scriptsByObject.get(objId) ?? [];
    list.push({
      id: doc.id,
      variant: s.variant ?? null,
      tags: s.tags ?? [],
      enabled: Boolean(s.enabled),
      published: s.publishedVersionId != null,
      draftVersionId: s.draftVersionId ?? null,
      publishedVersionId: s.publishedVersionId ?? null,
    });
    scriptsByObject.set(objId, list);
  }

  const matched = [];
  for (const doc of objectsSnap.docs) {
    const o = doc.data();
    if (!includeFixtures && (o.kind === 'FIXTURE' || doc.id.startsWith('fx-'))) continue;
    if (tierFilter !== undefined && o.tier !== tierFilter) continue;
    if (kindFilter && o.kind !== kindFilter) continue;
    if (constellationNeedle && String(o.constellation ?? '').toLowerCase() !== constellationNeedle) {
      continue;
    }
    if (searchNeedle) {
      const hay = `${doc.id} ${o.displayName ?? ''} ${(o.aliases ?? []).join(' ')} ${o.constellation ?? ''}`.toLowerCase();
      if (!hay.includes(searchNeedle)) continue;
    }
    const sleepScripts = (scriptsByObject.get(doc.id) ?? []).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const hasPublished = sleepScripts.some((s) => s.published && s.enabled);
    if (silentOnly && hasPublished) continue;
    if (noDrafts && sleepScripts.length > 0) continue;

    matched.push({
      id: doc.id,
      displayName: o.displayName ?? doc.id,
      kind: o.kind ?? null,
      tier: o.tier ?? null,
      priority: o.priority ?? null,
      constellation: o.constellation ?? null,
      objectType: o.objectType ?? null,
      magnitude: o.magnitude ?? null,
      sleepScripts,
    });
  }

  matched.sort((a, b) => {
    const tierDiff = (a.tier ?? 99) - (b.tier ?? 99);
    if (tierDiff !== 0) return tierDiff;
    const prioDiff = (b.priority ?? 0) - (a.priority ?? 0);
    if (prioDiff !== 0) return prioDiff;
    return a.id.localeCompare(b.id);
  });

  const sliced = matched.slice(0, limit);
  printJson({
    totalMatched: matched.length,
    returned: sliced.length,
    objects: sliced,
  });
}

async function cmdGetObject(ctx, positionals, flags) {
  const objectId = positionals[0];
  if (!objectId) throw new Error('Usage: get-object <objectId> [--with-research] [--with-neighbours]');
  const maxResearchChars = parsePositiveInt(flags['max-research-chars'], 12_000, 200_000);

  const [objSnap, scriptsSnap] = await Promise.all([
    ctx.db.collection('catalogObjects').doc(objectId).get(),
    ctx.db.collection('scripts').where('objectId', '==', objectId).get(),
  ]);

  if (!objSnap.exists) {
    throw new Error(`Catalog object not found: ${objectId}`);
  }
  const object = { id: objSnap.id, ...objSnap.data() };

  const existingScripts = scriptsSnap.docs
    .map((d) => {
      const s = d.data();
      return {
        id: d.id,
        title: s.title ?? null,
        mode: s.mode ?? null,
        kind: s.kind ?? null,
        variant: s.variant ?? null,
        tags: s.tags ?? [],
        enabled: Boolean(s.enabled),
        publishedVersionId: s.publishedVersionId ?? null,
        draftVersionId: s.draftVersionId ?? null,
        latestVersion: s.latestVersion ?? 0,
        revision: s.revision ?? 1,
        updatedAt: s.updatedAt ?? null,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  let researchSources;
  if (flags['with-research']) {
    const srcSnap = await ctx.db
      .collection('research')
      .doc(objectId)
      .collection('sources')
      .get();
    researchSources = srcSnap.docs
      .map((d) => {
        const r = d.data();
        const fullText = typeof r.text === 'string' ? r.text : '';
        return {
          sourceId: r.sourceId ?? d.id,
          url: r.url ?? null,
          title: r.title ?? null,
          fetchedAt: r.fetchedAt ?? null,
          totalCharacters: fullText.length,
          truncated: fullText.length > maxResearchChars,
          text: fullText.slice(0, maxResearchChars),
        };
      })
      .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  }

  let constellationNeighbours;
  if (flags['with-neighbours'] && object.constellation) {
    const neighbourObjsSnap = await ctx.db
      .collection('catalogObjects')
      .where('constellation', '==', object.constellation)
      .get();
    const neighbourIds = new Set(
      neighbourObjsSnap.docs.map((d) => d.id).filter((id) => id !== objectId),
    );
    if (neighbourIds.size > 0) {
      const sleepSnap = await ctx.db
        .collection('scripts')
        .where('mode', 'in', ['sleep', 'any'])
        .get();
      const neighbours = [];
      for (const d of sleepSnap.docs) {
        const s = d.data();
        if (!neighbourIds.has(s.objectId)) continue;
        if (!s.publishedVersionId || s.enabled !== true) continue;
        neighbours.push({
          scriptId: d.id,
          objectId: s.objectId,
          title: s.title ?? null,
          variant: s.variant ?? null,
          tags: s.tags ?? [],
          text: s.text ?? '',
        });
      }
      constellationNeighbours = neighbours.sort((a, b) => a.scriptId.localeCompare(b.scriptId));
    } else {
      constellationNeighbours = [];
    }
  }

  printJson({
    object,
    existingScripts,
    ...(researchSources !== undefined ? { researchSources } : {}),
    ...(constellationNeighbours !== undefined ? { constellationNeighbours } : {}),
  });
}

async function cmdListScripts(ctx, flags) {
  const limit = parsePositiveInt(flags.limit, 50, 500);
  const enabledFilter = parseBoolFlag(flags.enabled);
  const draftsOnly = Boolean(flags['drafts-only']);
  const unpublishedOnly = Boolean(flags['unpublished-only']);
  const includeText = Boolean(flags['include-text']);
  const needle = flags.search?.trim().toLowerCase();

  let query = ctx.db.collection('scripts');
  if (flags.object) query = query.where('objectId', '==', flags.object);
  if (flags.mode) query = query.where('mode', '==', flags.mode);
  if (enabledFilter !== undefined) query = query.where('enabled', '==', enabledFilter);

  const snap = await query.get();
  const items = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((s) => {
      if (flags.tag) {
        const tags = Array.isArray(s.tags) ? s.tags : [];
        if (!tags.includes(flags.tag)) return false;
      }
      if (flags.variant && s.variant !== flags.variant) return false;
      if (draftsOnly && !(s.draftVersionId && s.draftVersionId !== s.publishedVersionId)) {
        return false;
      }
      if (unpublishedOnly && s.publishedVersionId != null) return false;
      if (needle) {
        const hay = `${s.id} ${s.title ?? ''} ${s.text ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  const sliced = items.slice(0, limit).map((s) => ({
    id: s.id,
    objectId: s.objectId ?? null,
    title: s.title ?? null,
    mode: s.mode ?? null,
    kind: s.kind ?? null,
    variant: s.variant ?? null,
    tags: s.tags ?? [],
    lang: s.lang ?? 'en-US',
    enabled: Boolean(s.enabled),
    revision: s.revision ?? 1,
    publishedVersionId: s.publishedVersionId ?? null,
    draftVersionId: s.draftVersionId ?? null,
    latestVersion: s.latestVersion ?? 0,
    updatedAt: s.updatedAt ?? null,
    ...(includeText ? { text: s.text ?? '', wordCount: countWords(s.text) } : {}),
  }));

  printJson({ totalMatched: items.length, returned: sliced.length, scripts: sliced });
}

async function cmdGetScript(ctx, positionals, flags) {
  const scriptId = ScriptId.parse(positionals[0]);
  const headRef = ctx.db.collection('scripts').doc(scriptId);
  const headSnap = await headRef.get();
  if (!headSnap.exists) {
    throw new Error(`Script not found: ${scriptId}`);
  }
  const head = { id: headSnap.id, ...headSnap.data() };

  let versions;
  if (!flags['no-versions']) {
    const vSnap = await headRef.collection('versions').orderBy('version', 'asc').get();
    versions = vSnap.docs.map((d) => {
      const v = d.data();
      return {
        id: d.id,
        version: v.version,
        prevVersionId: v.prevVersionId ?? null,
        nextVersionId: v.nextVersionId ?? null,
        authorKind: v.authorKind ?? null,
        model: v.model ?? null,
        promptVersion: v.promptVersion ?? null,
        notes: v.notes ?? null,
        createdAt: v.createdAt ?? null,
        createdBy: v.createdBy ?? null,
        wordCount: countWords(v.text),
        text: v.text,
      };
    });
  }

  printJson({
    script: {
      ...head,
      wordCount: countWords(head.text),
    },
    ...(versions !== undefined ? { versions } : {}),
  });
}

async function cmdCompare(ctx, positionals) {
  const objectId = positionals[0];
  if (!objectId) throw new Error('Usage: compare <objectId>');

  const [objSnap, scriptsSnap] = await Promise.all([
    ctx.db.collection('catalogObjects').doc(objectId).get(),
    ctx.db.collection('scripts').where('objectId', '==', objectId).get(),
  ]);

  const entries = await Promise.all(
    scriptsSnap.docs
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(async (doc) => {
        const s = doc.data();
        let latestDraft = null;
        if (typeof s.draftVersionId === 'string') {
          const vSnap = await doc.ref.collection('versions').doc(s.draftVersionId).get();
          if (vSnap.exists) {
            const v = vSnap.data();
            latestDraft = {
              versionId: vSnap.id,
              authorKind: v.authorKind ?? null,
              model: v.model ?? null,
              notes: v.notes ?? null,
              createdAt: v.createdAt ?? null,
              createdBy: v.createdBy ?? null,
              wordCount: countWords(v.text),
              text: v.text,
            };
          }
        }
        return {
          scriptId: doc.id,
          title: s.title ?? null,
          mode: s.mode ?? null,
          variant: s.variant ?? null,
          tags: s.tags ?? [],
          enabled: Boolean(s.enabled),
          publishedVersionId: s.publishedVersionId ?? null,
          draftVersionId: s.draftVersionId ?? null,
          revision: s.revision ?? 1,
          latestDraft,
          ...(s.publishedVersionId && s.publishedVersionId !== s.draftVersionId
            ? { publishedText: s.text, publishedWordCount: countWords(s.text) }
            : {}),
        };
      }),
  );

  printJson({
    objectId,
    displayName: objSnap.exists ? objSnap.data()?.displayName ?? objectId : null,
    scriptCount: entries.length,
    scripts: entries,
  });
}

async function cmdCreateDraft(ctx, flags) {
  const objectId = flags.object ? String(flags.object).trim() : '';
  const mode = flags.mode ? String(flags.mode).trim() : 'sleep';
  const kind = flags.kind ? String(flags.kind).trim() : 'any';
  const variant = flags.variant ? String(flags.variant).trim() : '';
  const lang = flags.lang ? String(flags.lang).trim() : 'en-US';
  const title = flags.title ? String(flags.title).trim() : '';
  const tags = flags.tags
    ? String(flags.tags)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  const text = readTextInput(flags);
  const id = flags.id ? String(flags.id).trim() : `${objectId}__${mode}__${kind}__${variant}`;
  const model = flags.model ? String(flags.model).trim() : undefined;
  const promptVersion = flags['prompt-version'] ? String(flags['prompt-version']).trim() : undefined;
  const notes = flags.notes ? String(flags.notes).trim() : undefined;

  if (!objectId || !variant || !title) {
    throw new Error(
      'Required flags: --object <id> --variant <slug> --title <title> --tags <t1,t2> and (--text | --text-file | --stdin).',
    );
  }

  const payload = CreateScriptRequest.parse({
    id,
    objectId,
    mode,
    kind,
    variant,
    tags,
    lang,
    title,
    text,
    ...(notes ? { notes } : {}),
  });

  if (!flags['allow-unknown-object']) {
    const objSnap = await ctx.db.collection('catalogObjects').doc(payload.objectId).get();
    if (!objSnap.exists) {
      throw new Error(
        `Catalog object "${payload.objectId}" does not exist in catalogObjects/. Check list-objects or pass --allow-unknown-object.`,
      );
    }
  }

  const actor = resolveActor(flags);
  const now = new Date().toISOString();
  const headRef = ctx.db.collection('scripts').doc(payload.id);
  if ((await headRef.get()).exists) {
    throw new Error(
      `Script "${payload.id}" already exists. Use save-draft ${payload.id} or choose a distinct --variant.`,
    );
  }

  const versionDoc = ScriptVersion.parse({
    text: payload.text,
    version: 1,
    prevVersionId: null,
    nextVersionId: null,
    authorKind: 'agent',
    ...(model ? { model } : {}),
    ...(promptVersion ? { promptVersion } : {}),
    createdAt: now,
    createdBy: actor,
    ...(payload.notes ? { notes: payload.notes } : {}),
  });

  const headDoc = ScriptHead.parse({
    id: payload.id,
    objectId: payload.objectId,
    mode: payload.mode,
    kind: payload.kind,
    variant: payload.variant,
    tags: payload.tags,
    lang: payload.lang,
    title: payload.title,
    // Always unpublished & disabled until Eric reviews and explicitly publishes.
    enabled: false,
    revision: 1,
    text: payload.text,
    publishedVersionId: null,
    draftVersionId: versionId(1),
    latestVersion: 1,
    createdAt: now,
    createdBy: actor,
    updatedAt: now,
    updatedBy: actor,
  });

  await ctx.db.runTransaction(async (tx) => {
    if ((await tx.get(headRef)).exists) {
      throw new Error(
        `Script "${payload.id}" already exists. Use save-draft ${payload.id} or choose a distinct --variant.`,
      );
    }
    tx.set(headRef, headDoc);
    tx.set(headRef.collection('versions').doc(versionId(1)), versionDoc);
  });

  await writeAudit(ctx.db, {
    actorUid: actor,
    action: 'script.create',
    target: payload.id,
    after: {
      title: payload.title,
      mode: payload.mode,
      objectId: payload.objectId,
      variant: payload.variant,
      via: 'firestore-cli',
      ...(model ? { model } : {}),
    },
  });

  printJson({
    ok: true,
    id: payload.id,
    versionId: versionId(1),
    version: 1,
    published: false,
    enabled: false,
    wordCount: countWords(payload.text),
    ...(model ? { model } : {}),
  });
}

async function cmdSaveDraft(ctx, positionals, flags) {
  const scriptId = positionals[0];
  if (!scriptId) {
    throw new Error('Usage: save-draft <scriptId> [--model <name>] [--notes <text>] (--text | --text-file | --stdin)');
  }
  const text = readTextInput(flags);
  const notes = flags.notes ? String(flags.notes).trim() : undefined;
  const model = flags.model ? String(flags.model).trim() : undefined;
  const promptVersion = flags['prompt-version'] ? String(flags['prompt-version']).trim() : undefined;

  const payload = SaveDraftRequest.parse({
    id: scriptId,
    text,
    ...(notes ? { notes } : {}),
  });

  const actor = resolveActor(flags);
  const now = new Date().toISOString();
  const headRef = ctx.db.collection('scripts').doc(payload.id);

  const nextVersion = await ctx.db.runTransaction(async (tx) => {
    const snapshot = await tx.get(headRef);
    if (!snapshot.exists) {
      throw new Error(`No script called "${payload.id}".`);
    }
    const latest = snapshot.data()?.latestVersion;
    if (typeof latest !== 'number') {
      throw new Error(
        `"${payload.id}" predates the versioned model — run tools/migrate_corpus.mjs first.`,
      );
    }
    const n = latest + 1;
    const draft = ScriptVersion.parse({
      text: payload.text,
      version: n,
      prevVersionId: latest > 0 ? versionId(latest) : null,
      nextVersionId: null,
      authorKind: 'agent',
      ...(model ? { model } : {}),
      ...(promptVersion ? { promptVersion } : {}),
      createdAt: now,
      createdBy: actor,
      ...(payload.notes ? { notes: payload.notes } : {}),
    });

    tx.set(headRef.collection('versions').doc(versionId(n)), draft);
    if (latest > 0) {
      tx.update(headRef.collection('versions').doc(versionId(latest)), {
        nextVersionId: versionId(n),
      });
    }
    // Deliberately never touches `text`, `publishedVersionId`, `enabled`, or `revision`.
    tx.update(headRef, {
      draftVersionId: versionId(n),
      latestVersion: n,
      updatedAt: now,
      updatedBy: actor,
    });
    return n;
  });

  await writeAudit(ctx.db, {
    actorUid: actor,
    action: 'script.saveDraft',
    target: payload.id,
    after: {
      versionId: versionId(nextVersion),
      via: 'firestore-cli',
      ...(model ? { model } : {}),
    },
  });

  printJson({
    ok: true,
    id: payload.id,
    versionId: versionId(nextVersion),
    version: nextVersion,
    wordCount: countWords(payload.text),
    ...(model ? { model } : {}),
  });
}

async function cmdPublish(ctx, positionals, flags) {
  const scriptId = ScriptId.parse(positionals[0]);
  if (!flags.confirm) {
    throw new Error(
      'Publishing makes a script live to listeners and bumps revision. Re-run with --confirm once reviewed.',
    );
  }
  const explicitVersionId = flags.version ? String(flags.version).trim() : undefined;
  const actor = resolveActor(flags);
  const now = new Date().toISOString();
  const headRef = ctx.db.collection('scripts').doc(scriptId);

  const result = await ctx.db.runTransaction(async (tx) => {
    const snapshot = await tx.get(headRef);
    if (!snapshot.exists) {
      throw new Error(`No script called "${scriptId}".`);
    }
    const data = snapshot.data();
    const target = explicitVersionId ?? data.draftVersionId;
    if (typeof target !== 'string' || !target) {
      throw new Error(`"${scriptId}" has no draft to publish.`);
    }
    const versionSnap = await tx.get(headRef.collection('versions').doc(target));
    if (!versionSnap.exists) {
      throw new Error(`"${scriptId}" has no version ${target}.`);
    }
    const nextRevision = (typeof data.revision === 'number' ? data.revision : 0) + 1;
    tx.update(headRef, {
      publishedVersionId: target,
      text: versionSnap.data().text,
      revision: nextRevision,
      ...(data.publishedVersionId == null ? { enabled: true } : {}),
      updatedAt: now,
      updatedBy: actor,
    });
    return {
      publishedVersionId: target,
      revision: nextRevision,
      before: {
        publishedVersionId: data.publishedVersionId ?? null,
        revision: data.revision ?? 1,
      },
    };
  });

  await writeAudit(ctx.db, {
    actorUid: actor,
    action: 'script.publish',
    target: scriptId,
    before: result.before,
    after: {
      publishedVersionId: result.publishedVersionId,
      revision: result.revision,
      via: 'firestore-cli',
    },
  });

  printJson({
    ok: true,
    id: scriptId,
    publishedVersionId: result.publishedVersionId,
    revision: result.revision,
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
        'Usage: node tools/corpus-scripts.mjs <command> [args] [flags]',
        '',
        'Commands (scriptwriting & corpus comparison only — no TTS rendering):',
        '  check-auth',
        '  list-types',
        '  list-objects [--tier N] [--constellation NAME] [--kind KIND] [--search Q] [--silent-only] [--no-drafts] [--include-fixtures] [--limit N]',
        '  get-object <objectId> [--with-research] [--with-neighbours] [--max-research-chars N]',
        '  list-scripts [--object ID] [--mode sleep|stargazing|any] [--tag TAG] [--variant V] [--drafts-only] [--unpublished-only] [--enabled true|false] [--search Q] [--include-text] [--limit N]',
        '  get-script <scriptId> [--no-versions]',
        '  compare <objectId>',
        '  create-draft --object <id> --variant <slug> --title <title> --tags <t1,t2> [--id <id>] [--mode sleep] [--kind any] [--lang en-US] [--model <name>] [--notes <text>] (--text | --text-file | --stdin)',
        '  save-draft <scriptId> [--model <name>] [--notes <text>] (--text | --text-file | --stdin)',
        '  publish <scriptId> [--version vN] --confirm',
      ].join('\n'),
    );
    process.exit(command ? 0 : 1);
  }

  const ctx = initFirestore(flags);

  try {
    switch (command) {
      case 'check-auth':
        await cmdCheckAuth(ctx);
        break;
      case 'list-types':
        await cmdListTypes(ctx);
        break;
      case 'list-objects':
        await cmdListObjects(ctx, flags);
        break;
      case 'get-object':
        await cmdGetObject(ctx, rest, flags);
        break;
      case 'list-scripts':
        await cmdListScripts(ctx, flags);
        break;
      case 'get-script':
        await cmdGetScript(ctx, rest, flags);
        break;
      case 'compare':
        await cmdCompare(ctx, rest);
        break;
      case 'create-draft':
        await cmdCreateDraft(ctx, flags);
        break;
      case 'save-draft':
        await cmdSaveDraft(ctx, rest, flags);
        break;
      case 'publish':
        await cmdPublish(ctx, rest, flags);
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
