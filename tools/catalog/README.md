# The catalog importer

Builds the initial set of interesting objects — every Messier object, the IAU named
stars, the 88 constellations and a curated set of asterisms — and imports them into
Firestore as `catalogObjects/{id}`.

This is **N3** from `frontend/PLAN.md` §1, and it settles the design question that was
booked with it. See "the design question this settles" in `build_catalog.mjs`.

## Running it

```sh
node tools/catalog/fetch_sources.mjs          # once — downloads 38MB into .cache/
node tools/catalog/build_catalog.mjs --report # regenerates catalog-import.json
$EDITOR tools/catalog/catalog-import.json     # read it. delete what you do not want.
node tools/catalog/import_catalog.mjs --dry-run
node tools/catalog/import_catalog.mjs         # needs your Firebase credentials
```

`import_catalog.mjs` uses the Admin SDK, so it authenticates the way every other tool
in `tools/` does — application default credentials from `gcloud auth application-default
login`, or `GOOGLE_APPLICATION_CREDENTIALS`. Add `--emulator` to point it at a local
Firestore instead.

### Importing less than all of it

688 objects is a lot, and most of them are faint. Deleting rows from
`catalog-import.json` works and is the bluntest option, but a rebuild overwrites those
deletions — so for anything you want to keep, prefer the filters:

```sh
node tools/catalog/import_catalog.mjs --tier core            # 320 — the ones with names
node tools/catalog/import_catalog.mjs --kind DEEP_SKY,STAR   # skip the patterns
node tools/catalog/import_catalog.mjs --min-priority 0.55
node tools/catalog/import_catalog.mjs --max-south -35        # things that rise at 37°N
node tools/catalog/import_catalog.mjs --prune                # what is in Firestore and not here
```

`--max-south` is worth a thought. Roughly 90 of these never clear the horizon from
northern California; they are kept in the generated file because the catalogue is not
supposed to encode one observer's latitude, but there is no point writing scripts for
them yet.

## What is in each file

| file | |
|---|---|
| `fetch_sources.mjs` | Downloads OpenNGC + HYG into `.cache/` and records their SHA-256. |
| `constellations.mjs` | The 88 IAU abbreviation → name table, and OpenNGC's type codes. |
| `asterisms.json` | **Hand-authored.** Membership lists — the one thing no catalogue supplies. |
| `build_catalog.mjs` | Derives everything else and writes `catalog-import.json`. |
| `catalog-import.json` | **Generated, committed.** The thing to read and prune. |
| `import_catalog.mjs` | Validates the whole file, then writes `catalogObjects/`. |

The document shape is `catalogObjectSchema` in `packages/schema/src/catalog-objects.ts`,
and the importer refuses to write anything if a single row fails it.

## Where the numbers come from

Nothing here is recalled or estimated. Every position and magnitude traces to
[OpenNGC](https://github.com/mattiaverga/OpenNGC) or the
[HYG database](https://github.com/astronexus/HYG-Database) (both CC-BY-SA-4.0), whose
digests are stamped into `generatedFrom` in the output. The parts that are *derived* —
constellation and asterism positions — are computed from those sources' star positions,
so they are measurements too, just aggregated ones.

Two cross-checks that the pipeline is not lying:

- Regenerating reproduces every position in the shipped `packages/schema/src/catalog.json`
  to rounding. That catalogue was hand-written from other sources, so agreement across
  55 objects is independent confirmation rather than a tautology.
- The 0h wrap-around cases come out right — Pisces at 0.53h, Cassiopeia at 0.96h,
  Pegasus at 22.65h — which is the failure naive RA averaging produces, and it puts
  Pisces in Virgo.

Two objects deserve their footnote:

- **M102** has no row of its own. The addendum records it as a duplicate of M101,
  which is the historical dispute, not a gap in the data. It survives as an alias on
  `m101`, so a note or a script that says "M102" still resolves.
- **The Double Cluster** (`ngc869`) has no Messier number and is not a named star, so
  none of the four builders produces it — but it is in the shipped catalogue, and an
  import that silently dropped a live object would be a regression. It is carried over
  explicitly, with its position looked up in OpenNGC because `:sky:exportCatalog`
  writes identity and weights but not coordinates.

## What this does *not* do

**It does not touch `:sky`.** The app still plans from `SkyCatalog.kt` compiled into the
engine, and this collection is not wired into it. Two of the four kinds it produces —
`CONSTELLATION` and `ASTERISM` — have no counterpart in `ObjectKind` at all, and adding
them is an engine decision rather than a mechanical one: an extended object is not a
point, so the planner has to decide what "above the altitude floor" means for a shape
that is half up. That is what `spanDegrees` is emitted for, and nothing reads it yet.

So the honest description of what lands in Firestore today is **the scriptwriting
backlog**, which is what `frontend/PLAN.md` N3(b) anticipated: once the catalogue grows,
Health's "silent objects" list is correctly hundreds long and should be presented as a
queue rather than an error. Wiring the console's Health and Writer panels to read
`catalogObjects/` instead of the static `CATALOG` import is the follow-on, and it is not
done here.

**It does not delete.** `--prune` reports what is in Firestore and no longer in the
import; removing it stays a human decision.
