// The `catalogObjects/` collection: the sky catalogue as *data*, rather than as a
// Kotlin object compiled into the app.
//
// This is the shape `tools/catalog/import_catalog.mjs` writes and the console will
// read. It is deliberately a superset of `CatalogObject` (catalog.ts, generated from
// SkyCatalog.kt), because the two answer different questions and are expected to
// diverge for a while:
//
// - `CATALOG` is what the *engine* plans from — 55 objects, compiled in, and it will
//   only grow when someone decides an object is worth planning around.
// - `catalogObjects/` is what the *corpus* is written against — ~690 objects, which is
//   really the scriptwriting backlog (frontend/PLAN.md N3(b): once the catalog grows,
//   Health's "silent objects" list is a backlog, not an error).
//
// Two fields exist here that SkyObject has no room for, and both are about the same
// thing: a constellation is not a point. `spanDegrees` says how far the shape reaches
// from the position given, and `patternMagnitude` says how faint its faintest member
// is — the real test of whether a *whole* pattern can be seen, as opposed to whether
// its anchor star can. Nothing consumes either yet. They are carried because the
// importer can measure them and a later engine pass cannot recover them.

import { z } from 'zod';

/**
 * The two kinds beyond SkyObject's four.
 *
 * `ObjectKind` in `:sky` is MOON/PLANET/STAR/DEEP_SKY, and adding these to it is an
 * engine change that has not happened (it needs a decision about how the planner
 * treats an extended object, which is exactly what `spanDegrees` is for). Until then
 * an importer row of either kind is corpus data that the engine does not plan from.
 */
export const CATALOG_OBJECT_KINDS = [
  'MOON',
  'PLANET',
  'STAR',
  'DEEP_SKY',
  'CONSTELLATION',
  'ASTERISM',
] as const;

export const catalogObjectSchema = z.object({
  /** Stable key. Scripts bind to this, so renaming one orphans its narration. */
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/, 'ids are lowercase, digits and hyphens'),
  displayName: z.string().min(1),
  kind: z.enum(CATALOG_OBJECT_KINDS),
  /**
   * J2000, sidereal hours. Matches SkyObject.raHours exactly. Absent — and
   * only ever absent — for MOON/PLANET rows (enforced below): the engine
   * computes their positions from Astronomy Engine at plan time, and a fixed
   * coordinate written here would be a lie that shadows it.
   */
  raHours: z.number().min(0).max(24).optional(),
  /** J2000, degrees. Matches SkyObject.decDegrees exactly. Same MOON/PLANET rule. */
  decDegrees: z.number().min(-90).max(90).optional(),
  /**
   * The magnitude you *find* it by: for a pattern, its brightest member. A pattern
   * has no single brightness, and the anchor is the honest scalar — lose it and the
   * shape is unfindable whatever the rest are doing.
   */
  magnitude: z.number(),
  /** Faintest member, where membership is exactly known. See the header. */
  patternMagnitude: z.number().optional(),
  /** Angular reach from the position given. Absent for point sources. */
  spanDegrees: z.number().min(0).max(180).optional(),
  constellation: z.string().nullable().optional(),
  /** Free text from the source catalogue — 'globular cluster', 'asterism'. */
  objectType: z.string().optional(),
  washesOutUnderMoon: z.boolean(),
  /** 0..1 scheduling tie-breaker. Same meaning as SkyObject.appeal. */
  appeal: z.number().min(0).max(1),
  /**
   * 0..1 "is this worth writing a script for at all". Deliberately not `appeal`:
   * appeal ranks two objects that are both up, priority ranks the backlog.
   */
  priority: z.number().min(0).max(1),
  /**
   * Scriptwriting-spend rank, 1 (write these first) to 6. Fame × hemisphere:
   * 1 named Messier + Moon/planets, 2 well-known stars and shapes, 3 the
   * numbered-Messier / lesser-known rest — for objects visible from North
   * America at some point in the year (dec ≥ −35°); the same three ranks land
   * at 4/5/6 for southern-only objects. Replaced the core/strong/deep enum
   * (2026-08-21, Eric); tools/catalog/well_known.json is the fame list.
   */
  tier: z.number().int().min(1).max(6),
  aliases: z.array(z.string()).default([]),
  members: z.array(z.string()).optional(),
  memberCount: z.number().int().min(0).optional(),
  prominence: z.number().optional(),
  note: z.string().optional(),
  catalog: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).default({}),
  /** Which builder produced the row, so a bad position can be traced to its source. */
  source: z.string(),
}).superRefine((object, ctx) => {
  // A fixed object without a position is a cue that can never be true; a
  // solar-system object WITH one is a wanderer pinned to a wall. Both
  // directions are enforced, so neither lie can reach Firestore.
  const solarSystem = object.kind === 'MOON' || object.kind === 'PLANET';
  if (!solarSystem && (object.raHours == null || object.decDegrees == null)) {
    ctx.addIssue({
      code: 'custom',
      message: `${object.id}: a fixed object needs raHours and decDegrees`,
    });
  }
  if (solarSystem && (object.raHours != null || object.decDegrees != null)) {
    ctx.addIssue({
      code: 'custom',
      message: `${object.id}: the engine computes solar-system positions — do not store one`,
    });
  }
});

export type CatalogObjectDoc = z.infer<typeof catalogObjectSchema>;

/** The whole generated file, as `build_catalog.mjs` writes it. */
export const catalogImportSchema = z.object({
  _comment: z.array(z.string()).optional(),
  generatedFrom: z.record(z.string(), z.unknown()).optional(),
  counts: z.record(z.string(), z.number()).optional(),
  dropped: z.array(z.string()).default([]),
  objects: z.array(catalogObjectSchema).min(1),
});

export type CatalogImport = z.infer<typeof catalogImportSchema>;
