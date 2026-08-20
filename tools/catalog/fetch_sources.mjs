#!/usr/bin/env node
/**
 * Downloads the three source catalogues the importer is built from, into
 * `tools/catalog/.cache/` (gitignored — they are 38MB together and they are
 * somebody else's data, versioned upstream).
 *
 *   node tools/catalog/fetch_sources.mjs [--force]
 *
 * Nothing here is invented. Every position, magnitude and constellation in the
 * generated catalogue traces back to one of these files, which is the whole point:
 * a cue has to be *true* (PROGRESS §2), and a position recalled from memory is not
 * evidence. `build_catalog.mjs` refuses to run without them.
 *
 * Sources, and why each:
 *
 * - **OpenNGC** (`NGC.csv` + `addendum.csv`) — the maintained open revision of the
 *   NGC/IC catalogues, CC-BY-SA-4.0. Carries the Messier cross-reference column, so
 *   the Messier list is *derived* rather than transcribed. The addendum supplies the
 *   three Messier objects that have no NGC number at all: M40 (a double star),
 *   M45 (the Pleiades, catalogued as Melotte 22) and M102 (the historical dispute,
 *   recorded there as a duplicate of M101).
 * - **HYG v41** — Hipparcos/Yale/Gliese merged star database, CC-BY-SA-4.0. Supplies
 *   the IAU proper names, J2000 positions and magnitudes for every named star, and is
 *   also what the constellation and asterism positions are computed *from*, so those
 *   are measurements rather than estimates.
 *
 * The SHA-256 of each file is written to `.cache/SOURCES.json` and stamped into the
 * generated catalogue, so an object's provenance is answerable months later.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CACHE_DIR = join(HERE, '.cache');

export const SOURCES = [
  {
    file: 'NGC.csv',
    url: 'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv',
    what: 'OpenNGC — NGC/IC objects (CC-BY-SA-4.0)',
  },
  {
    file: 'addendum.csv',
    url: 'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/addendum.csv',
    what: 'OpenNGC addendum — non-NGC objects, incl. M40/M45/M102 (CC-BY-SA-4.0)',
  },
  {
    file: 'hygdata_v41.csv',
    url: 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv',
    what: 'HYG v41 — star database with IAU proper names (CC-BY-SA-4.0)',
  },
];

const force = process.argv.includes('--force');

async function main() {
  await mkdir(CACHE_DIR, { recursive: true });
  const manifest = {};

  for (const source of SOURCES) {
    const path = join(CACHE_DIR, source.file);
    if (existsSync(path) && !force) {
      console.log(`· ${source.file} already cached (--force to refetch)`);
    } else {
      process.stdout.write(`→ ${source.file} … `);
      const response = await fetch(source.url);
      if (!response.ok) {
        throw new Error(`${source.url} returned ${response.status} ${response.statusText}`);
      }
      const body = Buffer.from(await response.arrayBuffer());
      await writeFile(path, body);
      console.log(`${(body.length / 1e6).toFixed(1)} MB`);
    }
    const bytes = await readFile(path);
    manifest[source.file] = {
      url: source.url,
      what: source.what,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }

  await writeFile(join(CACHE_DIR, 'SOURCES.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`✓ ${SOURCES.length} sources cached in tools/catalog/.cache/`);
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
});
