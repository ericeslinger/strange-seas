# Strange Seas — Breadth-First Scriptwriting Plan

Living backlog and execution log for expanding the Strange Seas sleep-narration corpus in Firestore (`narrated-night-sky`).

## Strategy & Operating Rules

1. **Breadth-First Traversal (BFS):**
   - **Phase 1:** One object per uncovered constellation (plus remaining Solar System planets), starting with a strict **50/50 mix of `scientific` and imaginative (`dreamy`)** registers. Prioritize constellations whose lead object already has pre-fetched Firestore research sources (`RES`), then remaining northern/mid-latitude constellations, then southern showpieces.
   - **Phase 2:** Second and third objects per constellation, starting with the remaining Tier 1–2 objects that already have Firestore research notes.
   - **Phase 3:** Complete all **109 Messier objects** in `catalogObjects` (`m1`–`m110`, excluding duplicate `m102`) in BFS rounds across constellations.
   - **Phase 4:** High-material **named stars** and iconic **asterisms** (any object with rich physics, history, or lore capable of carrying 150–200 words without padding).
   - **Phase 5:** Curated **interesting Caldwell objects** (~45 objects with genuine 150–200+ word story material). *Prerequisite:* currently `catalogObjects/` contains only `ngc869` (C14, the Double Cluster) and `ast-hyades` (C41); the remaining Caldwell objects must be added to `tools/catalog/` and imported into Firestore before drafting.
   - **Phase 6:** **Multiple scripts per object** — add complementary registers (`scientific` ↔ `dreamy`, then `historical`, `artistic`, `informative`) to high-utility objects so repeat listeners get fresh takes.
2. **Drafting & Safety Separation:**
   - Every newly authored script is pushed directly to Firestore via `node tools/corpus-scripts.mjs create-draft` as an **unpublished draft** (`enabled: false`, `publishedVersionId: null`) with variant `<register>-gemini`, canonical register tag (`scientific` or `dreamy`), `--model gemini`, and fact-check `--notes`.
   - **Never auto-publish** newly drafted scripts until Eric reviews and approves them.
   - **Never trigger TTS prerendering** (`tools/corpus-renders.mjs`) from this workflow.
   - Maximum **5 parallel writer subagents** per wave; each wave updates this file, commits, and pushes to `origin/content/scriptwriting-bfs-plan` (avoiding `main` so `.github/workflows/deploy.yml` is not triggered per wave).
3. **House Style & Fact Verification:**
   - 150–200 words, second person, present tense, unhurried, flowing paragraphs separated by blank lines, spoken numbers only (no digits/abbreviations/markup), quiet let-go ending.
   - Every factual claim verified against `catalogObjects` + Firestore `researchSources` (or authoritative astronomical references when `researchSources` is empty).
   - Constellation differentiation: always read `constellationNeighbours` via `get-object <id> --with-research --with-neighbours` and avoid repeating neighbour openings, metaphors, or cadences.

---

## Baseline Already Published (Before Wave 1)

14 objects across 10 constellations + Solar System already have published `sleep` scripts (19 published scripts total, including the 5 `dreamy-gemini` takes published on 2026-12-22):

- **Solar System:** `moon` (`01`), `saturn` (`01`, `dreamy-gemini` ✅ published)
- **Andromeda:** `m31` (`01`, `dreamy-gemini` ✅ published)
- **Aquila:** `altair` (`01`)
- **Cygnus:** `deneb` (`01`), `albireo` (`01`)
- **Hercules:** `m13` (`01`, `dreamy-gemini` ✅ published)
- **Lyra:** `m57` (`01`, `dreamy-gemini` ✅ published), `vega` (`01`)
- **Sagittarius:** `m8` (`01`)
- **Serpens Cauda (`Se2`):** `m16` (`01`)
- **Taurus:** `m45` (`01`, `dreamy-gemini` ✅ published)
- **Triangulum:** `m33` (`01`)
- **Vulpecula:** `m27` (`01`)

---

## Phase 1 — Breadth-First Pass 1: One Object per Uncovered Constellation (50/50 `scientific` / `dreamy`)

### Phase 1A — Uncovered Constellations with Pre-Fetched Firestore Research (17 constellations) + Solar System Planets

#### Wave 1 (5 objects · 3 dreamy / 2 scientific) — ✅ Drafted
- [x] `m42` — **the Orion Nebula** (Orion · T1 · RES) · `dreamy` → `m42__sleep__any__dreamy-gemini` (*The Orion Nebula — a lit hollow in the dark*, 188w, draft)
- [x] `m51` — **the Whirlpool Galaxy** (Canes Venatici · T1 · RES) · `scientific` → `m51__sleep__any__scientific-gemini` (*The Whirlpool Galaxy — drawn by gravity*, 183w, draft)
- [x] `m104` — **the Sombrero Galaxy** (Virgo · T1 · RES) · `dreamy` → `m104__sleep__any__dreamy-gemini` (*The Sombrero Galaxy — a dark ribbon in the glow*, 182w, draft)
- [x] `m81` — **Bode's Galaxy** (Ursa Major · T1 · RES) · `scientific` → `m81__sleep__any__scientific-gemini` (*Bode's Galaxy — turning by gravity alone*, 183w, draft)
- [x] `m44` — **the Beehive Cluster** (Cancer · T1 · RES) · `dreamy` → `m44__sleep__any__dreamy-gemini` (*The Beehive Cluster — a cloud of willow pollen*, 169w, draft)

#### Wave 2 (5 objects · 2 dreamy / 3 scientific) — ✅ Drafted
- [x] `m64` — **the Black Eye Galaxy** (Coma Berenices · T1 · RES) · `scientific` → `m64__sleep__any__scientific-gemini` (*The Black Eye Galaxy — two opposing currents*, 191w, draft)
- [x] `m83` — **the Southern Pinwheel Galaxy** (Hydra · T1 · RES) · `dreamy` → `m83__sleep__any__dreamy-gemini` (*The Southern Pinwheel Galaxy — dust and distant light*, 172w, draft)
- [x] `m7` — **the Ptolemy Cluster** (Scorpius · T1 · RES) · `scientific` → `m7__sleep__any__scientific-gemini` (*The Ptolemy Cluster — one circuit of the Milky Way*, 192w, draft)
- [x] `m11` — **the Wild Duck Cluster** (Scutum · T1 · RES) · `dreamy` → `m11__sleep__any__dreamy-gemini` (*The Wild Duck Cluster — a quiet flock in the Shield*, 172w, draft)
- [x] `m76` — **the Barbell Nebula** (Perseus · T1 · RES) · `scientific` → `m76__sleep__any__scientific-gemini` (*The Barbell Nebula — a cooling ring in Perseus*, 182w, draft)

#### Wave 3 (5 objects · 3 dreamy / 2 scientific) — ✅ Drafted
- [x] `sirius` — **Sirius** (Canis Major · T2 · RES) · `dreamy` → `sirius__sleep__any__dreamy-gemini` (*Sirius — two stars over quiet water*, 187w, draft)
- [x] `arcturus` — **Arcturus** (Boötes · T2 · RES) · `scientific` → `arcturus__sleep__any__scientific-gemini` (*At Closest Approach*, 183w, draft)
- [x] `capella` — **Capella** (Auriga · T2 · RES) · `dreamy` → `capella__sleep__any__dreamy-gemini` (*The Fourfold Lantern*, 174w, draft)
- [x] `regulus` — **Regulus** (Leo · T2 · RES) · `scientific` → `regulus__sleep__any__scientific-gemini` (*Regulus — turning at the edge of spin*, 192w, draft)
- [x] `fomalhaut` — **Fomalhaut** (Piscis Austrinus · T2 · RES) · `dreamy` → `fomalhaut__sleep__any__dreamy-gemini` (*A Lantern in Open Dark*, 186w, draft)

#### Wave 4 (5 objects · 2 dreamy / 3 scientific — finishes Phase 1A + top planets) — ✅ Drafted
- [x] `procyon` — **Procyon** (Canis Minor · T2 · RES) · `scientific` → `procyon__sleep__any__scientific-gemini` (*Procyon — two stars at different hours*, 195w, draft)
- [x] `pollux` — **Pollux** (Gemini · T2 · RES) · `dreamy` → `pollux__sleep__any__dreamy-gemini` (*The Solitary Twin*, 188w, draft)
- [x] `jupiter` — **Jupiter** (Solar System · T1 · RES) · `scientific` → `jupiter__sleep__any__scientific-gemini` (*The Slow Settling of Jupiter*, 187w, draft)
- [x] `mars` — **Mars** (Solar System · T1 · RES) · `dreamy` → `mars__sleep__any__dreamy-gemini` (*Mars — red dust settling in the dark*, 180w, draft)
- [x] `venus` — **Venus** (Solar System · T1 · RES) · `scientific` → `venus__sleep__any__scientific-gemini` (*Beneath the Sulfuric Clouds*, 189w, draft)

### Phase 1B — Remaining High-Utility Northern/Mid-Latitude Constellations & Solar System

*(Where Firestore `researchSources` is not yet populated, writers verify every fact against `catalogObjects` + authoritative astronomy sources.)*

#### Wave 5 (5 objects · 2 dreamy / 3 scientific) — ✅ Drafted
- [x] `polaris` — **Polaris** (Ursa Minor · T2) · `dreamy` → `polaris__sleep__any__dreamy-gemini` (*The Unfixed Lantern*, 191w, draft)
- [x] `thuban` — **Thuban** (Draco · T2) · `scientific` → `thuban__sleep__any__scientific-gemini` (*Thuban — two white stars and a turning axis*, 194w, draft)
- [x] `barnard-s-star` — **Barnard's Star** (Ophiuchus · T2) · `scientific` → `barnard-s-star__sleep__any__scientific-gemini` (*Barnard's Star — ten arcseconds a year*, 191w, draft)
- [x] `m5` — **M5** (Serpens Caput / `Se1` · T3) · `dreamy` → `m5__sleep__any__dreamy-gemini` (*Messier 5 — ancient light in the Serpent*, 188w, draft)
- [x] `mercury` — **Mercury** (Solar System · T1 · RES) · `scientific` → `mercury__sleep__any__scientific-gemini` (*Mercury — iron core and long shadow*, 189w, draft)

