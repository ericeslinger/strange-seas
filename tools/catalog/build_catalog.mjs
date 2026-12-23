#!/usr/bin/env node
/**
 * Builds `catalog-import.json` — the initial set of interesting objects — from the
 * catalogues cached by `fetch_sources.mjs` plus the hand-curated `asterisms.json`.
 *
 *   node tools/catalog/fetch_sources.mjs        # once
 *   node tools/catalog/build_catalog.mjs        # regenerates catalog-import.json
 *   node tools/catalog/build_catalog.mjs --report   # …and prints what it produced
 *
 * Four kinds come out of it:
 *
 * | kind          | count | where it comes from                                    |
 * |---------------|-------|--------------------------------------------------------|
 * | DEEP_SKY      |  110  | OpenNGC rows carrying a Messier number, + the addendum   |
 * | STAR          |  ~450 | HYG rows with an IAU proper name                        |
 * | CONSTELLATION |   88  | HYG members, aggregated (see representativePosition)     |
 * | ASTERISM      |  ~26  | asterisms.json members, aggregated the same way          |
 *
 * ## The design question this settles
 *
 * frontend/PLAN.md N3(a) left open how to give a *position* to something that is not
 * a point source. Both candidates it named are wrong in the same way. The brightest
 * star puts Orion on Rigel, in a corner of the shape. The boundary centroid puts it
 * in whatever empty patch the IAU's 1930 rectangles happen to enclose, which for a
 * long thin constellation like Hydra or Eridanus is nowhere anyone looks.
 *
 * What is used instead is a **brightness-weighted centroid of the visible pattern**:
 * the mean direction of the constellation's naked-eye stars, weighted toward the
 * bright ones but not dominated by them. Weighting is linear in magnitude rather than
 * in flux, which matters more than it sounds — flux weighting makes the brightest
 * star forty times the vote of a fourth-magnitude one and collapses straight back
 * into "the brightest star". Linear weighting keeps it around four times, so the
 * point lands where the eye actually goes.
 *
 * Directions are averaged as 3-D unit vectors, never as raw RA numbers, so a pattern
 * spanning 0h (Pisces, Pegasus, Cassiopeia) does not average to the far side of the
 * sky. That is not a hypothetical: naive RA averaging puts Pisces in Virgo.
 *
 * And because no single point is honest about a 100°-wide constellation, every
 * aggregate also carries `spanDegrees` — the angular distance from the centroid to
 * its furthest contributing member. The engine can then decide for itself whether
 * enough of a thing is above the horizon to be worth a cue, instead of trusting a
 * centre point that may be up while the shape is not. Nothing consumes it yet; it is
 * emitted because throwing it away here would make it unrecoverable later.
 *
 * ## What it deliberately does not do
 *
 * It does not invent. Every position, magnitude and constellation traces to a source
 * file whose SHA-256 is stamped into the output. Rows the sources leave blank are
 * dropped with a counted reason rather than filled in with a plausible number, and
 * `--report` prints those counts, because a silent drop and a bad guess look
 * identical downstream.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONSTELLATIONS, NGC_TYPES } from './constellations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, '.cache');
const OUT = join(HERE, 'catalog-import.json');

const DEG = Math.PI / 180;

/** Naked-eye cut for pattern membership. Fainter stars do not shape what people see. */
const PATTERN_MAG_LIMIT = 4.5;
/** If a constellation has fewer than this above the cut, take its brightest few instead. */
const MIN_PATTERN_MEMBERS = 3;
/** Above this radius an asterism is not big, it is wrong. See buildAsterisms. */
const MAX_ASTERISM_RADIUS_DEGREES = 55;

// ---------------------------------------------------------------------------
// Spherical helpers. RA is in sidereal hours throughout, matching SkyObject.
// ---------------------------------------------------------------------------

const toVector = (raHours, decDegrees) => {
  const ra = raHours * 15 * DEG;
  const dec = decDegrees * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
};

const toSpherical = ([x, y, z]) => {
  const length = Math.hypot(x, y, z);
  const decDegrees = Math.asin(z / length) / DEG;
  let raHours = Math.atan2(y, x) / DEG / 15;
  if (raHours < 0) raHours += 24;
  return { raHours, decDegrees };
};

const separationDegrees = (a, b) => {
  const la = Math.hypot(...a);
  const lb = Math.hypot(...b);
  const dot = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  return Math.acos(Math.min(1, Math.max(-1, dot))) / DEG;
};

const round = (value, places) => Number(value.toFixed(places));

/**
 * The mean direction of a set of stars, weighted toward the bright ones.
 *
 * See the header for why the weight is linear in magnitude rather than in flux, and
 * why the average is taken over vectors rather than over RA.
 */
