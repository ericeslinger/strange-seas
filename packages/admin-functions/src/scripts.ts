/**
 * The corpus mutations (frontend/PLAN.md §6, §8). Versions are immutable
 * documents; edits create a new version and move a head pointer; publishing is
 * the ONLY thing that copies words into the app-facing head and bumps
 * `revision`. Getting that last part wrong either re-bills the whole corpus for
 * a metadata edit or serves stale audio forever, so it lives in exactly one
 * place here and is shared by both the console callables and the MCP tools.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  CreateScriptRequest,
  PublishResponse,
  PublishScriptRequest,
  PublishScriptsRequest,
  PublishScriptsResponse,
  RollbackScriptRequest,
  SaveDraftRequest,
  ScriptVersion,
  SetScriptEnabledRequest,
  UpdateScriptMetadataRequest,
  VersionResponse,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';

export interface ScriptMutationContext {
  authorKind?: 'human' | 'agent';
  via?: 'mcp';
  oauthClientId?: string;
}

const versionId = (n: number) => `v${n}`;

function scriptRef(id: string) {
  return getFirestore().collection('scripts').doc(id);
}

function auditMeta(ctx?: ScriptMutationContext): Record<string, unknown> {
  if (!ctx?.via) return {};
  return {
    via: ctx.via,
    ...(ctx.oauthClientId ? { oauthClientId: ctx.oauthClientId } : {}),
  };
}

export async function createScriptOp(
  actor: string,
  payload: CreateScriptRequest,
  ctx?: ScriptMutationContext,
): Promise<VersionResponse> {
  const now = new Date().toISOString();
  const head = scriptRef(payload.id);
  const authorKind = ctx?.authorKind ?? 'human';

  await getFirestore().runTransaction(async (tx) => {
    if ((await tx.get(head)).exists) {
      throw new HttpsError('already-exists', `Script ${payload.id} already exists.`);
    }
    const version: ScriptVersion = {
      text: payload.text,
      version: 1,
      prevVersionId: null,
      nextVersionId: null,
      authorKind,
      createdAt: now,
      createdBy: actor,
      ...(payload.notes ? { notes: payload.notes } : {}),
    };
    tx.set(head, {
      id: payload.id,
      objectId: payload.objectId,
      mode: payload.mode,
      kind: payload.kind,
      variant: payload.variant,
      tags: payload.tags,
      lang: payload.lang,
      title: payload.title,
      // Invisible to the app until first publish: listScripts filters on
      // `enabled`, and an uncommitted sentence must never reach a sleeper.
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
    tx.set(head.collection('versions').doc(versionId(1)), ScriptVersion.parse(version));
  });

  await writeAudit({
    actorUid: actor,
    action: 'script.create',
    target: payload.id,
    after: {
      title: payload.title,
      mode: payload.mode,
      objectId: payload.objectId,
      ...auditMeta(ctx),
    },
  });
  return { ok: true, versionId: versionId(1), version: 1 };
}

export async function saveDraftOp(
  actor: string,
  payload: SaveDraftRequest,
  ctx?: ScriptMutationContext,
): Promise<VersionResponse> {
  const now = new Date().toISOString();
  const head = scriptRef(payload.id);
  const authorKind = ctx?.authorKind ?? 'human';

  const version = await getFirestore().runTransaction(async (tx) => {
    const snapshot = await tx.get(head);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', `No script called ${payload.id}.`);
    }
    const latest = snapshot.data()?.latestVersion;
    if (typeof latest !== 'number') {
      throw new HttpsError(
        'failed-precondition',
        `${payload.id} predates the versioned model — run tools/migrate_corpus.mjs first.`,
      );
    }
    const n = latest + 1;
    const draft: ScriptVersion = {
      text: payload.text,
      version: n,
      prevVersionId: latest > 0 ? versionId(latest) : null,
      nextVersionId: null,
      authorKind,
      createdAt: now,
      createdBy: actor,
      ...(payload.notes ? { notes: payload.notes } : {}),
    };
    tx.set(head.collection('versions').doc(versionId(n)), ScriptVersion.parse(draft));
    if (latest > 0) {
      // The single sanctioned write to an existing version doc (PLAN §3.2):
      // the forward pointer, set once by the callable creating version n.
      tx.update(head.collection('versions').doc(versionId(latest)), {
        nextVersionId: versionId(n),
      });
    }
    tx.update(head, {
      draftVersionId: versionId(n),
      latestVersion: n,
      updatedAt: now,
      updatedBy: actor,
    });
    return n;
  });

  await writeAudit({
    actorUid: actor,
    action: 'script.saveDraft',
    target: payload.id,
    after: { versionId: versionId(version), ...auditMeta(ctx) },
  });
  return { ok: true, versionId: versionId(version), version };
}

/**
 * Publish and rollback share their mechanics deliberately: rollback IS a
 * publish of an earlier version — the corpus moves forward even when the words
 * move back — and `revision` bumps both times.
 */