#### Wave 6 (5 objects · 3 dreamy / 2 scientific) — ✅ Drafted
- [x] `uranus` — **Uranus** (Solar System · T1 · RES) · `dreamy` → `uranus__sleep__any__dreamy-gemini` (*Uranus — the long polar night*, 188w, draft)
- [x] `m15` — **M15** (Pegasus · T3) · `scientific` → `m15__sleep__any__scientific-gemini` (*Messier Fifteen — a collapsed core in Pegasus*, 191w, draft)
- [x] `m2` — **M2** (Aquarius · T3) · `dreamy` → `m2__sleep__any__dreamy-gemini` (*Messier Two — silver mist in Aquarius*, 183w, draft)
- [x] `m77` — **M77 / Cetus A** (Cetus · T3) · `scientific` → `m77__sleep__any__scientific-gemini` (*The Veiled Engine in Cetus*, 177w, draft)
- [x] `m52` — **M52** (Cassiopeia · T3) · `dreamy` → `m52__sleep__any__dreamy-gemini` (*Messier 52 — Salt and Shadow in the Dust*, 190w, draft)

#### Wave 7 (5 objects · 2 dreamy / 3 scientific) — ✅ Drafted
- [x] `m74` — **M74 / Phantom Galaxy** (Pisces · T3) · `scientific` → `m74__sleep__any__scientific-gemini` (*Messier 74 — waves in the Phantom Galaxy*, 177w, draft)
- [x] `m30` — **M30** (Capricornus · T3) · `dreamy` → `m30__sleep__any__dreamy-gemini` (*Messier 30 — against the current*, 188w, draft)
- [x] `m79` — **M79** (Lepus · T3) · `scientific` → `m79__sleep__any__scientific-gemini` (*Messier 79 — far from the galactic core*, 186w, draft)
- [x] `m50` — **M50** (Monoceros · T3) · `dreamy` → `m50__sleep__any__dreamy-gemini` (*Messier 50 — a quiet heart in the winter stream*, 187w, draft)
- [x] `m46` — **M46** (Puppis · T3) · `scientific` → `m46__sleep__any__scientific-gemini` (*Two Velocities in Puppis*, 180w, draft)

#### Wave 8 (5 objects · 3 dreamy / 2 scientific) — ✅ Drafted
- [x] `m71` — **M71** (Sagitta · T3) · `dreamy` → `m71__sleep__any__dreamy-gemini` (*Held Lightly in the Arrow*, 191w, draft)
- [x] `alderamin` — **Alderamin** (Cepheus · T3) · `scientific` → `alderamin__sleep__any__scientific-gemini` (*A Star Stretched by Spin*, 194w, draft)
- [x] `alphecca` — **Alphecca** (Corona Borealis · T3) · `dreamy` → `alphecca__sleep__any__dreamy-gemini` (*Alphecca — jewel of the broken ring*, 190w, draft)
- [x] `hamal` — **Hamal** (Aries · T3) · `scientific` → `hamal__sleep__any__scientific-gemini` (*Hamal — an orange giant beyond the equinox*, 192w, draft)
- [x] `zubeneschamali` — **Zubeneschamali** (Libra · T3) · `dreamy` → `zubeneschamali__sleep__any__dreamy-gemini` (*A Whisper of Green in the Scales*, 183w, draft)

