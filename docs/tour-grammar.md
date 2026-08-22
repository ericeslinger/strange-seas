# The tour grammar

*Settled 2026-08-22 (PLAN N13 step 1). This is the paper design that decides what the corpus must
contain and what gets pre-rendered; the engine half is `:sky`, the assembly half is `:app`, and
neither should be built until the shape below is agreed. Read `docs/architecture.md` first — the
planner samples rather than searches, and that is still true here.*

A night is not fourteen unrelated narrations spread evenly across eight hours. It is an opening,
and then a small number of **tours**: point the mind's eye somewhere, let the music hold it there,
then say three to five things about that patch of sky before letting it go.

## 1. The grammar

```
SESSION
  ├─ music starts                                        (~15 s alone)
  ├─ OPENING          fixture: fx-open                   (~45 s)
  ├─ music                                               (opening gap, default 4 min)
  └─ TOUR × n  ──────────────────────────────────────────────────────────────────
       ├─ DIRECTION   fixture: fx-dir-<slot>             (~10 s)
       ├─ music                                          (hold gap, default 60 s)
       ├─ SETTLE      fixture: fx-settle                 (~3 s)
       ├─ ANCHOR      script:  the constellation itself  (~90 s)
       ├─ music                                          (within gap, default 3 min)
       ├─ TRANSITION  fixture: fx-transition-within      (~6 s)
       ├─ MEMBER      script:  an object inside it       (~90 s)
       ├─ … music / transition / member, to objectsPerTour
       ├─ RELEASE     fixture: fx-release                (~8 s)
       └─ music                                          (between gap, default 8 min)
```

Between tours the engine may emit an **interlude**: one planet, with its own direction fixture and
no members. A wanderer is not a member of a shape, and the tour's premise is that the neighbourhood
holds still.

At the defaults a tour is ~16 minutes of structure plus 8 minutes of silence, so an eight-hour
night is roughly twenty tours and eighty narrations. At the sparse end of the density settings it
is nine tours and thirty-six.

### Front-load, on purpose

Most nights nobody hears tour three. The listener is asleep in twenty to forty minutes, which means
the first two tours are the product and everything after them is insurance. So the engine walks the
night **forward** and takes the best neighbourhood available *at that moment*, rather than placing
each object at its own best moment across the whole window. At 10 p.m. we narrate what is up at
10 p.m. This is a change of intent, not just of order: today's `schedule()` optimises for each
object's finest hour, which is the right answer for a plan somebody reads and the wrong one for a
plan somebody falls asleep inside.

## 2. Fixtures

A **fixture** is stock narration that is not about a sky object. It anchors the session and it
carries the listener between narrations. Five families:

| family | id | slots | variants | what it does |
|---|---|---|---|---|
| opening | `fx-open` | 1 | 10–20 | welcomes, closes the eyes, hands over to the music |
| direction | `fx-dir-<slot>` | 49 | ~4 | "turn your mind's eye to a spot high in the west" |
| settle | `fx-settle` | 1 | ~6 | the beat between "go there" and "here is what it is" |
| transition | `fx-transition-<rel>` | 3¹ | ~6 | "closer in, near its western shoulder…" |
| release | `fx-release` | 1 | ~6 | ends a tour and gives the sky back |

¹ **One of the three exists today.** Everything in a tour is inside the anchor's shape, so
`fx-transition-within` is the only relation the engine can emit; `-nearby` and `-elsewhere` arrive
with N11's angular-separation util, which is the thing that can tell the difference. Seeding rows
nothing can ask for would put two permanently silent objects in the writing queue, so they wait.

**53 fixture objects today (55 with N11), ~250 short clips — written 2026-08-22, 248 of them,
every one disabled and unpublished until a person has read it.** That is the entire reachable space, it never grows with
the object catalogue, and it is the same on every night everywhere — which is why it can be
pre-rendered once in the product voice before a single object script exists. This is what replaced
the on-device-voice hope from N12: the same latency win, without a seam between two speakers.

### The 49 direction slots

`SkyEvent.positionPhrase` already reduces an az/alt to `overhead`, or one of three altitude bands
across sixteen compass points. 1 + 3×16 = **49, and that is all there is**. Slot ids are the
phrase's own slug: `overhead`, `high-west`, `mid-south-southeast`, `low-northeast`.

> **A slot is a band, not a bearing** — up to 25° of altitude and 22.5° of azimuth. No phrasing may
> be more precise than its band. "High in the west" is true across a patch of sky the size of a
> spread hand at arm's length several times over; "just above the western rooftops" is not, and
> neither is any number. `positionPhrase` already obeys this. For fixture text it becomes a
> **lint** — a deterministic check for digits, degree signs, object names and false precision —
> and not a fact-check stage, because there is no fact to check.

### Fixtures are catalog objects