function representativePosition(members) {
  const faintest = Math.max(...members.map((m) => m.magnitude));
  let sum = [0, 0, 0];
  for (const member of members) {
    // +0.5 keeps the faintest member's vote positive rather than zero: it is part of
    // the shape, just the least of it.
    const weight = faintest - member.magnitude + 0.5;
    const vector = toVector(member.raHours, member.decDegrees);
    sum = [sum[0] + vector[0] * weight, sum[1] + vector[1] * weight, sum[2] + vector[2] * weight];
  }
  const centre = toSpherical(sum);
  const centreVector = toVector(centre.raHours, centre.decDegrees);
  const spanDegrees = Math.max(
    ...members.map((m) => separationDegrees(centreVector, toVector(m.raHours, m.decDegrees))),
  );
  return { ...centre, spanDegrees };
}

// ---------------------------------------------------------------------------
// Source parsing
// ---------------------------------------------------------------------------

/** OpenNGC is semicolon-separated with no quoting; HYG is ordinary quoted CSV. */
function parseSemicolonCsv(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const columns = header.split(';');
  return lines.map((line) => {
    const cells = line.split(';');
    return Object.fromEntries(columns.map((name, index) => [name, (cells[index] ?? '').trim()]));
  });
}

function parseQuotedCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (quoted) {
      if (character === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') {
      row.push(cell);
      cell = '';
    } else if (character === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (character !== '\r') cell += character;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const columns = rows.shift();
  return rows.map((cells) => Object.fromEntries(columns.map((name, i) => [name, cells[i] ?? ''])));
}

/** OpenNGC positions are sexagesimal strings; everything downstream wants numbers. */
const raHoursFrom = (text) => {
  const [h, m, s] = text.split(':').map(Number);
  return h + m / 60 + s / 3600;
};

const decDegreesFrom = (text) => {
  const sign = text.trim().startsWith('-') ? -1 : 1;
  const [d, m, s] = text.replace(/^[+-]/, '').split(':').map(Number);
  return sign * (d + m / 60 + s / 3600);
};

// ---------------------------------------------------------------------------
// Naming
// ---------------------------------------------------------------------------

/**
 * OpenNGC's common-name field abbreviates constellations the way a catalogue does and
 * a narrator does not — "Small Sgr Star Cloud" has to become something sayable before
 * a TTS voice reads it aloud.
 */
const NAME_FIXES = [
  [/\bSgr\b/g, 'Sagittarius'],
  [/\bSco\b/g, 'Scorpius'],
  [/\bUMa\b/g, 'Ursa Major'],
  [/\bCVn\b/g, 'Canes Venatici'],
  [/\bLMC\b/g, 'Large Magellanic Cloud'],
  [/\bSMC\b/g, 'Small Magellanic Cloud'],
];

/**
 * Where OpenNGC's *first* common name is not the one an English narrator would use.
 *
 * The source lists several names per object and the first is not always the most
 * spoken one — M11 comes through as "Amas de l'Écu de Sobieski", which is correct,
 * French, and not what anybody listening to this app is expecting to hear.
 * Deliberately tiny: every entry here is a place the data is being overruled, so it
 * should stay short enough to read.
 */
const SPOKEN_NAME = {
  m11: 'the Wild Duck Cluster',
};

/**
 * Deep-sky display names take a leading article the way the existing catalogue writes
 * them ("the Andromeda Galaxy", "the Pleiades"), because that is how the narration
 * reads them. Proper nouns that already stand alone — a person's name, a possessive —
 * do not: "Bode's Galaxy", never "the Bode's Galaxy".
 */
function deepSkyDisplayName(commonName, messierLabel) {
  if (!commonName) return messierLabel;
  let name = commonName;
  for (const [pattern, replacement] of NAME_FIXES) name = name.replace(pattern, replacement);
  if (/^(the|a|an)\s/i.test(name)) return name;
  if (/'s\b/.test(name.split(' ')[0])) return name;
  return `the ${name}`;
}

const slug = (text) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// ---------------------------------------------------------------------------
// Priority
// ---------------------------------------------------------------------------

/**
 * A 0..1 hint for the human pruning this list, and nothing more.
 *
 * Eric's stated workflow is to read the generated file and delete the low-priority
 * rows, so this exists to make that sortable. It is explicitly *not* `appeal`, which
 * the engine uses to break scheduling ties: appeal says "given both are up, which
 * would you rather hear about", and priority says "is this worth writing a script for
 * at all". They correlate but they are not the same question, and collapsing them
 * would quietly hand editorial control to a brightness formula.
 */
function priorityFor({ kind, magnitude, appeal, named }) {
  // Brightness, normalised across the naked-eye-to-binocular range this product cares
  // about. Anything fainter than 10 is a photograph, not a thing overhead.
  const brightness = Math.max(0, Math.min(1, (10 - magnitude) / 11));
  const base = kind === 'STAR' ? brightness : 0.45 * brightness + 0.55 * appeal;
  // Having a name people use is the single best predictor that there is something to
  // say about it — which is what a narration script needs and a magnitude is not.
  return round(Math.max(0, Math.min(1, base + (named ? 0.12 : 0))), 3);
}

/**
 * The Moon and planets, from solar_system.json — hand-kept because no source
 * catalogue can produce them, and *positionless* because nothing fixed is
 * true of them: the engine computes where they are at plan time, and the
 * schema refuses a stored coordinate on these kinds. They were simply absent
 * from the first imports (this builder's sources are OpenNGC and HYG), which
 * silently dropped them out of the scriptwriting backlog when N7 switched
 * the gate from the static CATALOG to catalogObjects/ — noticed by Eric
 * looking for Mars, 2026-08-22.
 */
function buildSolarSystem(curated) {
  return curated.objects.map((entry) => {
    const priority = priorityFor({
      kind: entry.kind,
      magnitude: entry.magnitude,
      appeal: entry.appeal,
      named: true,
    });
    return {
      id: entry.id,
      displayName: entry.displayName,
      kind: entry.kind,
      magnitude: entry.magnitude,
      constellation: null,
      objectType: entry.objectType,
      // Moonlight cannot wash out the Moon, and the planets outshine it.
      washesOutUnderMoon: false,
      aliases: entry.aliases ?? [],
      catalog: {},
      appeal: entry.appeal,
      priority,
      source: 'solar-system',
    };
  });
}

// ---------------------------------------------------------------------------
// Tier — the scriptwriting-spend rank (Eric, 2026-08-21), replacing the old
// priority-derived core/strong/deep. Two independent axes multiply out to 1..6:
//
//   fame:        1 = a deep-sky object with a real name (and the Moon/planets,
//                    which are the sky most people actually know);
//                2 = a well-known star or pattern (well_known.json, or any
//                    star brighter than magnitude 1.5);
//                3 = the rest — the numbered Messiers, the lesser stars.
//   hemisphere:  +3 if it never rises usefully for North America.
//
// "Visible from North America at some point in the year" is dec ≥ −35°: that
// culminates ~15° up from the southern US, and it puts Fomalhaut and Antares
// north of the line while Canopus and the Southern Cross fall south of it.
// Unlike priority this is not a formula over brightness — it is a shelving
// decision about where the scriptgen budget goes first, which is why the fame
// half lives in an editable JSON file rather than in code.
// ---------------------------------------------------------------------------

const NORTH_VISIBLE_MIN_DEC = -35;

function tierForObject(object, wellKnown) {
  const fame = (() => {
    switch (object.kind) {
      case 'MOON':
      case 'PLANET':
        return 1;
      case 'DEEP_SKY': {
        // "Named" means the display name is more than the catalogue label —
        // "the Crab Nebula" rather than "M2". Carried non-Messier rows (the
        // Double Cluster kind) always have real names, so they land at 1 too.
        const label = object.catalog?.messier ?? object.catalog?.openngc;
        return label && object.displayName === label ? 3 : 1;
      }
      case 'STAR':
        return wellKnown.stars.has(object.displayName.toLowerCase()) || object.magnitude <= 1.5
          ? 2
          : 3;
      case 'CONSTELLATION':
        return wellKnown.constellations.has(object.displayName.toLowerCase()) ? 2 : 3;
      case 'ASTERISM':
        return wellKnown.asterisms.has(object.id) ? 2 : 3;
      default:
        return 3;
    }
  })();
  // The Moon and planets wander the ecliptic — no fixed declination, never
  // southern-only. Everything else shifts down three tiers below the line.
  const southernOnly =
    object.kind !== 'MOON' && object.kind !== 'PLANET' && object.decDegrees < NORTH_VISIBLE_MIN_DEC;
  return fame + (southernOnly ? 3 : 0);
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

function buildMessier(ngcRows, addendumRows, dropped, existingNames) {
  const objects = [];
  const seen = new Set();

  for (const row of [...ngcRows, ...addendumRows]) {
    const messierNumber = Number(row.M);
    if (!row.M || !Number.isFinite(messierNumber)) continue;
    // M102 is recorded in the addendum as a duplicate of M101 — the historical
    // dispute, not an error. Keeping both would narrate the same galaxy twice under
    // two names, so the duplicate row loses and the note travels with M101.
    if (row.Type === 'Dup') {
      dropped.push(`M${row.M}: duplicate entry (${row.Name})`);
      continue;
    }
    if (seen.has(messierNumber)) continue;

    const magnitude = Number(row['V-Mag'] || row['B-Mag']);
    if (!Number.isFinite(magnitude)) {
      dropped.push(`M${row.M}: no magnitude in the source`);
      continue;
    }
    seen.add(messierNumber);

    const label = `M${messierNumber}`;
    const id = `m${messierNumber}`;
    const commonName = (row['Common names'] || '').split(',')[0].trim();
    const type = NGC_TYPES[row.Type];
    const constellation = CONSTELLATIONS[row.Const]?.name ?? row.Const;

    // An object already in the shipped catalogue keeps the name it already has.
    // Narration is bound to scripts by id, so a rename orphans nothing — but fourteen
    // objects have scripts written about them today, and those scripts say "the Omega
    // Nebula" in their own text. Letting the importer quietly rename it to OpenNGC's
    // "Checkmark Nebula" would have the screen and the voice disagree.
    const displayName =
      existingNames.get(id) ?? SPOKEN_NAME[id] ?? deepSkyDisplayName(commonName, label);

    objects.push({
      id,
      displayName,
      kind: 'DEEP_SKY',
      raHours: round(raHoursFrom(row.RA), 5),
      decDegrees: round(decDegreesFrom(row.Dec), 5),
      magnitude: round(magnitude, 2),
      constellation,
      objectType: type?.label ?? row.Type,
      // The moon filter is about extended surface brightness, so it follows the type
      // rather than the kind: a globular cluster survives moonlight, a face-on galaxy
      // does not. The existing catalogue approximated this as "all deep sky"; the
      // source knows better, so use what it knows.
      washesOutUnderMoon: type?.extended ?? true,
      aliases: [label, row.Name, ...(commonName ? [commonName] : [])].filter(
        (alias, index, all) => alias && all.indexOf(alias) === index,
      ),
      catalog: { messier: label, openngc: row.Name },
      source: 'openngc',
    });
  }

  // Straight numeric order, so a human reading the file can see at a glance that
  // nothing between 1 and 110 is missing.
  objects.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return objects.map((object) => {
    const appeal = round(Math.max(0.2, Math.min(0.95, (11 - object.magnitude) / 11)), 2);
    const priority = priorityFor({
      kind: 'DEEP_SKY',
      magnitude: object.magnitude,
      appeal,
      named: object.displayName !== object.catalog.messier,
    });
    return { ...object, appeal, priority };
  });
}

function buildCaldwell(ngcRows, addendumRows, curated, dropped, existingNames) {
  const byName = new Map();
  for (const row of [...ngcRows, ...addendumRows]) {
    if (row.Name && row.RA && row.Dec) byName.set(row.Name.toUpperCase(), row);
  }

  const objects = [];
  for (const entry of curated) {
    const label = `C${entry.caldwell}`;
    const id = `c${entry.caldwell}`;
    const row = byName.get(entry.openngc.toUpperCase());
    if (!row) {
      dropped.push(`${label} (${entry.openngc}): not found in OpenNGC`);
      continue;
    }

    const rawMag = row['V-Mag'] || row['B-Mag'];
    const magnitude = rawMag ? Number(rawMag) : Number(entry.magnitudeFallback);
    if (!Number.isFinite(magnitude)) {
      dropped.push(`${label} (${entry.openngc}): no magnitude in OpenNGC or caldwell.json`);
      continue;
    }

    const type = NGC_TYPES[row.Type];
    const constellation = CONSTELLATIONS[row.Const]?.name ?? row.Const;
    const commonNames = (row['Common names'] || '')
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean);
    const displayName = existingNames.get(id) ?? entry.displayName;
    const aliases = [label, row.Name, ...(entry.aliases ?? []), ...commonNames].filter(
      (alias, index, all) => alias && all.indexOf(alias) === index,
    );

    const appeal = round(Math.max(0.2, Math.min(0.95, (11 - magnitude) / 11)), 2);
    const priority = priorityFor({
      kind: 'DEEP_SKY',
      magnitude,
      appeal,
      named: displayName !== label && !/^NGC\s+\d+$/i.test(displayName),
    });

    objects.push({
      id,
      displayName,
      kind: 'DEEP_SKY',
      raHours: round(raHoursFrom(row.RA), 5),
      decDegrees: round(decDegreesFrom(row.Dec), 5),
      magnitude: round(magnitude, 2),
      constellation,
      objectType: type?.label ?? row.Type,
      washesOutUnderMoon: type?.extended ?? true,
      aliases,
      catalog: { caldwell: label, openngc: row.Name },
      appeal,
      priority,
      source: 'openngc-caldwell',
    });
  }

  objects.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return objects;
}

function buildStars(hygRows, dropped, existingNames) {
  const stars = [];
  const used = new Set();

  for (const row of hygRows) {
    const proper = row.proper.trim();
    if (!proper || proper === 'Sol') continue;
    const magnitude = Number(row.mag);
    const raHours = Number(row.ra);
    const decDegrees = Number(row.dec);
    if (![magnitude, raHours, decDegrees].every(Number.isFinite)) {
      dropped.push(`star ${proper}: incomplete row in HYG`);
      continue;
    }

    let id = slug(proper);
    if (used.has(id)) {
      // Two stars share a proper name only where HYG carries a component split; the
      // constellation disambiguates and keeps the id stable across rebuilds.
      id = `${id}-${slug(row.con || 'x')}`;
      if (used.has(id)) {
        dropped.push(`star ${proper}: duplicate id ${id}`);
        continue;
      }
    }
    used.add(id);

    const appeal = round(Math.max(0.2, Math.min(0.95, (7 - magnitude) / 7)), 2);
    const priority = priorityFor({ kind: 'STAR', magnitude, appeal, named: true });
    const bayer = row.bayer && row.con ? `${row.bayer} ${row.con}` : null;

    stars.push({
      id,
      displayName: existingNames.get(id) ?? proper,
      kind: 'STAR',
      raHours: round(raHours, 5),
      decDegrees: round(decDegrees, 5),
      magnitude: round(magnitude, 2),
      constellation: CONSTELLATIONS[row.con]?.name ?? row.con ?? null,
      objectType: 'star',
      washesOutUnderMoon: false,
      aliases: [bayer].filter(Boolean),
      catalog: {
        hip: row.hip ? Number(row.hip) : null,
        hd: row.hd ? Number(row.hd) : null,
        bayer,
      },
      appeal,
      priority,
      
      source: 'hyg',
    });
  }

  stars.sort((a, b) => a.magnitude - b.magnitude);
  return stars;
}

/** Every HYG row that could take part in a pattern, indexed by both ways of naming one. */
function indexPatternStars(hygRows) {
  const byProper = new Map();
  const byBayer = new Map();
  for (const row of hygRows) {
    const magnitude = Number(row.mag);
    const raHours = Number(row.ra);
    const decDegrees = Number(row.dec);
    if (![magnitude, raHours, decDegrees].every(Number.isFinite)) continue;
    const star = { magnitude, raHours, decDegrees, con: row.con, proper: row.proper.trim() };
    if (star.proper) {
      const key = star.proper.toLowerCase();
      if (!byProper.has(key)) byProper.set(key, star);
    }
    if (row.bayer && row.con) {
      // HYG writes split Bayer letters with a hyphen — 'Gam-2 Del', 'Zet-1 Aqr'. Index
      // each star under both the exact designation with the hyphen dropped ('Gam2 Del')
      // and the bare letter ('Gam Del'), so a member list can name either. Where a
      // letter is shared, the brightest component wins: it is the one people see.
      const exact = `${row.bayer.replace('-', '')} ${row.con}`.toLowerCase();
      const bare = `${row.bayer.replace(/-?\d+$/, '')} ${row.con}`.toLowerCase();
      for (const key of new Set([exact, bare])) {
        const existing = byBayer.get(key);
        if (!existing || star.magnitude < existing.magnitude) byBayer.set(key, star);
      }
    }
  }
  return { byProper, byBayer };
}

function buildConstellations(hygRows, dropped) {
  const byConstellation = new Map();
  for (const row of hygRows) {
    const magnitude = Number(row.mag);
    const raHours = Number(row.ra);
    const decDegrees = Number(row.dec);
    if (!row.con || ![magnitude, raHours, decDegrees].every(Number.isFinite)) continue;
    if (!byConstellation.has(row.con)) byConstellation.set(row.con, []);
    byConstellation.get(row.con).push({ magnitude, raHours, decDegrees });
  }

  const objects = [];
  for (const [abbreviation, meta] of Object.entries(CONSTELLATIONS)) {
    const all = (byConstellation.get(abbreviation) ?? []).sort((a, b) => a.magnitude - b.magnitude);
    if (!all.length) {
      dropped.push(`constellation ${meta.name}: no stars found under '${abbreviation}'`);
      continue;
    }
    let members = all.filter((star) => star.magnitude <= PATTERN_MAG_LIMIT);
    if (members.length < MIN_PATTERN_MEMBERS) members = all.slice(0, MIN_PATTERN_MEMBERS);

    const position = representativePosition(members);
    const brightest = members[0].magnitude;
    // Integrated naked-eye light: how much of the sky's brightness this pattern is,
    // which is the closest thing to a measurement of "prominent". Emitted alongside
    // the hand-set appeal so the two can be compared rather than conflated.
    const prominence = members.reduce((total, star) => total + 10 ** (-0.4 * star.magnitude), 0);
    const priority = priorityFor({
      kind: 'CONSTELLATION',
      magnitude: brightest,
      appeal: meta.appeal,
      named: true,
    });

    objects.push({
      id: `con-${slug(meta.name)}`,
      displayName: meta.name,
      kind: 'CONSTELLATION',
      raHours: round(position.raHours, 5),
      decDegrees: round(position.decDegrees, 5),
      // The magnitude of the star you find it by. A pattern has no single brightness,
      // and the anchor is the honest scalar: if the brightest member is lost, the
      // shape is unfindable regardless of what the rest are doing.
      magnitude: round(brightest, 2),
      constellation: meta.name,
      objectType: 'constellation',
      washesOutUnderMoon: false,
      spanDegrees: round(position.spanDegrees, 2),
      memberCount: members.length,
      prominence: round(prominence, 4),
      aliases: [abbreviation],
      catalog: { iau: abbreviation },
      appeal: meta.appeal,
      priority,
      
      source: 'hyg-aggregate',
    });
  }

  objects.sort((a, b) => b.prominence - a.prominence);
  return objects;
}

function buildAsterisms(hygRows, curated, dropped) {
  const { byProper, byBayer } = indexPatternStars(hygRows);
  const objects = [];

  for (const entry of curated) {
    const base = {
      id: entry.id,
      displayName: entry.displayName,
      kind: 'ASTERISM',
      constellation: entry.constellation,
      objectType: 'asterism',
      washesOutUnderMoon: false,
      aliases: entry.aliases ?? [],
      catalog: {},
      appeal: entry.appeal,
      source: 'asterism',
      ...(entry.note ? { note: entry.note } : {}),
    };

    if (entry.positionOverride) {
      const { raHours, decDegrees, magnitude, spanDegrees } = entry.positionOverride;
      const priority = priorityFor({
        kind: 'ASTERISM',
        magnitude,
        appeal: entry.appeal,
        named: true,
      });
      objects.push({
        ...base,
        raHours,
        decDegrees,
        magnitude,
        spanDegrees,
        memberCount: 0,
        priority,
        
        source: 'asterism-override',
      });
      continue;
    }

    const members = [];
    const missing = [];
    for (const name of entry.members) {
      const star = byProper.get(name.toLowerCase()) ?? byBayer.get(name.toLowerCase());
      if (star) members.push(star);
      else missing.push(name);
    }
    if (missing.length) {
      // Loud, and fatal for this entry. A four-star square computed from three stars
      // is a wrong position rather than a rough one, and it would look perfectly
      // reasonable in the output file.
      dropped.push(`asterism ${entry.id}: unresolved member(s) ${missing.join(', ')}`);
      continue;
    }

    const position = representativePosition(members);

    // A member that resolved to the *wrong* star is the failure mode the unresolved
    // check above cannot see, and it is not hypothetical: HYG's 'Gienah' is Gamma
    // Corvi, so naming it in the Northern Cross silently pulled a star a hundred
    // degrees away into Cygnus's shape and produced a perfectly plausible-looking
    // position in the middle of nowhere. The widest real pattern in this file is the
    // Winter Hexagon, measured at 43°, so the bar sits above that with room to spare
    // and still catches an error of the ~100° kind, which is what these are.
    if (position.spanDegrees > MAX_ASTERISM_RADIUS_DEGREES) {
      const outlier = members
        .map((m) => ({
          name: `${m.proper || 'unnamed'} (${m.con})`,
          away: separationDegrees(
            toVector(position.raHours, position.decDegrees),
            toVector(m.raHours, m.decDegrees),
          ),
        }))
        .sort((a, b) => b.away - a.away)[0];
      dropped.push(
        `asterism ${entry.id}: spans ${position.spanDegrees.toFixed(0)}° — ` +
          `${outlier.name} is ${outlier.away.toFixed(0)}° from the centre, so a member ` +
          `probably resolved to the wrong star`,
      );
      continue;
    }

    const brightest = Math.min(...members.map((m) => m.magnitude));
    const faintest = Math.max(...members.map((m) => m.magnitude));
    const priority = priorityFor({
      kind: 'ASTERISM',
      magnitude: brightest,
      appeal: entry.appeal,
      named: true,
    });

    objects.push({
      ...base,
      raHours: round(position.raHours, 5),
      decDegrees: round(position.decDegrees, 5),
      magnitude: round(brightest, 2),
      // Unlike a constellation, an asterism's membership is exactly known — so the
      // faintest member is meaningful, and it is the real test of whether the whole
      // pattern is visible. Sleep mode ignores magnitude entirely, so this only ever
      // matters to the stargazing filter.
      patternMagnitude: round(faintest, 2),
      spanDegrees: round(position.spanDegrees, 2),
      memberCount: members.length,
      members: entry.members,
      priority,
      
    });
  }

  objects.sort((a, b) => b.priority - a.priority);
  return objects;
}

// ---------------------------------------------------------------------------

function assertSane(objects) {
  const problems = [];
  const ids = new Set();
  for (const object of objects) {
    if (ids.has(object.id)) problems.push(`duplicate id ${object.id}`);
    ids.add(object.id);
    const solarSystem = object.kind === 'MOON' || object.kind === 'PLANET';
    if (solarSystem) {
      // These move: the engine computes their positions at plan time, and a
      // fixed coordinate written here would shadow it with a lie. The schema
      // enforces the same rule; this catches it before the importer does.
      if (object.raHours != null || object.decDegrees != null) {
        problems.push(`${object.id}: solar-system rows must not carry a position`);
      }
    } else {
      if (!(object.raHours >= 0 && object.raHours <= 24)) {
        problems.push(`${object.id}: raHours ${object.raHours} out of range`);
      }
      if (!(object.decDegrees >= -90 && object.decDegrees <= 90)) {
        problems.push(`${object.id}: decDegrees ${object.decDegrees} out of range`);
      }
      // A source row must not shadow a solar-system id with fixed coordinates —
      // SkyObject.init requires exactly one of (body, coordinates), and these
      // ids belong to the positionless rows from solar_system.json.
      if (['moon', 'sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'].includes(object.id)) {
        problems.push(`${object.id}: a fixed-position row is shadowing a solar-system id`);
      }
    }
    if (!Number.isFinite(object.magnitude)) problems.push(`${object.id}: magnitude is not a number`);
    if (!object.displayName) problems.push(`${object.id}: no displayName`);
  }
  return problems;
}

async function main() {
  for (const file of ['NGC.csv', 'addendum.csv', 'hygdata_v41.csv']) {
    if (!existsSync(join(CACHE, file))) {
      throw new Error(`missing ${file} — run: node tools/catalog/fetch_sources.mjs`);
    }
  }

  const [ngcText, addendumText, hygText, curatedText, caldwellText] = await Promise.all([
    readFile(join(CACHE, 'NGC.csv'), 'utf8'),
    readFile(join(CACHE, 'addendum.csv'), 'utf8'),
    readFile(join(CACHE, 'hygdata_v41.csv'), 'utf8'),
    readFile(join(HERE, 'asterisms.json'), 'utf8'),
    readFile(join(HERE, 'caldwell.json'), 'utf8'),
  ]);
  const sources = JSON.parse(await readFile(join(CACHE, 'SOURCES.json'), 'utf8'));

  const ngcRows = parseSemicolonCsv(ngcText);
  const addendumRows = parseSemicolonCsv(addendumText);
  const hygRows = parseQuotedCsv(hygText);
  const curated = JSON.parse(curatedText).asterisms;
  const caldwellCurated = JSON.parse(caldwellText).caldwell;
  const solarSystemCurated = JSON.parse(await readFile(join(HERE, 'solar_system.json'), 'utf8'));

  // The shipped catalogue's own display names, so the importer never renames an
  // object somebody has already written a script about. Absent on a fresh clone that
  // has not run `:sky:exportCatalog`, which is fine — it only ever adds constraints.
  const existingNames = new Map();
  let shipped = [];
  try {
    shipped = JSON.parse(
      await readFile(join(HERE, '..', '..', 'packages', 'schema', 'src', 'catalog.json'), 'utf8'),
    );
    for (const object of shipped) existingNames.set(object.id, object.displayName);
  } catch {
    console.warn('· packages/schema/src/catalog.json not readable — no name pinning, no carry-over');
  }

  const dropped = [];
  const solarSystem = buildSolarSystem(solarSystemCurated);
  const messier = buildMessier(ngcRows, addendumRows, dropped, existingNames);
  const caldwell = buildCaldwell(ngcRows, addendumRows, caldwellCurated, dropped, existingNames);
  const stars = buildStars(hygRows, dropped, existingNames);
  const constellations = buildConstellations(hygRows, dropped);
  const asterisms = buildAsterisms(hygRows, curated, dropped);
  const objects = [...solarSystem, ...messier, ...caldwell, ...stars, ...constellations, ...asterisms];

  // An import that silently loses a live object is a regression, not an import. The
  // shipped catalogue holds things these four sources cannot produce — the Double
  // Cluster has no Messier number and is not a named star — so anything already live
  // and still missing is carried over verbatim rather than dropped. Solar-system
  // bodies are excluded because the engine computes those from Astronomy Engine and
  // must not be handed a fixed position (SkyObject requires one or the other).
  // `:sky:exportCatalog` writes identity and weights but not coordinates — the app
  // never needed them, since it has SkyCatalog compiled in. So a carried object's
  // position has to be looked up in OpenNGC by its catalogue designation rather than
  // copied across, and one that cannot be found is reported instead of emitted: a row
  // with no position would pass straight through to Firestore as a cue that can never
  // be true.
  const openNgcById = new Map();
  for (const row of [...ngcRows, ...addendumRows]) {
    if (row.RA && row.Dec) openNgcById.set(slug(row.Name), row);
  }

  const produced = new Set(objects.map((object) => object.id));
  const carried = [];
  for (const object of shipped) {
    if (produced.has(object.id)) continue;
    if (object.kind === 'MOON' || object.kind === 'PLANET') continue;

    // OpenNGC zero-pads its designations ('NGC0869'), the catalogue does not ('ngc869').
    const row =
      openNgcById.get(object.id) ??
      openNgcById.get(object.id.replace(/^(ngc|ic)(\d+)$/, (_, prefix, digits) => `${prefix}${digits.padStart(4, '0')}`));
    if (!row) {
      dropped.push(`${object.id}: in the shipped catalogue but no source row carries a position`);
      continue;
    }

    const type = NGC_TYPES[row.Type];
    const priority = priorityFor({
      kind: object.kind,
      magnitude: object.magnitude,
      appeal: object.appeal ?? 0.5,
      named: true,
    });
    carried.push({
      id: object.id,
      displayName: object.displayName,
      kind: object.kind,
      raHours: round(raHoursFrom(row.RA), 5),
      decDegrees: round(decDegreesFrom(row.Dec), 5),
      magnitude: object.magnitude,
      constellation: object.constellation ?? CONSTELLATIONS[row.Const]?.name ?? null,
      objectType: type?.label ?? row.Type,
      washesOutUnderMoon: object.washesOutUnderMoon ?? type?.extended ?? true,
      aliases: [row.Name, ...(row['Common names'] || '').split(',').map((n) => n.trim())].filter(
        (alias, index, all) => alias && all.indexOf(alias) === index,
      ),
      catalog: { openngc: row.Name },
      appeal: object.appeal ?? 0.5,
      priority,
      
      source: 'shipped-catalog',
    });
  }
  if (carried.length) {
    console.log(
      `  carried ${carried.length} from the shipped catalogue that no source reproduces: ` +
        carried.map((object) => object.id).join(', '),
    );
    objects.push(...carried);
  }

  // M102 has no row of its own: the addendum records it as a duplicate of M101, which
  // is the historical dispute rather than a gap. Keeping it as an alias means a script
  // or a note that says "M102" still finds the galaxy it means.
  const m101 = objects.find((object) => object.id === 'm101');
  if (m101 && !m101.aliases.includes('M102')) m101.aliases.push('M102');

  // Tier is applied in one pass over the finished set, not per builder: the
  // fame list is one file, and every kind goes through the same two axes.
  const wellKnownRaw = JSON.parse(await readFile(join(HERE, 'well_known.json'), 'utf8'));
  const wellKnown = {
    stars: new Set(wellKnownRaw.stars.map((name) => name.toLowerCase())),
    constellations: new Set(wellKnownRaw.constellations.map((name) => name.toLowerCase())),
    asterisms: new Set(wellKnownRaw.asterisms),
  };
  for (const object of objects) object.tier = tierForObject(object, wellKnown);

  const problems = assertSane(objects);
  if (problems.length) {
    console.error('✗ the generated catalogue is not sane:');
    for (const problem of problems) console.error(`  · ${problem}`);
    process.exitCode = 1;
    return;
  }

  const payload = {
    _comment: [
      'GENERATED by tools/catalog/build_catalog.mjs — read it, prune it, then import it.',
      'Deleting objects here is the intended way to drop them; the importer imports',
      'exactly what this file contains. Rebuilding overwrites those deletions, so',
      'prefer the importer flags (--min-priority, --tier, --kind) for anything you',
      'want to survive a rebuild.',
      'Positions are J2000. raHours is sidereal hours 0..24, matching SkyObject.',
    ],
    generatedFrom: sources,
    counts: {
      total: objects.length,
      solarSystem: solarSystem.length,
      deepSky: messier.length + caldwell.length,
      messier: messier.length,
      caldwell: caldwell.length,
      stars: stars.length,
      constellations: constellations.length,
      asterisms: asterisms.length,
      carriedFromShippedCatalog: carried.length,
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6].map((tier) => [
          `tier${tier}`,
          objects.filter((o) => o.tier === tier).length,
        ]),
      ),
    },
    dropped,
    objects,
  };

  const json = `${JSON.stringify(payload, null, 2)}\n`;
  await writeFile(OUT, json);

  console.log(`✓ ${objects.length} objects → tools/catalog/catalog-import.json`);
  console.log(
    `  ${solarSystem.length} solar-system · ${messier.length} Messier · ${caldwell.length} Caldwell · ${stars.length} named stars · ` +
      `${constellations.length} constellations · ${asterisms.length} asterisms`,
  );
  console.log(
    `  tiers: ${[1, 2, 3, 4, 5, 6]
      .map((tier) => `${payload.counts[`tier${tier}`]} t${tier}`)
      .join(', ')}`,
  );
  console.log(`  digest ${createHash('sha256').update(json).digest('hex').slice(0, 16)}`);
  if (dropped.length) {
    console.log(`  ${dropped.length} dropped (listed in the file under "dropped"):`);
    for (const reason of dropped.slice(0, 12)) console.log(`    · ${reason}`);
    if (dropped.length > 12) console.log(`    · …and ${dropped.length - 12} more`);
  }

  if (process.argv.includes('--report')) {
    for (const tier of [1, 2, 3, 4, 5, 6]) {
      const inTier = objects.filter((o) => o.tier === tier);
      if (!inTier.length) continue;
      const shown = inTier.sort((a, b) => b.priority - a.priority).slice(0, 15);
      console.log(
        `\ntier ${tier} (${inTier.length}): ${shown.map((o) => o.displayName).join(', ')}` +
          (inTier.length > shown.length ? ', …' : ''),
      );
    }
  }
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
});