#### Wave 9 (5 objects · 2 dreamy / 3 scientific) — ✅ Drafted
- [x] `rotanev` — **Rotanev** (Delphinus · T3) · `scientific` → `rotanev__sleep__any__scientific-gemini` (*Rotanev — two suns under a reversed name*, 186w, draft)
- [x] `gienah` — **Gienah** (Corvus · T3) · `dreamy` → `gienah__sleep__any__dreamy-gemini` (*The Silvered Wing*, 183w, draft)
- [x] `cursa` — **Cursa** (Eridanus · T3) · `scientific` → `cursa__sleep__any__scientific-gemini` (*The Spinning White Giant at the River's Head*, 183w, draft)
- [x] `phact` — **Phact** (Columba · T3) · `dreamy` → `phact__sleep__any__dreamy-gemini` (*Phact — the ring dove's veil*, 188w, draft)
- [x] `alkes` — **Alkes** (Crater · T3) · `scientific` → `alkes__sleep__any__scientific-gemini` (*An Amber Visitor in the Cup*, 189w, draft)

#### Wave 10 (5 objects · 3 dreamy / 2 scientific — Southern T5 icons + remaining storied northern constellations) — ✅ Drafted
- [x] `canopus` — **Canopus** (Carina · T5) · `dreamy` → `canopus__sleep__any__dreamy-gemini` (*Anchor of the Southern Dark*, 188w, draft)
- [x] `proxima-centauri` — **Proxima Centauri** (Centaurus · T5) · `scientific` → `proxima-centauri__sleep__any__scientific-gemini` (*Proxima Centauri — four trillion years in the dark*, 194w, draft)
- [x] `acrux` — **Acrux** (Crux · T5) · `dreamy` → `acrux__sleep__any__dreamy-gemini` (*Acrux — a lantern at the foot of the Cross*, 185w, draft)
- [x] `unukalhai` — **Unukalhai** (Serpens · T3) · `scientific` → `unukalhai__sleep__any__scientific-gemini` (*Unukalhai — the long balance of an orange giant*, 182w, draft)
- [x] `praecipua` — **Praecipua** (Leo Minor · T3) · `dreamy` → `praecipua__sleep__any__dreamy-gemini` (*Praecipua — the chief without a letter*, 190w, draft)

*(Sparse/minor constellations such as Antlia, Camelopardalis, Equuleus, Fornax, Lacerta, Lynx, Sculptor, Sextans, and deep-south T6 constellations are deferred until Caldwell catalog expansion brings their true showpieces — e.g., Sculptor Galaxy C65, Intergalactic Wanderer C25 in Lynx, Spindle Galaxy C53 in Sextans, 47 Tucanae C104 in Tucana, Tarantula Nebula C103 in Dorado.)*

---

## Phase 2 — Breadth-First Pass 2+: Second & Third Objects per Constellation (Pre-Researched Showpieces First)

#### Wave 11 (5 objects · 2 dreamy / 3 scientific — all RES) — ✅ Drafted
- [x] `betelgeuse` — **Betelgeuse** (Orion · T2 · RES) · `scientific` → `betelgeuse__sleep__any__scientific-gemini` (*Betelgeuse — the slow physics of a red supergiant*, 193w, draft)
- [x] `m1` — **the Crab Nebula** (Taurus · T1 · RES) · `dreamy` → `m1__sleep__any__dreamy-gemini` (*The Crab Nebula — the slow echo of a guest star*, 183w, draft)
- [x] `antares` — **Antares** (Scorpius · T2 · RES) · `scientific` → `antares__sleep__any__scientific-gemini` (*Antares — the slow pulse of a supergiant*, 187w, draft)
- [x] `m101` — **the Pinwheel Galaxy** (Ursa Major · T1 · RES) · `dreamy` → `m101__sleep__any__dreamy-gemini` (*The Pinwheel Galaxy — open to the night*, 165w, draft)
- [x] `m87` — **the Virgo Galaxy** (Virgo · T1 · RES) · `scientific` → `m87__sleep__any__scientific-gemini` (*The Supergiant at the Heart of Virgo*, 191w, draft)

#### Wave 12 (5 objects · 3 dreamy / 2 scientific — 4 RES + Double Cluster C14) — ✅ Drafted
- [x] `m22` — **the Sagittarius Cluster** (Sagittarius · T1 · RES) · `dreamy` → `m22__sleep__any__dreamy-gemini` (*The Sagittarius Cluster — mist wider than the moon*, 179w, draft)
- [x] `m63` — **the Sunflower Galaxy** (Canes Venatici · T1 · RES) · `scientific` → `m63__sleep__any__scientific-gemini` (*The Sunflower Galaxy — symmetry beneath the scatter*, 180w, draft)
- [x] `m99` — **the Coma Pinwheel** (Coma Berenices · T1 · RES) · `dreamy` → `m99__sleep__any__dreamy-gemini` (*The Coma Pinwheel — letting go of an old pull*, 172w, draft)
- [x] `castor` — **Castor** (Gemini · T2 · RES) · `scientific` → `castor__sleep__any__scientific-gemini` (*Castor — six stars in three nested pairs*, 191w, draft)
- [x] `ngc869` — **the Double Cluster (C14)** (Perseus · T1) · `dreamy` → `ngc869__sleep__any__dreamy-gemini` (*The Double Cluster — two soft pools of starlight*, 184w, draft)

#### Wave 13 (5 objects · 2 dreamy / 3 scientific — all RES) — ✅ Drafted
- [x] `aldebaran` — **Aldebaran** (Taurus · T2 · RES) · `scientific` → `aldebaran__sleep__any__scientific-gemini` (*Aldebaran — the slow swelling of an old star*, 188w, draft)
- [x] `spica` — **Spica** (Virgo · T2 · RES) · `dreamy` → `spica__sleep__any__dreamy-gemini` (*Spica — two stars turning as one*, 167w, draft)
- [x] `rigel` — **Rigel** (Orion · T2 · RES) · `scientific` → `rigel__sleep__any__scientific-gemini` (*Rigel — four stars turning in blue light*, 189w, draft)
- [x] `m82` — **the Cigar Galaxy** (Ursa Major · T1 · RES) · `dreamy` → `m82__sleep__any__dreamy-gemini` (*The Cigar Galaxy — pouring into stillness*, 183w, draft)
- [x] `m17` — **the Omega Nebula** (Sagittarius · T1 · RES) · `scientific` → `m17__sleep__any__scientific-gemini` (*The Omega Nebula — starlight behind the dust*, 195w, draft)

#### Wave 14 (5 objects · 3 dreamy / 2 scientific — all RES) — ✅ Drafted
- [x] `m6` — **the Butterfly Cluster** (Scorpius · T1 · RES) · `dreamy` → `m6__sleep__any__dreamy-gemini` (*Open Wings in the Southern Dark*, 173w, draft)
- [x] `m97` — **the Owl Nebula** (Ursa Major · T1 · RES) · `scientific` → `m97__sleep__any__scientific-gemini` (*The Owl Nebula — three shells thinning into the dark*, 182w, draft)
- [x] `m20` — **the Trifid Nebula** (Sagittarius · T1 · RES) · `dreamy` → `m20__sleep__any__dreamy-gemini` (*The Trifid Nebula — two lights in shadow*, 195w, draft)
- [x] `adhara` — **Adhara** (Canis Major · T2 · RES) · `scientific` → `adhara__sleep__any__scientific-gemini` (*Adhara — unseen ultraviolet across the dark*, 188w, draft)
- [x] `m43` — **Mairan's Nebula** (Orion · T1 · RES) · `dreamy` → `m43__sleep__any__dreamy-gemini` (*Mairan's Nebula — a sheltered comma of light*, 183w, draft)

#### Wave 15 (5 objects · 2 dreamy / 3 scientific — all RES) — ✅ Drafted
- [x] `m24` — **the Small Sagittarius Star Cloud** (Sagittarius · T1 · RES) · `scientific` → `m24__sleep__any__scientific-gemini` (*The Small Sagittarius Star Cloud — a window in the dust*, 187w, draft)
- [x] `alioth` — **Alioth** (Ursa Major · T2 · RES) · `dreamy` → `alioth__sleep__any__dreamy-gemini` (*The Quiet Bands of Alioth*, 187w, draft)
- [x] `alnitak` — **Alnitak** (Orion · T2 · RES) · `scientific` → `alnitak__sleep__any__scientific-gemini` (*Alnitak — three stars in a veil of gas*, 185w, draft)
- [x] `alnilam` — **Alnilam** (Orion · T2 · RES) · `dreamy` → `alnilam__sleep__any__dreamy-gemini` (*The Middle Pearl*, 180w, draft)
- [x] `bellatrix` — **Bellatrix** (Orion · T2 · RES) · `scientific` → `bellatrix__sleep__any__scientific-gemini` (*Bellatrix — an unfixed standard*, 190w, draft)

#### Wave 16 (5 objects · 3 dreamy / 2 scientific — Tier 2 classic stars) — ✅ Drafted
- [x] `algol` — **Algol** (Perseus · T2) · `scientific` → `algol__sleep__any__scientific-gemini` (*A Clock of Three Stars*, 188w, draft)
- [x] `mira` — **Mira** (Cetus · T3) · `dreamy` → `mira__sleep__any__dreamy-gemini` (*Mira — the star that breathes*, 178w, draft)
- [x] `denebola` — **Denebola** (Leo · T2) · `scientific` → `denebola__sleep__any__scientific-gemini` (*Denebola — fast spin and layered dust*, 185w, draft)
- [x] `alphard` — **Alphard** (Hydra · T2) · `dreamy` → `alphard__sleep__any__dreamy-gemini` (*Alphard — the solitary heart*, 186w, draft)
- [x] `dubhe` — **Dubhe** (Ursa Major · T2) · `dreamy` → `dubhe__sleep__any__dreamy-gemini` (*Dubhe and the Loosening Bowl*, 195w, draft)

---

## Phase 3 — Complete All 109 Messier Objects (BFS Across Constellations)

Remaining Messier objects after Phases 1–2 (68 objects, traversed breadth-first one per constellation per round, alternating `scientific` and `dreamy`):

#### Wave 17 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 1) — ✅ Drafted
- [x] `m3` — **M3** (Canes Venatici · T3) · `scientific` → `m3__sleep__any__scientific-gemini` (*Messier 3 — half a million ancient stars*, 193w, draft)
- [x] `m35` — **M35** (Gemini · T3) · `dreamy` → `m35__sleep__any__dreamy-gemini` (*Messier 35 — two gatherings in the dark*, 186w, draft)
- [x] `m92` — **M92** (Hercules · T3) · `scientific` → `m92__sleep__any__scientific-gemini` (*A Clock of Primordial Stars*, 189w, draft)
- [x] `m37` — **M37** (Auriga · T3) · `dreamy` → `m37__sleep__any__dreamy-gemini` (*A Slow Dusting of Starlight*, 188w, draft)
- [x] `m4` — **M4** (Scorpius · T3) · `scientific` → `m4__sleep__any__scientific-gemini` (*Messier 4 — cooling embers behind the dust*, 188w, draft)

#### Wave 18 (5 objects · 3 dreamy / 2 scientific — Messier BFS Round 2) — ✅ Drafted
- [x] `m67` — **M67** (Cancer · T3) · `dreamy` → `m67__sleep__any__dreamy-gemini` (*Messier 67 — a quiet harbor of older suns*, 178w, draft)
- [x] `m78` — **M78** (Orion · T3) · `dreamy` → `m78__sleep__any__dreamy-gemini` (*Borrowed Blue in Orion*, 192w, draft)
- [x] `m65` — **M65** (Leo · T3) · `scientific` → `m65__sleep__any__scientific-gemini` (*Messier 65 — the quiet spiral of the Leo Triplet*, 185w, draft)
- [x] `m10` — **M10** (Ophiuchus · T3) · `dreamy` → `m10__sleep__any__dreamy-gemini` (*Messier 10 — a patient globe in Ophiuchus*, 174w, draft)
- [x] `m32` — **M32** (Andromeda · T3) · `scientific` → `m32__sleep__any__scientific-gemini` (*Messier 32 — the stripped core beside Andromeda*, 185w, draft)

#### Wave 19 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 3) — ✅ Drafted
- [x] `m41` — **M41** (Canis Major · T3) · `dreamy` → `m41__sleep__any__dreamy-gemini` (*Messier 41 — embers south of Sirius*, 182w, draft)
- [x] `m53` — **M53** (Coma Berenices · T3) · `scientific` → `m53__sleep__any__scientific-gemini` (*An Ancient Sphere in the Outer Halo*, 189w, draft)
- [x] `m39` — **M39** (Cygnus · T3) · `dreamy` → `m39__sleep__any__dreamy-gemini` (*Messier 39 — a loose gathering in the dark*, 181w, draft)
- [x] `m106` — **M106** (Canes Venatici · T3) · `scientific` → `m106__sleep__any__scientific-gemini` (*Messier 106 — measured by geometry and water*, 183w, draft)
- [x] `m49` — **M49** (Virgo · T3) · `scientific` → `m49__sleep__any__scientific-gemini` (*Virgo's First and Brightest Galaxy*, 191w, draft)

#### Wave 20 (5 objects · 3 dreamy / 2 scientific — Messier BFS Round 4 · 100-draft milestone!) — ✅ Drafted
- [x] `m55` — **M55** (Sagittarius · T3) · `dreamy` → `m55__sleep__any__dreamy-gemini` (*Messier 55 — held lightly*, 188w, draft)
- [x] `m34` — **M34** (Perseus · T3) · `dreamy` → `m34__sleep__any__dreamy-gemini` (*Messier 34 — lanterns on still water*, 186w, draft)
- [x] `m68` — **M68** (Hydra · T3) · `scientific` → `m68__sleep__any__scientific-gemini` (*Messier 68 — the ribbon in the halo*, 187w, draft)
- [x] `m56` — **M56** (Lyra · T3) · `dreamy` → `m56__sleep__any__dreamy-gemini` (*Messier 56 — a loose handful of old light*, 170w, draft)
- [x] `m103` — **M103** (Cassiopeia · T3) · `scientific` → `m103__sleep__any__scientific-gemini` (*Messier 103 — loosely bound in Cassiopeia*, 192w, draft)

#### Wave 21 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 5) — ✅ Drafted
- [x] `m110` — **M110** (Andromeda · T3) · `dreamy` → `m110__sleep__any__dreamy-gemini` (*Messier 110 — Andromeda's unnumbered companion*, 187w, draft)
- [x] `m72` — **M72** (Aquarius · T3) · `scientific` → `m72__sleep__any__scientific-gemini` (*Messier Seventy-Two — quiet pulse beyond the core*, 191w, draft)
- [x] `m36` — **M36** (Auriga · T3) · `dreamy` → `m36__sleep__any__dreamy-gemini` (*Earliest Morning in Auriga*, 185w, draft)
- [x] `m94` — **M94** (Canes Venatici · T3) · `scientific` → `m94__sleep__any__scientific-gemini` (*Messier 94 — two rings in resonance*, 185w, draft)
- [x] `m100` — **M100** (Coma Berenices · T3) · `scientific` → `m100__sleep__any__scientific-gemini` (*Messier 100 — A Yardstick in the Virgo Cluster*, 187w, draft)

#### Wave 22 (5 objects · 3 dreamy / 2 scientific — Messier BFS Round 6) — ✅ Drafted
- [x] `m66` — **M66** (Leo · T3) · `dreamy` → `m66__sleep__any__dreamy-gemini` (*Messier 66 — uneven grace in Leo*, 178w, draft)
- [x] `m12` — **M12** (Ophiuchus · T3) · `scientific` → `m12__sleep__any__scientific-gemini` (*Messier 12 — a million stars returned to the halo*, 191w, draft)
- [x] `m47` — **M47** (Puppis · T3) · `dreamy` → `m47__sleep__any__dreamy-gemini` (*The Misfiled Stars*, 186w, draft)
- [x] `m28` — **M28** (Sagittarius · T3) · `scientific` → `m28__sleep__any__scientific-gemini` (*Messier 28 — clocks in the core*, 192w, draft)
- [x] `m48` — **M48** (Hydra · T3) · `dreamy` → `m48__sleep__any__dreamy-gemini` (*The Cluster That Was Never Lost*, 191w, draft)

#### Wave 23 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 7) — ✅ Drafted
- [x] `m38` — **M38** (Auriga · T3) · `dreamy` → `m38__sleep__any__dreamy-gemini` (*A Starfish Resting Open*, 190w, draft)
- [x] `m29` — **M29** (Cygnus · T3) · `scientific` → `m29__sleep__any__scientific-gemini` (*Messier 29 — light behind the Rift*, 193w, draft)
- [x] `m80` — **M80** (Scorpius · T3) · `scientific` → `m80__sleep__any__scientific-gemini` (*The Dense Core of Messier Eighty*, 189w, draft)
- [x] `m26` — **M26** (Scutum · T3) · `dreamy` → `m26__sleep__any__dreamy-gemini` (*Messier 26 — a shadowed clearing in Scutum*, 188w, draft)
- [x] `m108` — **M108** (Ursa Major · T3) · `scientific` → `m108__sleep__any__scientific-gemini` (*The Surfboard Galaxy — rising shells above an isolated disk*, 191w, draft)

#### Wave 24 (5 objects · 3 dreamy / 2 scientific — Messier BFS Round 8) — ✅ Drafted
- [x] `m73` — **M73** (Aquarius · T3) · `dreamy` → `m73__sleep__any__dreamy-gemini` (*Messier Seventy-Three — four strangers in alignment*, 181w, draft)
- [x] `m93` — **M93** (Puppis · T3) · `dreamy` → `m93__sleep__any__dreamy-gemini` (*The Last Discovery*, 182w, draft)
- [x] `m88` — **M88** (Coma Berenices · T3) · `scientific` → `m88__sleep__any__scientific-gemini` (*Messier 88 — Gliding into the Cluster Wind*, 188w, draft)
- [x] `m95` — **M95** (Leo · T3) · `dreamy` → `m95__sleep__any__dreamy-gemini` (*Messier 95 — rings within rings*, 175w, draft)
- [x] `m60` — **M60** (Virgo · T3) · `scientific` → `m60__sleep__any__scientific-gemini` (*The Quiet Gravity of Messier Sixty*, 186w, draft)

#### Wave 25 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 9) — ✅ Drafted
- [x] `m14` — **M14** (Ophiuchus · T3) · `dreamy` → `m14__sleep__any__dreamy-gemini` (*Messier 14 — an ember behind the dust*, 179w, draft)
- [x] `m109` — **M109** (Ursa Major · T3) · `scientific` → `m109__sleep__any__scientific-gemini` (*Messier 109 — a barred spiral swept clear at its heart*, 188w, draft)
- [x] `m85` — **M85** (Coma Berenices · T3) · `scientific` → `m85__sleep__any__scientific-gemini` (*Messier 85 — shells around a still core*, 190w, draft)
- [x] `m96` — **M96** (Leo · T3) · `dreamy` → `m96__sleep__any__dreamy-gemini` (*Messier 96 — the tidal spiral*, 185w, draft)
- [x] `m54` — **M54** (Sagittarius · T3) · `scientific` → `m54__sleep__any__scientific-gemini` (*Messier 54 — the core of another galaxy*, 187w, draft)

#### Wave 26 (5 objects · 3 dreamy / 2 scientific — Messier BFS Round 10) — ✅ Drafted
- [x] `m40` — **M40** (Ursa Major · T3) · `dreamy` → `m40__sleep__any__dreamy-gemini` (*Two Distant Lanterns*, 197w, draft)
- [x] `m105` — **M105** (Leo · T3) · `scientific` → `m105__sleep__any__scientific-gemini` (*The Settled Elliptical*, 188w, draft)
- [x] `m19` — **M19** (Ophiuchus · T3) · `dreamy` → `m19__sleep__any__dreamy-gemini` (*Messier 19 — a quiet oval near the core*, 193w, draft)
- [x] `m98` — **M98** (Coma Berenices · T3) · `scientific` → `m98__sleep__any__scientific-gemini` (*Messier 98 — drifting against expansion*, 184w, draft)
- [x] `m25` — **M25** (Sagittarius · T3) · `dreamy` → `m25__sleep__any__dreamy-gemini` (*Messier 25 — the quiet tide*, 188w, draft)

#### Wave 27 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 11) — ✅ Drafted
- [x] `m91` — **M91** (Coma Berenices · T3) · `dreamy` → `m91__sleep__any__dreamy-gemini` (*Messier 91 — the spiral left off the map*, 192w, draft)
- [x] `m62` — **M62** (Ophiuchus · T3) · `scientific` → `m62__sleep__any__scientific-gemini` (*Messier 62 — tides and paired remnants*, 191w, draft)
- [x] `m23` — **M23** (Sagittarius · T3) · `dreamy` → `m23__sleep__any__dreamy-gemini` (*Messier 23 — A Loose Gathering*, 180w, draft)
- [x] `m61` — **M61** (Virgo · T3) · `scientific` → `m61__sleep__any__scientific-gemini` (*Messier 61 — the face-on starburst spiral*, 185w, draft)
- [x] `m84` — **M84** (Virgo · T3) · `scientific` → `m84__sleep__any__scientific-gemini` (*Messier 84 — the hidden engine in Markarian's Chain*, 190w, draft)

#### Wave 28 (5 objects · 3 dreamy / 2 scientific — Messier BFS Round 12) — ✅ Drafted
- [x] `m9` — **M9** (Ophiuchus · T3) · `dreamy` → `m9__sleep__any__dreamy-gemini` (*The Veiled Lantern*, 185w, draft)
- [x] `m21` — **M21** (Sagittarius · T3) · `dreamy` → `m21__sleep__any__dreamy-gemini` (*Messier 21 — still settling in*, 188w, draft)
- [x] `m86` — **M86** (Virgo · T3) · `scientific` → `m86__sleep__any__scientific-gemini` (*Messier 86 — falling through the Virgo wind*, 184w, draft)
- [x] `m69` — **M69** (Sagittarius · T3) · `scientific` → `m69__sleep__any__scientific-gemini` (*Messier 69 — iron in the inner bulge*, 190w, draft)
- [x] `m58` — **M58** (Virgo · T3) · `dreamy` → `m58__sleep__any__dreamy-gemini` (*Messier 58 — pale spiral from a younger Earth*, 187w, draft)

#### Wave 29 (5 objects · 2 dreamy / 3 scientific — Messier BFS Round 13) — ✅ Drafted
- [x] `m107` — **M107** (Ophiuchus · T3) · `dreamy` → `m107__sleep__any__dreamy-gemini` (*Messier 107 — pale stars and pockets of night*, 182w, draft)
- [x] `m70` — **M70** (Sagittarius · T3) · `dreamy` → `m70__sleep__any__dreamy-gemini` (*Messier 70 — the stillness behind the comet*, 191w, draft)
- [x] `m90` — **M90** (Virgo · T3) · `scientific` → `m90__sleep__any__scientific-gemini` (*Messier 90 — a spiral letting go*, 185w, draft)
- [x] `m75` — **M75** (Sagittarius · T3) · `scientific` → `m75__sleep__any__scientific-gemini` (*Messier 75 — held tight beyond the core*, 190w, draft)
- [x] `m59` — **M59** (Virgo · T3) · `scientific` → `m59__sleep__any__scientific-gemini` (*Messier 59 — the core that turns the other way*, 185w, draft)

#### Wave 30 (5 objects · 3 dreamy / 2 scientific — 100% Messier complete + Phase 4 kickoff · 150-draft milestone!) — ✅ Drafted
- [x] `m18` — **M18** (Sagittarius · T3) · `dreamy` → `m18__sleep__any__dreamy-gemini` (*Messier Eighteen — a quieter room*, 190w, draft)
- [x] `m89` — **M89** (Virgo · T3) · `scientific` → `m89__sleep__any__scientific-gemini` (*Messier 89 — A Quiet Sphere in Virgo*, 193w, draft)
- [x] `mizar` — **Mizar** (Ursa Major · T3 · Phase 4) · `scientific` → `mizar__sleep__any__scientific-gemini` (*Mizar and the Nested Orbits*, 191w, draft)
- [x] `la-superba` — **La Superba** (Canes Venatici · T3 · Phase 4) · `dreamy` → `la-superba__sleep__any__dreamy-gemini` (*The Slow Breath of La Superba*, 191w, draft)
- [x] `almach` — **Almach** (Andromeda · T3 · Phase 4) · `dreamy` → `almach__sleep__any__dreamy-gemini` (*Almach — four suns folded into one*, 182w, draft)

> **Phase 3 Complete (2026-12-23):** All **109 Messier objects** in `catalogObjects/` (`m1`–`m110`, excluding duplicate `m102`) now have sleep scripts in Firestore!

---

## Phase 4 — High-Material Named Stars & Iconic Asterisms

Curated named stars & asterisms in `catalogObjects` with strong astrophysics, observational stories, or cultural history (easy 150–200+ words each):

#### Wave 31 (5 objects · 2 dreamy / 3 scientific — Phase 4 Iconic Named Stars Round 1) — ✅ Drafted
- [x] `cor-caroli` — **Cor Caroli** (Canes Venatici · T3) · `scientific` → `cor-caroli__sleep__any__scientific-gemini` (*Cor Caroli — Sorted by Magnetism*, 190w, draft)
- [x] `rasalgethi` — **Rasalgethi** (Hercules · T3) · `dreamy` → `rasalgethi__sleep__any__dreamy-gemini` (*The Slow Breath of Rasalgethi*, 191w, draft)
- [x] `sheliak` — **Sheliak** (Lyra · T3) · `scientific` → `sheliak__sleep__any__scientific-gemini` (*Sheliak — the lengthening orbit*, 184w, draft)
- [x] `algieba` — **Algieba** (Leo · T3) · `scientific` → `algieba__sleep__any__scientific-gemini` (*Algieba — twin giants in slow orbit*, 192w, draft)
- [x] `izar` — **Izar** (Boötes · T3) · `dreamy` → `izar__sleep__any__dreamy-gemini` (*Two Colors Behind the Veil*, 191w, draft)

#### Wave 32 (5 objects · 3 dreamy / 2 scientific — Phase 4 Iconic Named Stars Round 2) — ✅ Drafted
- [x] `porrima` — **Porrima** (Virgo · T3) · `scientific` → `porrima__sleep__any__scientific-gemini` (*Porrima — twin suns on a long ellipse*, 188w, draft)
- [x] `cih` — **Cih / Gamma Cassiopeiae** (Cassiopeia · T3) · `scientific` → `cih__sleep__any__scientific-gemini` (*Cih — rings spun into the dark*, 193w, draft)
- [x] `alcor` — **Alcor** (Ursa Major · T3) · `dreamy` → `alcor__sleep__any__dreamy-gemini` (*Alcor, the Forgotten One*, 184w, draft)
- [x] `zubenelgenubi` — **Zubenelgenubi** (Libra · T3) · `dreamy` → `zubenelgenubi__sleep__any__dreamy-gemini` (*Four Stars Beside the Wandering Road*, 184w, draft)
- [x] `alpheratz` — **Alpheratz** (Andromeda · T3) · `dreamy` → `alpheratz__sleep__any__dreamy-gemini` (*Alpheratz — a border star beneath clouds of mercury*, 185w, draft)

#### Wave 33 (5 objects · 2 dreamy / 3 scientific — Phase 4 Iconic Named Stars Round 3) — ✅ Drafted
- [x] `mintaka` — **Mintaka** (Orion · T3) · `scientific` → `mintaka__sleep__any__scientific-gemini` (*Mintaka — five stars on the equator*, 191w, draft)
- [x] `achernar` — **Achernar** (Eridanus · T5/T6) · `scientific` → `achernar__sleep__any__scientific-gemini` (*Flattened by Its Own Spin*, 190w, draft)
- [x] `rigil-kentaurus` — **Rigil Kentaurus / Alpha Centauri** (Centaurus · T5) · `dreamy` → `rigil-kentaurus__sleep__any__dreamy-gemini` (*Two Suns at the Centaur's Foot*, 184w, draft)
- [x] `mirach` — **Mirach** (Andromeda · T3) · `dreamy` → `mirach__sleep__any__dreamy-gemini` (*Mirach — the warm ember and its distant ghost*, 183w, draft)
- [x] `eltanin` — **Eltanin** (Draco · T3) · `scientific` → `eltanin__sleep__any__scientific-gemini` (*Eltanin — the zenith star and the tilt of light*, 194w, draft)

#### Wave 34 (5 objects · 3 dreamy / 2 scientific — Phase 4 Iconic Named Stars Round 4) — ✅ Drafted
- [x] `alcyone` — **Alcyone** (Taurus · T3) · `dreamy` → `alcyone__sleep__any__dreamy-gemini` (*Alcyone — the halcyon light of a turning star*, 186w, draft)
- [x] `schedar` — **Schedar** (Cassiopeia · T3) · `scientific` → `schedar__sleep__any__scientific-gemini` (*Schedar — an orange giant in calm balance*, 194w, draft)
- [x] `enif` — **Enif** (Pegasus · T3) · `dreamy` → `enif__sleep__any__dreamy-gemini` (*Enif — an ember at the edge of Pegasus*, 187w, draft)
- [x] `kochab` — **Kochab** (Ursa Minor · T3) · `scientific` → `kochab__sleep__any__scientific-gemini` (*The Expanded Orange Giant*, 193w, draft)
- [x] `sualocin` — **Sualocin** (Delphinus · T3) · `dreamy` → `sualocin__sleep__any__dreamy-gemini` (*Sualocin — three lights in the dolphin's leap*, 179w, draft)

#### Wave 35 (5 objects · 2 dreamy / 3 scientific — Phase 4 Iconic Named Stars Round 5) — ✅ Drafted
- [x] `saiph` — **Saiph** (Orion · T3) · `scientific` → `saiph__sleep__any__scientific-gemini` (*Saiph — heat beyond visible light*, 193w, draft)
- [x] `mirfak` — **Mirfak** (Perseus · T3) · `dreamy` → `mirfak__sleep__any__dreamy-gemini` (*Mirfak — pale gold in a blue stream*, 180w, draft)
- [x] `sadr` — **Sadr** (Cygnus · T3) · `scientific` → `sadr__sleep__any__scientific-gemini` (*Sadr — solar warmth at supergiant scale*, 194w, draft)
- [x] `scheat` — **Scheat** (Pegasus · T3) · `dreamy` → `scheat__sleep__any__dreamy-gemini` (*Scheat — the quiet red corner*, 184w, draft)
- [x] `hadar` — **Hadar** (Centaurus · T5) · `scientific` → `hadar__sleep__any__scientific-gemini` (*Hadar — twin blue-white giants and a wide companion*, 192w, draft)

#### Wave 36 (5 objects · 3 dreamy / 2 scientific — Phase 4 Iconic Named Stars Round 6) — ✅ Drafted
- [x] `elnath` — **Elnath** (Taurus · T3) · `scientific` → `elnath__sleep__any__scientific-gemini` (*Elnath — a still atmosphere facing the outer galaxy*, 190w, draft)
- [x] `alhena` — **Alhena** (Gemini · T3) · `dreamy` → `alhena__sleep__any__dreamy-gemini` (*Alhena — the long, quiet turn*, 186w, draft)
- [x] `markab` — **Markab** (Pegasus · T3) · `scientific` → `markab__sleep__any__scientific-gemini` (*Markab — a subgiant in transition*, 185w, draft)
- [x] `rasalhague` — **Rasalhague** (Ophiuchus · T3) · `dreamy` → `rasalhague__sleep__any__dreamy-gemini` (*Rasalhague — white fire and hidden company*, 189w, draft)
- [x] `mimosa` — **Mimosa / Becrux** (Crux · T5) · `dreamy` → `mimosa__sleep__any__dreamy-gemini` (*Mimosa — a quiet breath beside the dark*, 187w, draft)

#### Wave 37 (5 objects · 2 dreamy / 3 scientific — Phase 4 Iconic Named Stars Round 7) — ✅ Drafted
- [x] `vindemiatrix` — **Vindemiatrix** (Virgo · T3) · `dreamy` → `vindemiatrix__sleep__any__dreamy-gemini` (*Vindemiatrix — the grape-gatherer at Virgo's rim*, 188w, draft)
- [x] `muphrid` — **Muphrid** (Boötes · T3) · `scientific` → `muphrid__sleep__any__scientific-gemini` (*A Twenty-Minute Pulse*, 192w, draft)
- [x] `sadalsuud` — **Sadalsuud** (Aquarius · T3) · `dreamy` → `sadalsuud__sleep__any__dreamy-gemini` (*Sadalsuud — warm lantern of early spring*, 187w, draft)
- [x] `diphda` — **Diphda** (Cetus · T3) · `scientific` → `diphda__sleep__any__scientific-gemini` (*Diphda — Helium Core and X-Ray Corona*, 189w, draft)
- [x] `deneb-algedi` — **Deneb Algedi** (Capricornus · T3) · `scientific` → `deneb-algedi__sleep__any__scientific-gemini` (*Deneb Algedi — a nearby eclipsing pair*, 191w, draft)

#### Wave 38 (5 objects · 3 dreamy / 2 scientific — Phase 4 Final Named Star + Iconic Asterisms Round 1 incl. C41) — ✅ Drafted
- [x] `gacrux` — **Gacrux** (Crux · T5) · `dreamy` → `gacrux__sleep__any__dreamy-gemini` (*Gacrux — a warm ember crowning Crux*, 186w, draft)
- [x] `ast-hyades` — **the Hyades (C41)** (Taurus · T2) · `scientific` → `ast-hyades__sleep__any__scientific-gemini` (*The Hyades — parallel motion and tidal tails*, 189w, draft)
- [x] `ast-big-dipper` — **the Big Dipper** (Ursa Major · T2) · `dreamy` → `ast-big-dipper__sleep__any__dreamy-gemini` (*The Big Dipper — turning through the seasons*, 188w, draft)
- [x] `ast-summer-triangle` — **the Summer Triangle** (Cygnus · T2) · `scientific` → `ast-summer-triangle__sleep__any__scientific-gemini` (*The Summer Triangle — three depths in one frame*, 186w, draft)
- [x] `ast-winter-hexagon` — **the Winter Hexagon** (Orion · T3) · `dreamy` → `ast-winter-hexagon__sleep__any__dreamy-gemini` (*The Winter Hexagon — a ring lent by distance*, 187w, draft)

#### Wave 39 (5 objects · 2 dreamy / 3 scientific — Phase 4 Iconic Asterisms Round 2) — ✅ Drafted
- [x] `ast-orions-belt` — **Orion's Belt** (Orion · T2) · `dreamy` → `ast-orions-belt__sleep__any__dreamy-gemini` (*Orion's Belt — a quiet compass of three*, 190w, draft)
- [x] `ast-teapot` — **the Teapot** (Sagittarius · T2) · `scientific` → `ast-teapot__sleep__any__scientific-gemini` (*The Teapot — an alignment in depth*, 191w, draft)
- [x] `ast-great-square` — **the Great Square of Pegasus** (Pegasus · T2) · `scientific` → `ast-great-square__sleep__any__scientific-gemini` (*The Great Square of Pegasus — a window beyond the disk*, 191w, draft)
- [x] `ast-coathanger` — **the Coathanger** (Vulpecula · T3) · `scientific` → `ast-coathanger__sleep__any__scientific-gemini` (*The Coathanger — a chance alignment*, 187w, draft)
- [x] `ast-northern-cross` — **the Northern Cross** (Cygnus · T2) · `dreamy` → `ast-northern-cross__sleep__any__dreamy-gemini` (*The Northern Cross — wide across the Milky Way*, 179w, draft)

#### Wave 40 (5 objects · 3 dreamy / 2 scientific — Phase 4 Finale · 200-draft milestone!) — ✅ Drafted
- [x] `ast-little-dipper` — **the Little Dipper** (Ursa Minor · T2) · `dreamy` → `ast-little-dipper__sleep__any__dreamy-gemini` (*The Slow Hand of Starlight*, 188w, draft)
- [x] `ast-sickle` — **the Sickle** (Leo · T3) · `scientific` → `ast-sickle__sleep__any__scientific-gemini` (*The Sickle of Leo — six depths along one line*, 190w, draft)
- [x] `ast-pointers` — **the Southern Pointers** (Centaurus · T2) · `dreamy` → `ast-pointers__sleep__any__dreamy-gemini` (*The Southern Pointers — two beacons in passing*, 190w, draft)
- [x] `ast-keystone` — **the Keystone** (Hercules · T3) · `scientific` → `ast-keystone__sleep__any__scientific-gemini` (*Four Depths of the Keystone*, 193w, draft)
- [x] `ast-great-diamond` — **the Great Diamond of Virgo** (Virgo · T3) · `dreamy` → `ast-great-diamond__sleep__any__dreamy-gemini` (*The Great Diamond of Virgo — a window past the Milky Way*, 190w, draft)

> **Phase 4 Complete (2026-12-23):** All **39 curated Phase 4 named stars** plus **14 iconic asterisms** (including Caldwell 41 `ast-hyades` and 100% of Tier-2 `well_known.json` asterisms) now have sleep scripts in Firestore (**200 BFS drafts**, exact 100/100 split)!

- **Classic binaries, multiples & variables:** `mizar`, `alcor`, `cor-caroli`, `la-superba`, `rasalgethi`, `sheliak`, `algieba`, `porrima`, `almach`, `izar`, `mintaka`, `saiph`, `cih`, `sualocin`, `zubenelgenubi`
- **Bright landmarks & navigational anchors:** `alpheratz`, `mirach`, `schedar`, `mirfak`, `alcyone`, `elnath`, `alhena`, `sadr`, `enif`, `scheat`, `markab`, `eltanin`, `kochab`, `rasalhague`, `vindemiatrix`, `muphrid`, `sadalsuud`, `diphda`, `deneb-algedi`, `achernar`, `rigil-kentaurus`, `hadar`, `mimosa`, `gacrux`
- **Iconic asterisms (once engine supports asterism tours):** `ast-big-dipper`, `ast-summer-triangle`, `ast-winter-hexagon`, `ast-teapot`, `ast-great-square`, `ast-hyades`, `ast-coathanger`, `ast-little-dipper`, `ast-northern-cross`, `ast-sickle`

---

## Phase 5 — Interesting Caldwell Objects (50 Imported Showpieces + C14 & C41)

> **Catalog Imported (2026-12-23):** Added 50 curated Caldwell showpieces (`c4`–`c106`, derived from OpenNGC via `tools/catalog/caldwell.json` + `tools/catalog/build_catalog.mjs`) to `catalogObjects/` via `tools/catalog/import_catalog.mjs --kind DEEP_SKY`. Together with **C14** (`ngc869`, drafted in Wave 12) and **C41** (`ast-hyades`, drafted in Phase 4), this covers **52** high-material Caldwell objects in 10 exact waves of 5 (25 `dreamy` / 25 `scientific`), including previously uncovered constellations **Camelopardalis, Lynx, Sextans, Sculptor, Vela, Ara, Dorado, and Tucana**.

### Northern / Mid-Latitude Caldwell Showpieces (37 objects in `caldwell.json` + C14 & C41)
| Caldwell | ID | Name / Designation | Constellation | Why it carries 150–200+ words |
| :--- | :--- | :--- | :--- | :--- |
| **C4** | `c4` | the Iris Nebula (NGC 7023) | Cepheus | Dusty reflection nebula glowing blue around a young Herbig Ae/Be star; extended red photoluminescence |
| **C5** | `c5` | the Hidden Galaxy (IC 342) | Camelopardalis | Huge nearby face-on spiral dimmed behind the Milky Way's dusty Zone of Avoidance |
| **C6** | `c6` | the Cat's Eye Nebula (NGC 6543) | Draco | Concentric shells and fast jets near the north ecliptic pole; one of the most intricate planetary nebulae |
| **C7** | `c7` | NGC 2403 | Camelopardalis | Bright M81-group spiral; first Cepheid distance measured outside the Local Group |
| **C9** | `c9` | the Cave Nebula (Sh2-155) | Cepheus | Ionized rim of an active molecular cloud illuminated at the edge of Cepheus OB3 |
| **C11** | `c11` | the Bubble Nebula (NGC 7635) | Cassiopeia | 7-light-year cavity blown by a fierce O-type star's wind into a molecular cloud |
| **C12** | `c12` | the Fireworks Galaxy (NGC 6946) | Cygnus/Cepheus | Ten observed supernovae in a century — the galaxy that refuses to stay quiet |
| **C13** | `c13` | the Owl Cluster (NGC 457) | Cassiopeia | Two bright eyes (Phi Cas) framing outstretched wings of faint cluster stars |
| **C14** | `ngc869` | Double Cluster (NGC 869/884) | Perseus | *Already drafted in Wave 12* |
| **C15** | `c15` | the Blinking Planetary (NGC 6826) | Cygnus | Averted-vision illusion toggling between bright central star and pale green halo |
| **C19** | `c19` | the Cocoon Nebula (IC 5146) | Cygnus | Glowing nursery at the end of a 15-light-year dark dust lane (Barnard 168) |
| **C20** | `c20` | the North America Nebula (NGC 7000) | Cygnus | Vast ionized hydrogen cloud sculpted visually by a foreground dark dust wall near Deneb |
| **C22** | `c22` | the Blue Snowball Nebula (NGC 7662) | Andromeda | High-surface-brightness blue-green dual-shell planetary nebula |
| **C23** | `c23` | the Silver Sliver Galaxy (NGC 891) | Andromeda | Edge-on spiral bisected by a razor-sharp dust lane; Milky Way look-alike |
| **C24** | `c24` | Perseus A (NGC 1275) | Perseus | Central dominant galaxy of the Perseus Cluster; filaments and acoustic ripples from its black hole |
| **C25** | `c25` | the Intergalactic Wanderer (NGC 2419) | Lynx | Remote globular cluster ~275,000–300,000 ly out — farther than the Magellanic Clouds |
| **C27** | `c27` | the Crescent Nebula (NGC 6888) | Cygnus | Wolf-Rayet star WR 136 slamming its fast wind into an earlier red-giant shell |
| **C30** | `c30` | NGC 7331 | Pegasus | "Milky Way twin" framed by the distant background Deer Lick Group |
| **C31** | `c31` | the Flaming Star Nebula (IC 405) | Auriga | Runaway star AE Aurigae flung from Orion millions of years ago, lighting a cloud it merely passes through |
| **C32** | `c32` | the Whale Galaxy (NGC 4631) | Canes Venatici | Warped edge-on starburst spiral accompanied by dwarf companion NGC 4627 |
| **C33** | `c33` | the Eastern Veil Nebula (NGC 6992) | Cygnus | Filamentary lacework along the eastern shock front of the Cygnus Loop supernova remnant |
| **C34** | `c34` | the Western Veil Nebula (NGC 6960) | Cygnus | The Witch's Broom — gossamer shock wave passing behind foreground star 52 Cygni |
| **C35** | `c35` | NGC 4889 | Coma Berenices | Supergiant elliptical at the heart of the Coma Cluster hosting a ~21-billion-solar-mass black hole |
| **C38** | `c38` | the Needle Galaxy (NGC 4565) | Coma Berenices | Razor-thin edge-on spiral spanning 100,000+ ly with a classic central bulge and dust lane |
| **C39** | `c39` | the Clownface Nebula (NGC 2392) | Gemini | Double-shelled planetary nebula with cometary knots streaming radially outward |
| **C41** | `ast-hyades` | the Hyades | Taurus | Nearest open cluster (~153 ly); cornerstone of the cosmic distance ladder (*drafted in Phase 4*) |
| **C43** | `c43` | the Little Sombrero Galaxy (NGC 7814) | Pegasus | Edge-on spiral with a broad luminous halo bisected by a dark equatorial dust band |
| **C46** | `c46` | Hubble's Variable Nebula (NGC 2261) | Monoceros | Fan-shaped reflection nebula whose moving dust shadows change visibly in weeks; Hale 200-inch first light |
| **C49** | `c49` | the Rosette Nebula (NGC 2238/2237) | Monoceros | Hollow rose of glowing hydrogen carved out by central cluster NGC 2244 (C50) |
| **C53** | `c53` | the Spindle Galaxy (NGC 3115) | Sextans | Bright lenticular galaxy hosting one of the first billion-solar-mass black holes weighed by star motions |
| **C55** | `c55` | the Saturn Nebula (NGC 7009) | Aquarius | Planetary nebula with two elongated ansae ("handles") giving it a ringed-planet silhouette |
| **C57** | `c57` | Barnard's Galaxy (NGC 6822) | Sagittarius | Nearby Local Group barred irregular dwarf; first galaxy beyond the Magellanic Clouds Hubble measured with Cepheids |
| **C59** | `c59` | the Ghost of Jupiter (NGC 3242) | Hydra | Planetary nebula about Jupiter's apparent angular size, glowing pale blue-green |
| **C60** | `c60` | the Antennae Galaxies (NGC 4038/4039, C60/C61) | Corvus | Two colliding spirals pulling long tidal tails of stars and triggering billions of new suns |
| **C63** | `c63` | the Helix Nebula (NGC 7293) | Aquarius | One of the closest bright planetary nebulae (~655 ly); giant eye with thousands of cometary knots |
| **C65** | `c65` | the Sculptor Galaxy (NGC 253) | Sculptor | Dusty starburst spiral driving galactic superwinds out of its core |
| **C69** | `c69` | the Bug Nebula (NGC 6302) | Scorpius | Bipolar planetary nebula with one of the hottest known central stars (>200,000 K) |
| **C70** | `c70` | NGC 300 | Sculptor | Face-on Sculptor Group spiral hosting one of the most massive known stellar black holes (NGC 300 X-1) |
| **C72** | `c72` | the String of Pearls Galaxy (NGC 55) | Sculptor | Edge-on barred irregular / Magellanic-type spiral spanning half a degree across the southern autumn sky |

### Southern Hemisphere Caldwell Showpieces (13 objects in `caldwell.json`)
| Caldwell | ID | Name / Designation | Constellation | Why it carries 150–200+ words |
| :--- | :--- | :--- | :--- | :--- |
| **C74** | `c74` | the Southern Ring Nebula (NGC 3132) | Vela | JWST first-release planetary nebula sculpted by multiple companions around a white dwarf |
| **C76** | `c76` | the Northern Jewel Box (NGC 6231) | Scorpius | Super-luminous young cluster of O/B supergiants and Wolf-Rayet stars at the head of the False Comet |
| **C77** | `c77` | Centaurus A (NGC 5128) | Centaurus | Nearest active radio galaxy; elliptical bisected by a massive dark dust lane from a merger |
| **C80** | `c80` | Omega Centauri (NGC 5139) | Centaurus | ~10 million stars — the largest globular cluster in the Milky Way, likely the stripped core of a dwarf galaxy |
| **C86** | `c86` | NGC 6397 | Ara | One of the two closest globular clusters to Earth (~7,800 ly); core-collapsed with a dense central cluster of remnants |
| **C91** | `c91` | the Wishing Well Cluster (NGC 3532) | Carina | Rich naked-eye southern open cluster; the very first target ever observed by the Hubble Space Telescope |
| **C92** | `c92` | the Carina Nebula (NGC 3372) | Carina | Colossal star-forming complex home to unstable hypergiant Eta Carinae (1840s Great Eruption) |
| **C94** | `c94` | the Jewel Box Cluster (NGC 4755) | Crux | John Herschel's "casket of variously coloured precious stones" — red supergiant amid blue-white stars |
| **C99** | `c99` | the Coalsack Nebula | Crux | Iconic dark molecular cloud silhouetted against the southern Milky Way; central to Aboriginal & Andean sky lore |
| **C100** | `c100` | the Running Chicken Nebula (IC 2944) | Centaurus | Glowing H II region famous for Thackeray's Globules — dense dark knots resisting erosion |
| **C102** | `c102` | the Southern Pleiades (IC 2602) | Carina | Bright naked-eye southern counterpart to the Pleiades, centered on Theta Carinae |
| **C103** | `c103` | the Tarantula Nebula (NGC 2070) | Dorado | Most active starburst region in the Local Group, sitting in the Large Magellanic Cloud |
| **C106** | `c106` | 47 Tucanae (NGC 104) | Tucana | Second brightest globular cluster in the sky, dense with millisecond pulsars near the SMC |

### Phase 5 Wave Execution (Waves 41–50 · 50 Caldwell Objects · 25 dreamy / 25 scientific)

#### Wave 41 (5 objects · 2 dreamy / 3 scientific — Caldwell BFS Round 1 · 5 newly opened constellations!) — ✅ Drafted
- [x] `c5` — **the Hidden Galaxy (C5 / IC 342)** (Camelopardalis · T1) · `scientific` → `c5__sleep__any__scientific-gemini` (*The Hidden Galaxy — spiral behind the dust*, 192w, draft)
- [x] `c25` — **the Intergalactic Wanderer (C25 / NGC 2419)** (Lynx · T1) · `dreamy` → `c25__sleep__any__dreamy-gemini` (*The Intergalactic Wanderer — a lantern at the rim*, 186w, draft)
- [x] `c53` — **the Spindle Galaxy (C53 / NGC 3115)** (Sextans · T1) · `scientific` → `c53__sleep__any__scientific-gemini` (*The Spindle Galaxy — a dormant billion-sun core*, 190w, draft)
- [x] `c65` — **the Sculptor Galaxy (C65 / NGC 253)** (Sculptor · T1) · `scientific` → `c65__sleep__any__scientific-gemini` (*The Sculptor Galaxy — starburst and superwind*, 193w, draft)
- [x] `c74` — **the Southern Ring Nebula (C74 / NGC 3132)** (Vela · T4) · `dreamy` → `c74__sleep__any__dreamy-gemini` (*The Southern Ring Nebula — pale foam in the dark*, 185w, draft)

#### Wave 42 (5 objects · 3 dreamy / 2 scientific — Caldwell BFS Round 2 · Ara, Dorado, Tucana + icons!) — ✅ Drafted
- [x] `c86` — **NGC 6397 (C86)** (Ara · T4) · `scientific` → `c86__sleep__any__scientific-gemini` (*NGC 6397 — Core Collapse in Ara*, 194w, draft)
- [x] `c103` — **the Tarantula Nebula (C103 / NGC 2070)** (Dorado · T4) · `dreamy` → `c103__sleep__any__dreamy-gemini` (*The Tarantula Nebula — a luminous web beyond our galaxy*, 187w, draft)
- [x] `c106` — **47 Tucanae (C106 / NGC 104)** (Tucana · T4) · `dreamy` → `c106__sleep__any__dreamy-gemini` (*47 Tucanae — a lantern in the foreground*, 189w, draft)
- [x] `c6` — **the Cat's Eye Nebula (C6 / NGC 6543)** (Draco · T1) · `scientific` → `c6__sleep__any__scientific-gemini` (*The Cat's Eye Nebula — nested shells of glowing gas*, 191w, draft)
- [x] `c63` — **the Helix Nebula (C63 / NGC 7293)** (Aquarius · T1) · `dreamy` → `c63__sleep__any__dreamy-gemini` (*The Helix Nebula — a star's slow farewell*, 190w, draft)

#### Wave 43 (5 objects · 2 dreamy / 3 scientific — Caldwell BFS Round 3) — ✅ Drafted
- [x] `c4` — **the Iris Nebula (C4 / NGC 7023)** (Cepheus · T1) · `dreamy` → `c4__sleep__any__dreamy-gemini` (*Petals of Borrowed Light*, 188w, draft)
- [x] `c11` — **the Bubble Nebula (C11 / NGC 7635)** (Cassiopeia · T1) · `scientific` → `c11__sleep__any__scientific-gemini` (*The Bubble Nebula — wind against a cold cloud*, 191w, draft)
- [x] `c12` — **the Fireworks Galaxy (C12 / NGC 6946)** (Cygnus · T1) · `scientific` → `c12__sleep__any__scientific-gemini` (*The Fireworks Galaxy — ten explosions and one quiet collapse*, 193w, draft)
- [x] `c22` — **the Blue Snowball Nebula (C22 / NGC 7662)** (Andromeda · T1) · `dreamy` → `c22__sleep__any__dreamy-gemini` (*The Blue Snowball Nebula — a lantern of aquamarine*, 180w, draft)
- [x] `c24` — **Perseus A (C24 / NGC 1275)** (Perseus · T1) · `scientific` → `c24__sleep__any__scientific-gemini` (*Perseus A — the deepest note in the cluster*, 188w, draft)

#### Wave 44 (5 objects · 3 dreamy / 2 scientific — Caldwell BFS Round 4) — ✅ Drafted
- [x] `c30` — **NGC 7331 (C30)** (Pegasus · T3) · `scientific` → `c30__sleep__any__scientific-gemini` (*NGC 7331 — an unbarred Milky Way analog*, 190w, draft)
- [x] `c31` — **the Flaming Star Nebula (C31 / IC 405)** (Auriga · T1) · `dreamy` → `c31__sleep__any__dreamy-gemini` (*A Passing Glow*, 191w, draft)
- [x] `c32` — **the Whale Galaxy (C32 / NGC 4631)** (Canes Venatici · T1) · `dreamy` → `c32__sleep__any__dreamy-gemini` (*The Pale Passage of the Whale Galaxy*, 185w, draft)
- [x] `c38` — **the Needle Galaxy (C38 / NGC 4565)** (Coma Berenices · T1) · `dreamy` → `c38__sleep__any__dreamy-gemini` (*The Needle Galaxy — a silver thread in profile*, 183w, draft)
- [x] `c39` — **the Clownface Nebula (C39 / NGC 2392)** (Gemini · T1) · `scientific` → `c39__sleep__any__scientific-gemini` (*The Clownface Nebula — a double shell seen pole-on*, 190w, draft)

#### Wave 45 (5 objects · 2 dreamy / 3 scientific — Caldwell BFS Round 5 · Halfway through Phase 5!) — ✅ Drafted
- [x] `c49` — **the Rosette Nebula (C49 / NGC 2238)** (Monoceros · T1) · `dreamy` → `c49__sleep__any__dreamy-gemini` (*The Rosette Nebula — an unseen bloom in the dark*, 186w, draft)
- [x] `c57` — **Barnard's Galaxy (C57 / NGC 6822)** (Sagittarius · T1) · `scientific` → `c57__sleep__any__scientific-gemini` (*Barnard's Galaxy — an untethered dwarf galaxy*, 188w, draft)
- [x] `c59` — **the Ghost of Jupiter (C59 / NGC 3242)** (Hydra · T1) · `dreamy` → `c59__sleep__any__dreamy-gemini` (*The Ghost of Jupiter — a sea-glass lantern*, 192w, draft)
- [x] `c60` — **the Antennae Galaxies (C60 / NGC 4038)** (Corvus · T1) · `scientific` → `c60__sleep__any__scientific-gemini` (*Tides of a Slow Merger*, 190w, draft)
- [x] `c69` — **the Bug Nebula (C69 / NGC 6302)** (Scorpius · T4) · `scientific` → `c69__sleep__any__scientific-gemini` (*The Bug Nebula — twin outflows from a veiled core*, 194w, draft)

#### Wave 46 (5 objects · 3 dreamy / 2 scientific — Caldwell BFS Round 6) — ✅ Drafted
- [x] `c77` — **Centaurus A (C77 / NGC 5128)** (Centaurus · T4) · `scientific` → `c77__sleep__any__scientific-gemini` (*Centaurus A — the nearest active radio galaxy*, 192w, draft)
- [x] `c80` — **Omega Centauri (C80 / NGC 5139)** (Centaurus · T4) · `dreamy` → `c80__sleep__any__dreamy-gemini` (*Omega Centauri — the heart of a vanished galaxy*, 184w, draft)
- [x] `c92` — **the Carina Nebula (C92 / NGC 3372)** (Carina · T4) · `dreamy` → `c92__sleep__any__dreamy-gemini` (*Cliffs of Luminous Mist*, 191w, draft)
- [x] `c94` — **the Jewel Box Cluster (C94 / NGC 4755)** (Crux · T4) · `dreamy` → `c94__sleep__any__dreamy-gemini` (*The Jewel Box Cluster — a treasury of coloured light*, 182w, draft)
- [x] `c7` — **NGC 2403 (C7)** (Camelopardalis · T3) · `scientific` → `c7__sleep__any__scientific-gemini` (*NGC 2403 — Cepheids beyond the Local Group*, 187w, draft)

#### Wave 47 (5 objects · 2 dreamy / 3 scientific — Caldwell BFS Round 7) — ✅ Drafted
- [x] `c9` — **the Cave Nebula (C9 / Sh2-155)** (Cepheus · T1) · `dreamy` → `c9__sleep__any__dreamy-gemini` (*A Rose-Lit Threshold*, 186w, draft)
- [x] `c13` — **the Owl Cluster (C13 / NGC 457)** (Cassiopeia · T1) · `dreamy` → `c13__sleep__any__dreamy-gemini` (*The Owl Cluster — silent wings across the night*, 189w, draft)
- [x] `c15` — **the Blinking Planetary (C15 / NGC 6826)** (Cygnus · T1) · `scientific` → `c15__sleep__any__scientific-gemini` (*The Blinking Planetary — steady light, shifting vision*, 188w, draft)
- [x] `c23` — **the Silver Sliver Galaxy (C23 / NGC 891)** (Andromeda · T1) · `scientific` → `c23__sleep__any__scientific-gemini` (*The Silver Sliver Galaxy — an edge-on galactic fountain*, 190w, draft)
- [x] `c35` — **NGC 4889 (C35)** (Coma Berenices · T3) · `scientific` → `c35__sleep__any__scientific-gemini` (*NGC 4889 — a dormant supergiant in Coma*, 192w, draft)

#### Wave 48 (5 objects · 3 dreamy / 2 scientific — Caldwell BFS Round 8) — ✅ Drafted
- [x] `c43` — **the Little Sombrero Galaxy (C43 / NGC 7814)** (Pegasus · T1) · `dreamy` → `c43__sleep__any__dreamy-gemini` (*The Little Sombrero Galaxy — made small by distance*, 188w, draft)
- [x] `c46` — **Hubble's Variable Nebula (C46 / NGC 2261)** (Monoceros · T1) · `scientific` → `c46__sleep__any__scientific-gemini` (*Hubble's Variable Nebula — shadows across a light year*, 189w, draft)
- [x] `c55` — **the Saturn Nebula (C55 / NGC 7009)** (Aquarius · T1) · `dreamy` → `c55__sleep__any__dreamy-gemini` (*The Saturn Nebula — a pale echo of rings*, 183w, draft)
- [x] `c70` — **NGC 300 (C70)** (Sculptor · T6) · `scientific` → `c70__sleep__any__scientific-gemini` (*NGC 300 — calm spiral and X-ray binary*, 190w, draft)
- [x] `c99` — **the Coalsack Nebula (C99)** (Crux · T4) · `dreamy` → `c99__sleep__any__dreamy-gemini` (*The Coalsack Nebula — a deep shade in the Milky Way*, 190w, draft)

#### Wave 49 (5 objects · 2 dreamy / 3 scientific — Caldwell BFS Round 9) — ✅ Drafted
- [x] `c19` — **the Cocoon Nebula (C19 / IC 5146)** (Cygnus · T1) · `dreamy` → `c19__sleep__any__dreamy-gemini` (*The Cocoon Nebula — rose light at the tip of a dark thread*, 180w, draft)
- [x] `c20` — **the North America Nebula (C20 / NGC 7000)** (Cygnus · T1) · `scientific` → `c20__sleep__any__scientific-gemini` (*The North America Nebula — a continent carved by dust*, 192w, draft)
- [x] `c72` — **the String of Pearls Galaxy (C72 / NGC 55)** (Sculptor · T4) · `dreamy` → `c72__sleep__any__dreamy-gemini` (*The String of Pearls Galaxy — a sideways strand of light*, 190w, draft)
- [x] `c76` — **the Northern Jewel Box (C76 / NGC 6231)** (Scorpius · T4) · `scientific` → `c76__sleep__any__scientific-gemini` (*The Northern Jewel Box — a newborn core of massive stars*, 191w, draft)
- [x] `c91` — **the Wishing Well Cluster (C91 / NGC 3532)** (Carina · T4) · `scientific` → `c91__sleep__any__scientific-gemini` (*Stars Sorted by Mass*, 189w, draft)

#### Wave 50 (5 objects · 3 dreamy / 2 scientific — Phase 5 Finale · 250-draft milestone!) — ✅ Drafted
- [x] `c27` — **the Crescent Nebula (C27 / NGC 6888)** (Cygnus · T1) · `scientific` → `c27__sleep__any__scientific-gemini` (*The Crescent Nebula — a star overtaking its own wind*, 191w, draft)
- [x] `c33` — **the Eastern Veil Nebula (C33 / NGC 6992)** (Cygnus · T1) · `dreamy` → `c33__sleep__any__dreamy-gemini` (*The Eastern Veil Nebula — silk loosening into night*, 181w, draft)
- [x] `c34` — **the Western Veil Nebula (C34 / NGC 6960)** (Cygnus · T1) · `scientific` → `c34__sleep__any__scientific-gemini` (*The Western Veil Nebula — an edge-on shock front*, 193w, draft)
- [x] `c100` — **the Running Chicken Nebula (C100 / IC 2944)** (Centaurus · T4) · `dreamy` → `c100__sleep__any__dreamy-gemini` (*The Running Chicken Nebula — dark ink in rose light*, 190w, draft)
- [x] `c102` — **the Southern Pleiades (C102 / IC 2602)** (Carina · T4) · `dreamy` → `c102__sleep__any__dreamy-gemini` (*A Scatter Outside of Time*, 188w, draft)

> **Phase 5 Complete (2026-12-23):** All **50 newly imported Caldwell showpieces** (`c4`–`c106`, plus C14 `ngc869` and C41 `ast-hyades` = **52 Caldwell objects total**) — and **100% of all 160 `DEEP_SKY` objects** in `catalogObjects/` — now have sleep scripts in Firestore (**250 BFS drafts**, exact **125 dreamy / 125 scientific** split)!

---

## Phase 6 — Multiple Scripts per Object (Multi-Register Depth)

Once breadth-first coverage across constellations + Messier + interesting Caldwell + storied stars is established, add second and third register takes to Tier 1 & Tier 2 objects:
- Every object with `dreamy` receives a `scientific` take (`scientific-gemini`)
- Every object with `scientific` receives a `dreamy` take (`dreamy-gemini`)
- High-story objects add `historical` (discovery drama: e.g., `m1`, `m31`, `m51`, `m42`, `saturn`, `algol`, `mira`, `uranus`, `barnard-s-star`) and `artistic` (colour/texture: e.g., `albireo`, `m57`, `m42`, `m20`, `m45`, `betelgeuse`, `antares`, `m104`).

---

## Execution Log

| Wave | Date (UTC) | Objects Drafted | Register Split | Status |
| :--- | :--- | :--- | :--- | :--- |
| Baseline | 2026-12-22 | `saturn`, `m45`, `m31`, `m13`, `m57` (`dreamy-gemini`) | 5 dreamy | ✅ Published (user-approved) |
| Wave 1 | 2026-12-23 | `m42`, `m51`, `m104`, `m81`, `m44` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 2 | 2026-12-23 | `m64`, `m83`, `m7`, `m11`, `m76` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 3 | 2026-12-23 | `sirius`, `arcturus`, `capella`, `regulus`, `fomalhaut` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 4 | 2026-12-23 | `procyon`, `pollux`, `jupiter`, `mars`, `venus` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 5 | 2026-12-23 | `polaris`, `thuban`, `barnard-s-star`, `m5`, `mercury` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 6 | 2026-12-23 | `uranus`, `m15`, `m2`, `m77`, `m52` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 7 | 2026-12-23 | `m74`, `m30`, `m79`, `m50`, `m46` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 8 | 2026-12-23 | `m71`, `alderamin`, `alphecca`, `hamal`, `zubeneschamali` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 9 | 2026-12-23 | `rotanev`, `gienah`, `cursa`, `phact`, `alkes` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 10 | 2026-12-23 | `canopus`, `proxima-centauri`, `acrux`, `unukalhai`, `praecipua` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 11 | 2026-12-23 | `betelgeuse`, `m1`, `antares`, `m101`, `m87` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 12 | 2026-12-23 | `m22`, `m63`, `m99`, `castor`, `ngc869` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 13 | 2026-12-23 | `aldebaran`, `spica`, `rigel`, `m82`, `m17` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 14 | 2026-12-23 | `m6`, `m97`, `m20`, `adhara`, `m43` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 15 | 2026-12-23 | `m24`, `alioth`, `alnitak`, `alnilam`, `bellatrix` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 16 | 2026-12-23 | `algol`, `mira`, `denebola`, `alphard`, `dubhe` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 17 | 2026-12-23 | `m3`, `m35`, `m92`, `m37`, `m4` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 18 | 2026-12-23 | `m67`, `m78`, `m65`, `m10`, `m32` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 19 | 2026-12-23 | `m41`, `m53`, `m39`, `m106`, `m49` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 20 | 2026-12-23 | `m55`, `m34`, `m68`, `m56`, `m103` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (100 drafts! 50/50 split) |
| Wave 21 | 2026-12-23 | `m110`, `m72`, `m36`, `m94`, `m100` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 22 | 2026-12-23 | `m66`, `m12`, `m47`, `m28`, `m48` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (110 drafts, 55/55 split) |
| Wave 23 | 2026-12-23 | `m38`, `m29`, `m80`, `m26`, `m108` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 24 | 2026-12-23 | `m73`, `m93`, `m88`, `m95`, `m60` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (120 drafts, 60/60 split) |
| Wave 25 | 2026-12-23 | `m14`, `m109`, `m85`, `m96`, `m54` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 26 | 2026-12-23 | `m40`, `m105`, `m19`, `m98`, `m25` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (130 drafts, 65/65 split) |
| Wave 27 | 2026-12-23 | `m91`, `m62`, `m23`, `m61`, `m84` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 28 | 2026-12-23 | `m9`, `m21`, `m86`, `m69`, `m58` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (140 drafts, 70/70 split) |
| Wave 29 | 2026-12-23 | `m107`, `m70`, `m90`, `m75`, `m59` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 30 | 2026-12-23 | `m18`, `m89`, `mizar`, `la-superba`, `almach` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (150 drafts! 75/75 split · 100% Messier complete!) |
| Wave 31 | 2026-12-23 | `cor-caroli`, `rasalgethi`, `sheliak`, `algieba`, `izar` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (unpublished) |
| Wave 32 | 2026-12-23 | `porrima`, `cih`, `alcor`, `zubenelgenubi`, `alpheratz` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (160 drafts, 80/80 split) |
| Wave 33 | 2026-12-23 | `mintaka`, `achernar`, `rigil-kentaurus`, `mirach`, `eltanin` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (165 drafts, 82/83 split) |
| Wave 34 | 2026-12-23 | `alcyone`, `schedar`, `enif`, `kochab`, `sualocin` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (170 drafts, 85/85 split) |
| Wave 35 | 2026-12-23 | `saiph`, `mirfak`, `sadr`, `scheat`, `hadar` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (175 drafts, 87/88 split) |
| Wave 36 | 2026-12-23 | `elnath`, `alhena`, `markab`, `rasalhague`, `mimosa` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (180 drafts, 90/90 split) |
| Wave 37 | 2026-12-23 | `vindemiatrix`, `muphrid`, `sadalsuud`, `diphda`, `deneb-algedi` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (185 drafts, 92/93 split) |
| Wave 38 | 2026-12-23 | `gacrux`, `ast-hyades`, `ast-big-dipper`, `ast-summer-triangle`, `ast-winter-hexagon` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (190 drafts, 95/95 split) |
| Wave 39 | 2026-12-23 | `ast-orions-belt`, `ast-teapot`, `ast-great-square`, `ast-coathanger`, `ast-northern-cross` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (195 drafts, 97/98 split) |
| Wave 40 | 2026-12-23 | `ast-little-dipper`, `ast-sickle`, `ast-pointers`, `ast-keystone`, `ast-great-diamond` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (200 drafts! 100/100 split · Phase 4 complete!) |
| Wave 41 | 2026-12-23 | `c5`, `c25`, `c53`, `c65`, `c74` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (205 drafts, 102/103 split) |
| Wave 42 | 2026-12-23 | `c86`, `c103`, `c106`, `c6`, `c63` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (210 drafts, 105/105 split) |
| Wave 43 | 2026-12-23 | `c4`, `c11`, `c12`, `c22`, `c24` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (215 drafts, 107/108 split) |
| Wave 44 | 2026-12-23 | `c30`, `c31`, `c32`, `c38`, `c39` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (220 drafts, 110/110 split) |
| Wave 45 | 2026-12-23 | `c49`, `c57`, `c59`, `c60`, `c69` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (225 drafts, 112/113 split · Phase 5 midpoint) |
| Wave 46 | 2026-12-23 | `c77`, `c80`, `c92`, `c94`, `c7` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (230 drafts, 115/115 split) |
| Wave 47 | 2026-12-23 | `c9`, `c13`, `c15`, `c23`, `c35` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (235 drafts, 117/118 split) |
| Wave 48 | 2026-12-23 | `c43`, `c46`, `c55`, `c70`, `c99` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (240 drafts, 120/120 split) |
| Wave 49 | 2026-12-23 | `c19`, `c20`, `c72`, `c76`, `c91` | 2 dreamy / 3 scientific | 📝 Drafted in Firestore (245 drafts, 122/123 split) |
| Wave 50 | 2026-12-23 | `c27`, `c33`, `c34`, `c100`, `c102` | 3 dreamy / 2 scientific | 📝 Drafted in Firestore (250 drafts! 125/125 split · Phase 5 complete!) |
| **Publish (Waves 1–50)** | 2026-12-23 | All 250 drafts from Phases 1–5 (Waves 1–50) | 125 dreamy / 125 scientific | ✅ Published (`publishedVersionId: v1`, `enabled: true`, `revision: 2`; **no TTS pre-caching**) |
