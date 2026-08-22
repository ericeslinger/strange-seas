#!/usr/bin/env node
/**
 * Fetches research source texts for catalog objects into Firestore at
 * `research/{objectId}/sources/{sourceId}` (schema: ResearchSourceDoc). The
 * scriptwriting worker hands these to the researcher and fact-checker as
 * {{sources}}, so pipeline claims become checkable against a recorded
 * snapshot instead of against model memory.
 *
 *   node tools/research/fetch_research.mjs --dry-run                # plan only, no network
 *   node tools/research/fetch_research.mjs --tier 1 --limit 5       # start small
 *   node tools/research/fetch_research.mjs --only vega,m11,mars     # specific objects
 *   node tools/research/fetch_research.mjs --source wikipedia       # one source everywhere
 *   node tools/research/fetch_research.mjs --tier 1,2               # the spend tiers
 *   node tools/research/fetch_research.mjs --emulator
 *
 * ## Deliberately slow
 *
 * Every network request waits DELAY_MS (default 2500, `--delay-ms` to change)
 * behind the previous one, globally — one crawler, one request in flight,
 * ever. At ~2 requests per object this is minutes per tier, not seconds, and
 * that is the point: these are small volunteer-run and public-agency servers,
 * and the whole catalogue only ever needs fetching once. Re-runs are cheap
 * because anything fetched within --refresh-days (default 120) is skipped
 * without a request.
 *
 * Failures are per-object-per-source: recorded in the summary, never written
 * to Firestore, never fatal to the rest of the run.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { ResearchSourceDoc } from '@nightsky/schema';

import { SOURCES } from './sources.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = 'narrated-night-sky';
/** Kept under the schema's 200k cap and well under Firestore's 1 MiB doc ceiling. */
const MAX_TEXT_CHARS = 60_000;
/** Wikimedia policy asks for an identifying UA; the repo is the contact. */
const USER_AGENT =
  'StrangeSeas-research-fetch/1.0 (+https://github.com/ericeslinger/narrated_night_sky)';

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const value = (flag, fallback = null) => {
  const index = argv.indexOf(flag);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

const dryRun = has('--dry-run');
const only = value('--only')?.split(',').map((s) => s.trim());
const sourceFilter = value('--source')?.split(',').map((s) => s.trim());
const tiers = value('--tier')?.split(',').map((s) => Number(s.trim()));
const kinds = value('--kind')?.split(',').map((s) => s.trim().toUpperCase());
const limit = value('--limit') ? Number(value('--limit')) : null;
const refreshDays = value('--refresh-days') ? Number(value('--refresh-days')) : 120;
const delayMs = value('--delay-ms') ? Number(value('--delay-ms')) : 2500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The one gate every request goes through — global, sequential, slow. */
let lastRequestAt = 0;
async function get(url) {
  const wait = lastRequestAt + delayMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  lastRequestAt = Date.now();
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return response.text();
}

async function main() {
  const catalog = JSON.parse(
    await readFile(join(HERE, '..', 'catalog', 'catalog-import.json'), 'utf8'),
  );

  let objects = catalog.objects;
  if (only) objects = objects.filter((o) => only.includes(o.id));
  if (tiers) objects = objects.filter((o) => tiers.includes(o.tier));
  if (kinds) objects = objects.filter((o) => kinds.includes(o.kind));
  if (limit != null) objects = objects.slice(0, limit);

  const sources = sourceFilter
    ? SOURCES.filter((s) => sourceFilter.includes(s.id))
    : SOURCES;
  if (!objects.length || !sources.length) {
    console.error('✗ the filters selected nothing — refusing to run');
    process.exitCode = 1;
    return;
  }

  const work = [];
  for (const object of objects) {
    for (const source of sources) {
      if (source.appliesTo(object)) work.push({ object, source });
    }
  }
  console.log(
    `${dryRun ? 'would fetch' : 'fetching'} up to ${work.length} source pages for ` +
      `${objects.length} objects (${sources.map((s) => s.id).join(', ')}) — ` +
      `≥${delayMs}ms between requests, skipping anything fresher than ${refreshDays} days`,
  );
  if (dryRun) {
    for (const { object, source } of work.slice(0, 30)) {
      console.log(`  · ${object.id} × ${source.id}`);
    }
    if (work.length > 30) console.log(`  · …and ${work.length - 30} more`);
    return;
  }

  if (has('--emulator')) process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  initializeApp({ projectId: PROJECT });
  const db = getFirestore();

  const cutoff = new Date(Date.now() - refreshDays * 24 * 60 * 60 * 1000).toISOString();
  let written = 0;
  let fresh = 0;
  let unchanged = 0;
  const failures = [];

  for (const { object, source } of work) {
    const ref = db
      .collection('research').doc(object.id)
      .collection('sources').doc(source.id);
    const existing = (await ref.get()).data();
    if (existing?.fetchedAt && existing.fetchedAt > cutoff) {
      fresh += 1;
      continue;
    }

    try {
      const fetched = await source.fetch(object, get);
      // The wrong-page guard: a redirect to a homepage or an error shell
      // passes every length check and poisons the fact-checker with
      // confident irrelevance (the NSSDC host did exactly this — every path
      // 301'd to the same archive-status page). A page that never mentions
      // the object by any of its names is not about the object.
      const names = [
        object.displayName.replace(/^the\s+/i, ''),
        ...(object.aliases ?? []),
        ...Object.values(object.catalog ?? {}).filter((v) => v != null).map(String),
      ].filter((name) => name.length >= 3);
      const haystack = fetched.text.toLowerCase();
      if (!names.some((name) => haystack.includes(name.toLowerCase()))) {
        throw new Error(`page at ${fetched.url} never mentions ${object.displayName} — wrong page?`);
      }
      const text = fetched.text.slice(0, MAX_TEXT_CHARS).trim();
      const contentHash = createHash('sha256').update(text).digest('hex').slice(0, 16);
      const doc = ResearchSourceDoc.parse({
        objectId: object.id,
        sourceId: source.id,
        url: fetched.url,
        ...(fetched.title ? { title: fetched.title } : {}),
        text,
        contentHash,
        textCharacters: text.length,
        fetchedAt: new Date().toISOString(),
      });
      await ref.set(doc);
      written += 1;
      if (existing?.contentHash === contentHash) unchanged += 1;
      console.log(
        `  ✓ ${object.id} × ${source.id}: ${text.length} chars` +
          (existing ? (existing.contentHash === contentHash ? ' (unchanged)' : ' (updated)') : ''),
      );
    } catch (error) {
      failures.push(`${object.id} × ${source.id}: ${error.message}`);
      console.log(`  ✗ ${object.id} × ${source.id}: ${error.message}`);
    }
  }

  console.log(
    `✓ done: ${written} written (${unchanged} unchanged), ${fresh} skipped as fresh, ` +
      `${failures.length} failed`,
  );
  if (failures.length) {
    console.log('  failures (re-run picks these up; nothing partial was written):');
    for (const failure of failures) console.log(`    · ${failure}`);
  }
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
});
