# Brand — SETTLED 2026-08-18

The name and the mark are chosen and Eric has confirmed both. This supersedes the "Still open"
list in `research/branding.md`; that file stays as the record of how we got here.

## Name

**Strange Seas.** Tagline: *A sea of stars.*

- App display name: `Strange Seas`
- The double reading (a sea of stars overhead / being rocked by waves) is intentional and does
  not need to be legible to work. Third reading, also intentional: Seas → **Cs** — the crescent
  mark *is* a C.
- Provenance / epigraph: Wordsworth, *The Prelude* (1850), Book III, on Newton's statue —
  "…a mind for ever / Voyaging through strange seas of Thought, alone." Public domain; this is
  where the name comes from and the line should appear somewhere in the product (about screen,
  store listing, or splash).
- `Middle Watch`, `Slow Sky`, `Nightside`, `Fathom` were the finalists it was tested against; all cut.
- Collision research (2026-08-18): no app named "Strange Seas" on Play or the App Store (Eric's
  manual Play search + web search agree); no USPTO hit for the exact phrase in casual search
  (nearest: "Strange Island", "Strange Music" — different classes); `strangeseas.com` is
  registered but serves a blank page (dormant, not a competing brand); `strangeseas.app` /
  `strange-seas.com` / `strangeseas.io` have no DNS. Residual risk is low. A formal TESS search
  at tmsearch.uspto.gov before first release is still cheap insurance.
- ⚠ Tagline caution: *Sea of Stars* is a well-known 2023 video game (Sabotage Studio), and
  *Journey* is a game title too. The descriptive tagline "A sea of stars" is fine; do **not**
  use "Journey on/through the sea of stars" as a display tagline — keep any "journey" phrasing
  to body copy, not titles.
- The application ID (`com.pfooti.nightsky`) is permanent after first Play release and does **not**
  have to match the display name — changing it later means a new listing with zero installs.

## Mark

A slim waning crescent, one object, drawn honestly. No star, no wavy baseline, no porthole.
Cusps point up and to the right.

Master art: [`assets/strange-seas-mark.svg`](assets/strange-seas-mark.svg) (ember fill) and
[`assets/strange-seas-mark-mono.svg`](assets/strange-seas-mark-mono.svg) (`currentColor`, for the
Android themed layer and any single-colour use).

Geometry — a lune of two equal circles, in a 120×120 box, rotated −30° about the centre:

```
<path d="M67.5 18.7 A42 42 0 1 0 67.5 101.3 A42 42 0 0 1 67.5 18.7 Z"
      transform="rotate(-30 60 60)"/>
```

Rules:
- Fill is a **solid shape** — never a stroke. It must survive 24px, greyscale and single-colour flat.
- No second element near the disc (a star, a dot, a brow) — it reads as a face immediately.
- The optional crater texture (low-opacity dark spots) is decorative only; drop it at small sizes
  and in the mono/themed layer, where it washes out.

## Palette (the night palette, unchanged from research/branding.md)

```
void     #0A0709   the ground — night screens
surface  #161012   cards, sheets, the timeline
raised   #221A1C   the active row, pressed states
line     #3A2A2E   rules and borders
ink      #F0E7DE   primary text — warm bone, never pure white
ember    #F5A87E   now: the live cue, the one thing happening; the mark's fill
ink-2    #9C867F   secondary text, upcoming cues
signal   #B23A2C   structure: horizon, dividers. Large shapes only
ink-3    #514240   timestamps, disabled. Never body text — fails contrast on purpose
```

**The load-bearing rule:** every state must be legible from luminance, weight or position. Colour
may reinforce a state and may never be the only thing carrying it. Checkable — desaturate a screen
and confirm nothing became ambiguous.

## Type

- Display / object names / body-serif: **Spectral** (400 regular, 500/600 for emphasis; italic for asides).
- Metadata / timestamps / labels / eyebrows: **IBM Plex Mono** (400/500), letter-spaced, often uppercase.
- Licensing (checked 2026-08-18): both are **SIL Open Font License** — free for commercial use,
  free to bundle in the APK and the web console (ship the OFL text alongside). Both are on Google
  Fonts. No cost, no encumbrance.

## Lockup

Mark + wordmark, mark set to roughly cap height, ~28px gap at display size. Wordmark is Spectral 400.
Stacked and mark-only (launcher, favicon) variants both approved.

## Open questions (for Eric — parked here 2026-08-18 while offline)

1. **In-app theme**: the app still runs its pre-brand colours (`night_background` is the old
   bluish `#05070F`, not the palette's void `#0A0709`, and the UI predates Spectral/Plex Mono).
   The launcher + notification icons are on-brand now; should the full night-palette + type pass
   over the app's screens happen next, or after the catalog/scriptgen work? (It touches every
   screen, so it wants its own pass.)
2. **Epigraph placement**: the Wordsworth line needs a home — about screen, Play Store listing
   long description, or both? (Splash is the other candidate but sleep mode argues against any
   extra screen at night.)

## Reference board

Full exploration and the in-context screens: `Strange Seas - Name and Mark, Round 3.dc.html`
(open in a browser).
