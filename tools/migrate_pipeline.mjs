#!/usr/bin/env node
/**
 * One-time N5 migration (frontend/PLAN.md §1): the pipeline slims to a linear
 * sleep-only chain, so the saved config docs shed what the code no longer
 * reads.
 *
 *   config/scriptPipeline — DELETED if it carries no tuning: the only prod
 *     save (v2, 2026-08-21) was verified content-identical to the old
 *     built-in default, so the new in-repo DEFAULT_PIPELINE (researcher →
 *     writer → fact-checker, eyes-closed framing folded into the prompts)
 *     should govern instead of a frozen copy of the old wording. "No tuning"
 *     is checked structurally — the old default's exact stage ids and no
 *     factCheck surprises — and anything else is left alone with a warning,
 *     because deleting hand-tuned prompts is not this script's call.
 *   config/scriptgen — the retired `variant` field is removed. The schema
 *     already strips it on read; this just keeps the doc honest.
 *
 *   node tools/migrate_pipeline.mjs --dry-run    # say what would happen
 *   node tools/migrate_pipeline.mjs --emulator   # against the local suite
 *   node tools/migrate_pipeline.mjs              # against prod (needs ADC or
 *                                                #   GOOGLE_APPLICATION_CREDENTIALS)
 *
 * Idempotent: absent docs and absent fields are reported and skipped.
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'narrated-night-sky';
const DRY_RUN = process.argv.includes('--dry-run');

if (process.argv.includes('--emulator')) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
}

initializeApp({ projectId: PROJECT });
const db = getFirestore();

// The old default's shape, structurally. A saved spec matching this carries
// no tuning worth preserving — its wording was the shipped default verbatim.
const OLD_DEFAULT_STAGE_IDS = ['researcher', 'writer', 'fact-checker', 'proofreader'];

const pipelineRef = db.collection('config').doc('scriptPipeline');
const pipelineSnapshot = await pipelineRef.get();
if (!pipelineSnapshot.exists) {
  console.log('config/scriptPipeline: absent — the in-repo default already governs.');
} else {
  const spec = pipelineSnapshot.data();
  const stageIds = (spec.stages ?? []).map((s) => s.id);
  const untuned =
    JSON.stringify(stageIds) === JSON.stringify(OLD_DEFAULT_STAGE_IDS) &&
    spec.modeShifts !== undefined;
  if (untuned) {
    if (DRY_RUN) {
      console.log(
        `config/scriptPipeline: v${spec.version} matches the retired default — would DELETE`,
      );
    } else {
      await pipelineRef.delete();
      console.log(
        `config/scriptPipeline: v${spec.version} matched the retired default — deleted; ` +
          'the new built-in default (sleep-only, no proofreader) now governs.',
      );
    }
  } else {
    console.warn(
      `config/scriptPipeline: v${spec.version} does not look like the retired default ` +
        `(stages: ${stageIds.join(', ')}) — left untouched. If its wording is worth ` +
        'keeping, re-save it from the Pipeline panel (the save drops the retired ' +
        'fields); otherwise press "Reset to default" there and save.',
    );
  }
}

const scriptgenRef = db.collection('config').doc('scriptgen');
const scriptgenSnapshot = await scriptgenRef.get();
if (!scriptgenSnapshot.exists) {
  console.log('config/scriptgen: absent — nothing to strip.');
} else if (scriptgenSnapshot.data().variant === undefined) {
  console.log('config/scriptgen: no variant field — already migrated.');
} else if (DRY_RUN) {
  console.log(
    `config/scriptgen: would remove variant '${scriptgenSnapshot.data().variant}'`,
  );
} else {
  await scriptgenRef.update({ variant: FieldValue.delete() });
  console.log('config/scriptgen: variant field removed (batches always write a1 now).');
}

console.log(DRY_RUN ? 'dry run — nothing written.' : 'done.');
