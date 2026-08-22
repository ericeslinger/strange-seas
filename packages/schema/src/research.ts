import { z } from 'zod';

import { IsoTimestamp } from './common.js';

// Fetched research sources (frontend/PLAN.md, the sources plumbing): the
// scriptwriting pipeline's ground truth beyond the catalog row. The models
// in the pipeline have no network access — their "research" is parametric
// memory — so tools/research/fetch_research.mjs fetches encyclopedic pages
// ONCE, slowly and politely, and stores the extracted text here. The worker
// hands it to the researcher and fact-checker as {{sources}}: claims become
// checkable against a recorded snapshot instead of against whatever the
// checker happens to remember, and a run can record exactly which sources it
// was grounded in.

/** A source id — 'wikipedia', 'seds', 'nssdc', … The registry in tools/research/ is the set. */
export const ResearchSourceId = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/);
export type ResearchSourceId = z.infer<typeof ResearchSourceId>;

/**
 * research/{objectId}/sources/{sourceId} — one fetched document. A
 * subcollection rather than fields on one doc: sources are added per object
 * over time, a single page can approach Firestore's 1 MiB doc ceiling, and
 * the worker wants to list what exists without loading everything.
 */
export const ResearchSourceDoc = z.object({
  objectId: z.string().min(1),
  sourceId: ResearchSourceId,
  /** Where the text came from — kept so a bad fact can be traced and re-checked. */
  url: z.string().min(1).max(2000),
  title: z.string().max(500).optional(),
  /** Extracted plain text, capped well under the Firestore doc ceiling. */
  text: z.string().min(1).max(200_000),
  /** SHA-256 (first 16 hex) of the stored text — cheap change detection across refreshes. */
  contentHash: z.string().length(16),
  textCharacters: z.number().int().min(1),
  fetchedAt: IsoTimestamp,
});
export type ResearchSourceDoc = z.infer<typeof ResearchSourceDoc>;