async function publishVersion(
  actor: string,
  scriptId: string,
  explicitVersionId: string | undefined,
  action: 'script.publish' | 'script.rollback',
  /** A bulk publish writes one audit entry for the press instead of one per script. */
  options: { audit?: boolean; ctx?: ScriptMutationContext } = {},
): Promise<PublishResponse> {
  const now = new Date().toISOString();
  const head = scriptRef(scriptId);

  const { published, revision, before } = await getFirestore().runTransaction(async (tx) => {
    const snapshot = await tx.get(head);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', `No script called ${scriptId}.`);
    }
    const data = snapshot.data()!;
    const target = explicitVersionId ?? data['draftVersionId'];
    if (typeof target !== 'string' || !target) {
      throw new HttpsError('failed-precondition', `${scriptId} has no draft to publish.`);
    }
    const versionSnapshot = await tx.get(head.collection('versions').doc(target));
    if (!versionSnapshot.exists) {
      throw new HttpsError('failed-precondition', `${scriptId} has no version ${target}.`);
    }
    const nextRevision = (data['revision'] ?? 0) + 1;
    tx.update(head, {
      publishedVersionId: target,
      text: versionSnapshot.data()!['text'],
      // The phone's cache key component: bumping it makes every device
      // re-synthesise this script. That is the point, and the bill.
      revision: nextRevision,
      // First publish makes a script audible; after that, `enabled` belongs to
      // setScriptEnabled alone (a deliberate disable survives a publish).
      ...(data['publishedVersionId'] == null ? { enabled: true } : {}),
      updatedAt: now,
      updatedBy: actor,
    });
    return {
      published: target,
      revision: nextRevision,
      before: { publishedVersionId: data['publishedVersionId'] ?? null, revision: data['revision'] },
    };
  });

  if (options.audit !== false) {
    await writeAudit({
      actorUid: actor,
      action,
      target: scriptId,
      before,
      after: { publishedVersionId: published, revision, ...auditMeta(options.ctx) },
    });
  }
  return { ok: true, publishedVersionId: published, revision };
}

export async function publishScriptOp(
  actor: string,
  payload: PublishScriptRequest,
  ctx?: ScriptMutationContext,
): Promise<PublishResponse> {
  return publishVersion(actor, payload.id, payload.versionId, 'script.publish', { ctx });
}

export async function publishScriptsOp(
  actor: string,
  payload: PublishScriptsRequest,
  ctx?: ScriptMutationContext,
): Promise<PublishScriptsResponse> {
  const published: string[] = [];
  const failed: Array<{ id: string; reason: string }> = [];
  for (const id of payload.ids) {
    try {
      await publishVersion(actor, id, undefined, 'script.publish', { audit: false, ctx });
      published.push(id);
    } catch (error) {
      failed.push({
        id,
        reason: error instanceof HttpsError ? error.message : String(error),
      });
    }
  }

  await writeAudit({
    actorUid: actor,
    action: 'script.publishMany',
    target: `${published.length} scripts`,
    after: {
      published: published.slice(0, 50),
      publishedCount: published.length,
      failed,
      ...auditMeta(ctx),
    },
  });

  return { ok: true, published, failed };
}