They go in `catalogObjects/` with `kind: 'FIXTURE'` and an `objectType` naming the family, under a
reserved `fx-` id prefix. **Built and seeded 2026-08-22**: the rows are generated from
`Fixtures.CATALOG` in `:sky` — the same Kotlin the engine emits cue ids from — through
`./gradlew :sky:exportCatalog` → `packages/schema/src/fixtures.json` →
`tools/catalog/build_fixtures.mjs` → `import_catalog.mjs --file fixtures-import.json`. Generated
rather than typed for one reason: a slot the engine can ask for and a row that exists to be written
cannot then drift apart. Each row carries its **brief** in `note`, so the console shows a writer
what the clip must do next to the empty script. Their scripts are ordinary scripts — `mode: sleep`, `kind: any`, the
phrasings carried on the existing `variant` field, exactly the way hand-written scripts already
use `'01'`. Consequences, all of them free:

- versioning, draft/publish/rollback, audition, the git mirror and the N4/N15 pre-render all apply
  unchanged;
- the console's object view lists them, and Health's silent-object queue *is* the writing backlog
  for them;
- the app already chooses variants on device from `listScripts` metadata (`packages/app-backend`
  documents why selection lives there), so there is **no new backend and no new app path** — a
  fixture is fetched and spoken by the code that fetches and speaks a narration today.

The schema edits that paid for all of that: `FIXTURE` in `CATALOG_OBJECT_KINDS`; the "coordinates
absent" rule extended from MOON/PLANET to MOON/PLANET/FIXTURE; `magnitude` and `appeal` made
optional and then *required back* for everything that is in the sky; and the `fx-` prefix enforced
in both directions, so a fixture cannot be named like an object and an object cannot be named like a
fixture. A fixture has no position; it *is* a position, or it is nothing.

Storing `magnitude: 0` instead of leaving it absent was the tempting shortcut and the wrong one:
zero reads as *very bright* to anything that does not first check the kind.

> **Ids are `fx-…`, not `__cue__…`.** Catalog ids are validated `^[a-z0-9-]+$` — no underscores.
> The namespace sketched in PLAN N13 would have failed validation on import.

### The writing pipeline for fixtures is writer-only

No research stage and no fact-check stage: there is nothing to be wrong about. The direction lint
above replaces the fact-checker, and it is cheaper and stricter than one. N14's `[whisper]` /
`[breathe]` tagging applies to fixture text exactly as it does to narration.

## 3. The opening

Ten to twenty of them, so a fortnight of listening does not repeat. Eric's vibe, verbatim, as the
reference the prompt has to hit:

> "Welcome to Strange Seas, close your eyes, let your mind drift and listen to the music. As the
> planet whirls in its ballet around our star, I will tell you about the stars we are drifting
> beneath. Let your mind range out into the infinite."

The prompt that captures it:

```
You are writing the opening seconds of a sleep session for Strange Seas — an app that
narrates the real night sky to someone lying in the dark with their eyes already closed.

Write ONE opening of 45–70 words, to be read aloud slowly, in a low and near-monotone
voice, over a quiet music bed.

It must:
  - speak to one person, present tense, second person;
  - invite them to close their eyes and stop looking;
  - hand them over to the music first, and to the sky second;
  - place them somewhere real and moving — the planet turning, carrying them under stars
    they are under whether or not they can see them;
  - end outward, on distance or drift or scale, and not on an instruction.

It must not:
  - name any object, constellation, season, month, hemisphere, weather or hour — this
    will be played on a night nobody has chosen yet, from a place nobody has chosen yet;
  - ask a question, or ask for anything the listener has to decide or do;
  - promise anything specific about what comes next;
  - say "welcome back", "tonight we will", or anything else that implies a lesson;
  - carry more than one idea per sentence.

Register: quiet, unhurried, a little grand about distance and completely unexcited about
itself. The listener should be able to stop listening at any word and have missed nothing.
```

The two "must nots" that matter are the ones that make the clip reusable: **no sky and no
calendar.** An opening that mentions autumn is wrong for half the year and half the planet, and it
is pre-rendered, so being wrong is permanent.

## 4. Timing, and the density settings

All six numbers are user-visible under Advanced. Two of them are the density control Eric asked
for; the rest are defaults that only an unusual listener will move.

| knob | default | range | what it changes |
|---|---|---|---|
| `objectsPerTour` | 4 | 2–6 | anchor + members, so 4 means the shape and three things inside it |
| `withinTourGapMinutes` | 3 | 1–8 | **density, inside a neighbourhood** |
| `betweenTourGapMinutes` | 8 | 3–20 | **density, between neighbourhoods** |
| `holdGapSeconds` | 60 | 30–120 | music between the direction cue and the settle |
| `openingGapMinutes` | 4 | 1–10 | music between the opening and the first tour |
| `interludeEveryNTours` | 3 | 0–5 | how often a planet gets a solo; 0 disables |

