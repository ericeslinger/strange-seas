/**
 * Pipeline resolution and template plumbing (frontend/PLAN.md §8/M16).
 *
 * Resolution order, most specific wins: the request's one-run override, then
 * config/scriptPipeline (console-edited), then DEFAULT_PIPELINE from the
 * schema package. The resolved spec is stamped onto the run doc at creation,
 * so the worker never re-reads config mid-run and a bad batch can be traced
 * to the exact wording that produced it.
 */
import { getFirestore } from 'firebase-admin/firestore';

import {
  DEFAULT_PIPELINE,
  PipelineSpec,
  ResearchSourceDoc,
  UpdatePipelineRequest,
} from '@nightsky/schema';

export const PIPELINE_CONFIG_DOC = 'scriptPipeline';

/**
 * {{name}} substitution. Unknown names are left in place rather than blanked —
 * a template typo should be visible in the stage output, not silently eaten.
 */
export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z][a-zA-Z0-9-]*)\}\}/g, (whole, name: string) =>
    name in vars ? vars[name] : whole,
  );
}

/** The fact-checker's structured reply, parsed leniently — a malformed reply keeps the script. */
export function parseFactCheck(reply: string): { script: string; flags: string[] } {
  const scriptMatch = reply.match(/CORRECTED SCRIPT:\s*([\s\S]*?)(?:\nFLAGS:|$)/i);
  const flagsMatch = reply.match(/FLAGS:\s*([\s\S]*)$/i);
  const flags = (flagsMatch?.[1] ?? '')
    .split('\n')
    .map((line) => line.trim().replace(/^[-*]\s*/, ''))
    .filter((line) => line && line.toLowerCase() !== 'none');
  return { script: scriptMatch?.[1]?.trim() || reply.trim(), flags };
}

// {{sources}} — the fetched ground truth (research/{objectId}/sources,
// written by tools/research/fetch_research.mjs). Caps keep a handful of
// encyclopedia pages from swamping the prompt: per-source first, so one
// enormous page cannot starve the others, then a total.

export const SOURCES_PER_SOURCE_CHAR_CAP = 12_000;
export const SOURCES_TOTAL_CHAR_CAP = 30_000;

export const NO_SOURCES_TEXT =
  '(no fetched sources for this object — ground every claim in the catalog row, ' +
  'and treat anything from memory as needing a flag unless it is common knowledge)';

/** Render the fetched sources into the {{sources}} template variable. Pure, for the spec. */
export function formatResearchSources(
  docs: Pick<ResearchSourceDoc, 'sourceId' | 'url' | 'title' | 'text'>[],
): string {
  if (!docs.length) return NO_SOURCES_TEXT;
  const parts: string[] = [];
  let remaining = SOURCES_TOTAL_CHAR_CAP;
  // Sorted for determinism — Firestore listing order is not a contract.
  for (const doc of [...docs].sort((a, b) => a.sourceId.localeCompare(b.sourceId))) {
    if (remaining <= 0) break;
    const body = doc.text.slice(0, Math.min(SOURCES_PER_SOURCE_CHAR_CAP, remaining));
    remaining -= body.length;
    const truncated = body.length < doc.text.length ? ' (truncated)' : '';
    parts.push(
      `--- SOURCE ${doc.sourceId}${doc.title ? `: ${doc.title}` : ''} (${doc.url})${truncated} ---\n` +
        body,
    );
  }
  return parts.join('\n\n');
}

/** The worker's read of research/{objectId}/sources — tolerant of rows the schema rejects. */
export async function loadResearchSources(
  objectId: string,
): Promise<{ text: string; ids: string[] }> {
  const snapshot = await getFirestore()
    .collection('research').doc(objectId).collection('sources').get();
  const docs = snapshot.docs
    .map((doc) => ResearchSourceDoc.safeParse(doc.data()))
    .filter((parsed) => parsed.success)
    .map((parsed) => parsed.data);
  return {
    text: formatResearchSources(docs),
    ids: docs.map((doc) => doc.sourceId).sort(),
  };
}

/** Resolve the spec a new run will execute, and how to name it in promptVersion. */
export async function resolvePipeline(
  override: UpdatePipelineRequest | undefined,
): Promise<{ spec: PipelineSpec; promptVersion: string }> {
  if (override) {
    // A one-run experiment: versionless by nature, recorded in full on the run.
    return { spec: { ...override, version: 0 }, promptVersion: 'request-override' };
  }
  const snapshot = await getFirestore().collection('config').doc(PIPELINE_CONFIG_DOC).get();
  if (snapshot.exists) {
    const parsed = PipelineSpec.safeParse(snapshot.data());
    // A hand-corrupted config doc must not brick every run — fall back loudly
    // in promptVersion rather than refusing to write scripts at all.
    if (parsed.success) {
      return { spec: parsed.data, promptVersion: `pipeline@v${parsed.data.version}` };
    }
    return { spec: DEFAULT_PIPELINE, promptVersion: 'default@invalid-config' };
  }
  return { spec: DEFAULT_PIPELINE, promptVersion: `default@v${DEFAULT_PIPELINE.version}` };
}