export async function rollbackScriptOp(
  actor: string,
  payload: RollbackScriptRequest,
  ctx?: ScriptMutationContext,
): Promise<PublishResponse> {
  return publishVersion(actor, payload.id, payload.versionId, 'script.rollback', { ctx });
}

export async function updateScriptMetadataOp(
  actor: string,
  payload: UpdateScriptMetadataRequest,
  ctx?: ScriptMutationContext,
): Promise<{ ok: true }> {
  const { id, ...fields } = payload;
  const changed = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );
  if (Object.keys(changed).length === 0) {
    throw new HttpsError('invalid-argument', 'No metadata fields to update.');
  }

  const head = scriptRef(id);
  const before = await getFirestore().runTransaction(async (tx) => {
    const snapshot = await tx.get(head);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', `No script called ${id}.`);
    }
    const data = snapshot.data()!;
    // The revision trap, enforced: metadata edits never touch text or revision,
    // so no device anywhere re-synthesises anything because a title moved.
    tx.update(head, {
      ...changed,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
    });
    return Object.fromEntries(Object.keys(changed).map((k) => [k, data[k] ?? null]));
  });

  await writeAudit({
    actorUid: actor,
    action: 'script.updateMetadata',
    target: id,
    before,
    after: { ...changed, ...auditMeta(ctx) },
  });
  return { ok: true as const };
}

export async function setScriptEnabledOp(
  actor: string,
  payload: SetScriptEnabledRequest,
  ctx?: ScriptMutationContext,
): Promise<{ ok: true }> {
  const head = scriptRef(payload.id);
  const snapshot = await head.get();
  if (!snapshot.exists) {
    throw new HttpsError('not-found', `No script called ${payload.id}.`);
  }
  await head.update({
    enabled: payload.enabled,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  });

  await writeAudit({
    actorUid: actor,
    action: 'script.setEnabled',
    target: payload.id,
    before: { enabled: snapshot.data()?.['enabled'] ?? null },
    after: { enabled: payload.enabled, ...auditMeta(ctx) },
  });
  return { ok: true as const };
}

export const createScript = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(CreateScriptRequest, request.data);
  await requireLiveGrant(actor);
  return createScriptOp(actor, payload);
});

export const saveDraft = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(SaveDraftRequest, request.data);
  await requireLiveGrant(actor);
  return saveDraftOp(actor, payload);
});

export const publishScript = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(PublishScriptRequest, request.data);
  await requireLiveGrant(actor);
  return publishScriptOp(actor, payload);
});

/**
 * Publish many drafts at once (PLAN N17). Each is the same transaction `publishScript` runs —
 * so first publish still flips `enabled`, a deliberate disable still survives, and the
 * revision still bumps — but a failure is reported rather than thrown.
 *
 * One audit entry for the press rather than one per script: the reviewable fact is "these two
 * hundred went live together", and two hundred entries would bury it.
 */
export const publishScripts = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(PublishScriptsRequest, request.data);
  await requireLiveGrant(actor);
  return publishScriptsOp(actor, payload);
});

export const rollbackScript = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(RollbackScriptRequest, request.data);
  await requireLiveGrant(actor);
  return rollbackScriptOp(actor, payload);
});

export const updateScriptMetadata = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(UpdateScriptMetadataRequest, request.data);
  await requireLiveGrant(actor);
  return updateScriptMetadataOp(actor, payload);
});

export const setScriptEnabled = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(SetScriptEnabledRequest, request.data);
  await requireLiveGrant(actor);
  return setScriptEnabledOp(actor, payload);
});
