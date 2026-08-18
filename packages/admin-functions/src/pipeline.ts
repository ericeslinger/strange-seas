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

import { DEFAULT_PIPELINE, PipelineSpec, UpdatePipelineRequest } from '@nightsky/schema';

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