Two numbers, not one: `minGapMinutes` must **not** be overloaded to mean both. A single spacing
number cannot express "close together, then far apart", which is the entire idea. On the tour path
`minGapMinutes` is not consulted at all — nor is `maxEvents`. Both describe an evenly-spread list,
and this is not one; the spacing that matters is the pair above, and the count that matters is
per-tour. (An earlier draft of this file called `minGapMinutes` a floor both must respect. It
cannot be: its default is 12 minutes and the within-tour gap's is 3, so honouring it would collapse
every tour back into the list it replaces.)

**The settle beat is a statement, not a question** (Eric, 2026-08-22). "There." rather than
"Ready?": a question invites an answer, and asking a half-asleep listener for one is the opposite of
the job. `fx-settle` is written declarative.

**Two things stay open until beta, and are meant to** (Eric, 2026-08-22 — "I'll play it all night
and see what needs to change in the scripts"):

- whether the settle line earns its place at all, against five seconds of music doing the same work
  silently;
- how a tour ends — release-then-silence, or silence alone.

Both are answerable only by lying in the dark listening to the thing, which is a beta activity and
not a design one. What the design owes them is that the answer stays cheap: each is a fixture
family, so either verdict is six clips and no code. Do not let a decision that wants an ear be
settled by an argument on paper.

## 5. What this forces

1. **`ObjectKind.CONSTELLATION` and `ASTERISM` in `:sky`** (N3-leftover #2 becoming load-bearing).
   The anchor of a tour is a shape, so a shape has to be something the engine can plan. Position it
   by the brightness-weighted centroid the importer already computes; `spanDegrees` only ever
   *widens the phrase* — "spread right across the southern sky" — and never moves the anchor.

2. **Members must be re-positioned at the time they are actually spoken.** This is the trap in the
   whole design. Today every event carries the altitude and azimuth of *its own* best moment, which
   is trivially consistent. In a tour, a member is spoken at anchor time + k × gap — up to half an
   hour after the moment that scored it — and the sky has moved 7° in that time. Reusing the peak
   position would produce a cue that says "low in the east" about something that is now well up.
   So `schedule()` has to evaluate position at the assigned time and drop members that fall through
   the altitude floor by the time their turn comes.

3. **The anchor's slot is computed at the anchor's narration time**, and the direction fixture that
   precedes it by ~70 seconds uses that same slot. The sky moves 0.3° in seventy seconds, which is
   nothing against a 22.5° band, and it keeps the claim true at the moment the listener acts on it.

4. **"Pick randomly" has to mean "seeded".** Eric's sketch picks a random opening and a random
   constellation. The plan must be reproducible from (date, location, history) alone, or the
   pre-render cannot know what to fetch and the same session cannot be resumed. So: rank by score
   with the existing repeat penalty, then jitter with a seed derived from the local date. Two
   nights with the same sky get different tours; the same night asked twice gets the same one.

5. **`:sky`'s 55-object catalogue cannot fill a night of tours.** Eighty narrations a night, and
   they have to cluster by constellation. The 695-row import already has 90 constellation groups,
   53 of them with four or more members, and the seven rows without a constellation are exactly the
   Moon and the six planets — which is the correct answer, since those are excluded from tours
   anyway. The tour design is what finally makes importing that catalogue into the engine
   mandatory rather than tidy.

6. **`maxEvents = 14` stops being a session length.** A session runs until dawn or until the app is
   stopped; the count that matters is per-tour, and `TourConfig.maxTours` is the backstop.

## 6. What it actually produces

`./gradlew :sky:previewNights -Ptours=true -Pnights=1` prints a real night. Two things it confirmed
that the paper could only assert:

- **The grammar reads.** An opening at 21:00, then Ursa Major with two galaxies inside it, then
  Sagittarius with three, then Cygnus, then the Moon alone as an interlude, then Lyra with Vega
  under it — roughly a tour every 25 minutes, each one a place rather than an item.
- **Twenty-eight shapes are not enough, and the plan says so out loud.** The night runs out of
  unvisited neighbourhoods at 02:57 rather than at 05:32 dawn, and the last few tours are anchored
  on Piscis Austrinus, Triangulum and Vulpecula at scores of 0.32, 0.30 and 0.16 — the greedy walk
  visibly scraping the bottom of a 55-object catalogue. This is §5.5 arriving as an observation
  instead of an argument. With the 695-row import and its 90 groups it does not happen; until then,
  a tour night goes quiet in the small hours, which for a sleep app is a tolerable way to be wrong.

One thing the grammar decided that was not its business to decide: **N11's "don't repeat your tone
near another object" resolves to "within one constellation"** (Eric, 2026-08-22). The constellation
is the narration chunk, so it is the only scope in which a repeated opening is actually audible —
two objects eight degrees apart in different constellations are never heard in the same hour. That
retires the angular-separation util N11 was built around and replaces it with a query that already
exists.

The engine does **not** revisit a shape to fill the rest of the night. Repeating a neighbourhood an
hour later would be worse than silence for the one listener still awake, and the real fix is the
catalogue, not a rule that hides the shortage.
