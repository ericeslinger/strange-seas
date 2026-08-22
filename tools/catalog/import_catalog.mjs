#!/usr/bin/env node
/**
 * Imports `catalog-import.json` into Firestore as `catalogObjects/{id}`.
 *
 *   node tools/catalog/import_catalog.mjs --dry-run              # what would happen
 *   node tools/catalog/import_catalog.mjs --emulator             # against the emulator
 *   node tools/catalog/import_catalog.mjs --tier core            # just the good stuff
 *   node tools/catalog/import_catalog.mjs --kind DEEP_SKY,STAR   # Messier + named stars
 *   node tools/catalog/import_catalog.mjs --min-priority 0.5
 *   node tools/catalog/import_catalog.mjs --max-south -35        # things that rise where you are
 *   node tools/catalog/import_catalog.mjs                        # all 688, against prod
 *   node tools/catalog/import_catalog.mjs --file fixtures-import.json   # the stock corpus
 *
 * Read the generated file before running this. Deleting rows from it is the blunt way
 * to drop objects; the filters above are the way that survives a rebuild.
 *
 * ## What it will and will not overwrite
 *
 * Every row is validated against `catalogObjectSchema` *before anything is written* —
 * all of them, not row by row — so a bad build cannot leave the collection half
 * imported. Writes are `merge: true` batched sets, so re-running is idempotent and
 * safe.
 *
 * The one thing it will not touch is `curated`. Anything under that key on an
 * existing document is left exactly as it was, because it is the field for judgements
 * a person made — a retuned appeal, a better display name, "no, not this one" — and
 * an importer that overwrote those would punish the person for running it twice.
 * `--overwrite-curated` exists for when that is genuinely what you want.
 *
 * Nothing here deletes. An object removed from the generated file stays in Firestore
 * until somebody removes it on purpose; `--prune` lists what has gone stale without
 * touching it, so the decision stays yours.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { catalogImportSchema } from '@nightsky/schema';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = 'narrated-night-sky';
const COLLECTION = 'catalogObjects';
/** Firestore caps a batch at 500 writes. */
const BATCH_LIMIT = 400;

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const value = (flag, fallback = null) => {
  const index = argv.indexOf(flag);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

const dryRun = has('--dry-run');
const overwriteCurated = has('--overwrite-curated');
const showPrune = has('--prune');
const tiers = value('--tier')?.split(',').map((t) => t.trim());
const kinds = value('--kind')?.split(',').map((k) => k.trim().toUpperCase());
const minPriority = value('--min-priority') ? Number(value('--min-priority')) : null;
const maxSouth = value('--max-south') ? Number(value('--max-south')) : null;
// The sky catalogue is one generated file; the stock-narration corpus
// (tools/catalog/build_fixtures.mjs) is another, in the same shape and wanting the same
// validate-everything-first, merge, never-delete handling. One flag is cheaper than a
// second importer that would drift from this one.
const file = value('--file', 'catalog-import.json');

async function main() {
  const raw = JSON.parse(await readFile(join(HERE, file), 'utf8'));

  // Validate the whole file up front. A row that fails after 300 writes have landed
  // leaves the collection in a state nobody chose, and "run it again" does not undo it.
  const parsed = catalogImportSchema.safeParse(raw);
  if (!parsed.success) {
    console.error(`✗ ${file} does not match catalogObjectSchema:`);
    for (const issue of parsed.error.issues.slice(0, 20)) {
      console.error(`  · ${issue.path.join('.')}: ${issue.message}`);
    }
    if (parsed.error.issues.length > 20) {
      console.error(`  · …and ${parsed.error.issues.length - 20} more`);
    }
    console.error(
      file === 'catalog-import.json'
        ? '  Rebuild with: node tools/catalog/build_catalog.mjs'
        : '  Rebuild with: ./gradlew :sky:exportCatalog && node tools/catalog/build_fixtures.mjs',
    );
    process.exitCode = 1;
    return;
  }

  let objects = parsed.data.objects;
  const total = objects.length;
  if (tiers) objects = objects.filter((object) => tiers.includes(String(object.tier)));
  if (kinds) objects = objects.filter((object) => kinds.includes(object.kind));
  if (minPriority !== null) objects = objects.filter((object) => object.priority >= minPriority);
  if (maxSouth !== null) objects = objects.filter((object) => object.decDegrees >= maxSouth);

  if (!objects.length) {
    console.error('✗ the filters selected nothing — refusing to run');
    process.exitCode = 1;
    return;
  }

  const byKind = objects.reduce((counts, object) => {
    counts[object.kind] = (counts[object.kind] ?? 0) + 1;
    return counts;
  }, {});
  console.log(
    `${dryRun ? 'would import' : 'importing'} ${objects.length} of ${total} objects: ` +
      Object.entries(byKind)
        .map(([kind, count]) => `${count} ${kind}`)
        .join(', '),
  );

  if (has('--emulator')) {
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  }
  initializeApp({ projectId: PROJECT });
  const db = getFirestore();
  const now = new Date().toISOString();

  // A dry run's whole job is to answer "what would this do" before you have decided to
  // let it do anything, so it must survive having no credentials to hand. It reads the
  // collection if it can — created-versus-updated is the interesting half of the
  // answer — and says so plainly when it cannot, rather than failing on a flag whose
  // entire point is that it is safe.
  const existing = new Map();
  let readExisting = true;
  try {
    for (const doc of (await db.collection(COLLECTION).get()).docs) {
      existing.set(doc.id, doc.data());
    }
    console.log(`  ${existing.size} already in ${COLLECTION}/`);
  } catch (error) {
    if (!dryRun) throw error;
    readExisting = false;
    console.log(`  (could not read ${COLLECTION}/: ${error.message.split('\n')[0]})`);
    console.log('  reporting on the file alone — counts below are of rows, not of writes');
  }

  if (showPrune && file !== 'catalog-import.json') {
    // --prune answers "what is in Firestore that this file no longer builds", which is only a
    // question when the file is the whole catalogue. Against a partial import it would list every
    // other object in the collection as stale, which reads as alarming and means nothing.
    console.log('  (--prune ignored: it only makes sense against the full catalogue)');
  } else if (showPrune) {
    const incoming = new Set(objects.map((object) => object.id));
    const stale = [...existing.keys()].filter((id) => !incoming.has(id));
    console.log(
      stale.length
        ? `  ${stale.length} in Firestore but not in this import (not deleted): ${stale.join(', ')}`
        : '  nothing stale',
    );
  }

  let created = 0;
  let updated = 0;
  let curatedKept = 0;
  const writes = [];

  for (const object of objects) {
    const previous = existing.get(object.id);
    const document = { ...object, updatedAt: now, updatedBy: 'catalog-import' };

    if (previous?.curated && !overwriteCurated) {
      // Hands off. See the header — this is somebody's judgement, not derived data.
      document.curated = previous.curated;
      curatedKept += 1;
    }
    if (previous) updated += 1;
    else created += 1;
    writes.push(document);
  }

  if (dryRun) {
    console.log(
      readExisting
        ? `✓ dry run: ${created} would be created, ${updated} updated`
        : `✓ dry run: ${writes.length} rows valid and ready to import`,
    );
    if (curatedKept) console.log(`  ${curatedKept} carry a curated block that would be preserved`);
    const sample = writes.slice(0, 5).map((o) => `${o.id} (${o.displayName})`);
    console.log(`  first few: ${sample.join(', ')}`);
    return;
  }

  for (let index = 0; index < writes.length; index += BATCH_LIMIT) {
    const batch = db.batch();
    for (const document of writes.slice(index, index + BATCH_LIMIT)) {
      batch.set(db.collection(COLLECTION).doc(document.id), document, { merge: true });
    }
    await batch.commit();
    process.stdout.write(`\r  written ${Math.min(index + BATCH_LIMIT, writes.length)}/${writes.length}`);
  }
  process.stdout.write('\n');

  console.log(`✓ ${created} created, ${updated} updated in ${COLLECTION}/`);
  if (curatedKept) {
    console.log(`  ${curatedKept} curated block${curatedKept === 1 ? '' : 's'} preserved`);
  }
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
});
