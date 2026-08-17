# Branding and the night palette

Round two of the identity work, 2026-08-17. Two names still standing, four mark studies, and the
colour system the app will actually be built in.

Source of these images: [`names-for-the-night.html`](names-for-the-night.html) — open it in a
browser. Everything below is rendered from that file, so the two never drift.

Decisions that came out of this and are binding are in `PROGRESS.md` §2, not here. **This document
is a record of the exploration; that one is the record of what was chosen.**

---

## Where the names landed

| | Name | Status |
|---|---|---|
| ✓ | **Middle Watch** | Live. The 00:00–04:00 watch at sea — someone awake at the instruments while you sleep. Justifies a voice talking to you at 2am. |
| ✓ | **Strange Seas** | Live. Wordsworth by way of Infocom. Drifting and literary; earns the wavy baseline outright. |
| — | Dark Adapt | Cut as a name, **kept entire as the interface**. See the palette below. |
| — | small hours | Cut. Safest and least distinctive; nothing carries forward. |

**"Sea of stars" cannot be the name** — it is a well-known 2023 role-playing game. It is a good
tagline, and it works for both finalists, which is what a tagline should do.

Nautical stays tertiary: the wavy baseline and the vocabulary, nothing else. No rope, no brass, no
anchors. The sea is a metaphor for the sky here, not a theme.

---

## Mark studies

All four keep the wavy baseline (except 04, which trades it away deliberately) and drop the literal
porthole from round one.

![Four mark studies in colour, greyscale and the Android themed layer](img/marks-three-ways.png)

Each is shown three ways because the app has to survive three different flattenings: full colour,
the whole screen desaturated by Bedtime mode, and Android's single-colour themed-icon layer.

One rule governs all of them: **no meaning may depend on two shapes being different colours.** In
both the mono layer and greyscale, they may not be. So overlapping elements are separated by real
gaps rather than by hue — which is why the planet in study 01 has a visible space between it and
its ring.

| | | |
|---|---|---|
| <img src="img/mark-01-rise.png" width="150"> | **01 · Rise** | A ringed planet lifted clear of a horizon. The most legible at every size and the most conventional — a ringed planet is the most recognisable object in the sky and nobody has to be told what it is. *Reads for: Middle Watch.* |
| <img src="img/mark-02-the-s.png" width="150"> | **02 · The S** | One wave, one star, nothing else. Survives anything you do to it. The cost is that it says "calm" without saying "sky", and a lone four-point star is the most-used shape in the wellness category. *Reads for: either.* |
| <img src="img/mark-03-unrolling.png" width="150"> | **03 · Unrolling** — recommended | A single unbroken stroke that enters at the left as a sea, rises, and coils into a galaxy. The wave and the spiral are literally the same line, which is "sea of stars" in one gesture. It also stops trying to be a photograph of a galaxy and becomes a diagram of one. *Reads for: either; strongest for Strange Seas.* |
| <img src="img/mark-04-barred.png" width="150"> | **04 · Barred** | An actual barred spiral: bright bar, two arms from its ends, faint disc behind. The literal answer to "it doesn't look much like a galaxy", and the price is visible — it is the one study that gives up the wavy baseline, because a galaxy drawn large enough to read as a galaxy leaves no room for a horizon under it. |

### Two things learned by drawing

- **Check every mark for faces.** Round one had two stars scattered over a curved line in both
  candidate marks, and both read as a frowning face before they read as a sky. Pareidolia wins
  every time; it has to be designed against explicitly.
- **A disc centred inside a ring reads as an eye.** The first Saturn sat dead centre in the
  porthole and became a pupil in an iris. Offsetting the planet and tilting the ring fixed it.

---

## The night palette

![The palette in colour and in greyscale](img/palette.png)

Astronomers work by red light to protect dark adaptation; red is also the least sleep-disrupting
light there is. Two independent reasons for the same answer.

```
void     #0A0709   the ground — night screens
surface  #161012   cards, sheets, the timeline
raised   #221A1C   the active row, pressed states
line     #3A2A2E   rules and borders
ink      #F0E7DE   primary text — warm bone, never pure white
ember    #F5A87E   now: the live cue, the one thing happening
ink-2    #9C867F   secondary text, upcoming cues
signal   #B23A2C   structure: the horizon, dividers. Large shapes only
ink-3    #514240   timestamps, disabled. Never body text — fails contrast on purpose
```

### The trap this palette was built around

Saturated red is **dark** in luminance — the green channel carries most of the perceived brightness
and red has almost none of it. So a red that looks vivid can turn into the same grey as your
secondary text the moment the screen is desaturated.

The first draft of this ramp did exactly that: `ember` and `ink-2` landed **1.09 apart in
greyscale**, which is invisible. `signal` and `ink-3` were at 1.24. The ramp above is re-spaced so
every foreground role sits on its own rung in both renderings:

| Neighbours on the ladder | Contrast in greyscale |
|---|---|
| ink → ember | 1.58 |
| ember → ink-2 | 1.76 |
| ink-2 → signal | 1.74 |
| signal → ink-3 | 1.62 |

Figures are computed, not estimated: relative luminance per WCAG 2.x, greyscale by mapping that
luminance back to sRGB.

### The proof

![The same screen as designed and desaturated](img/tonight-proof.png)

The same markup twice, the second with the colour taken out the way Bedtime mode does it. The live
cue still reads as the live cue, because its state is carried by three things at once: it is
brighter, it is heavier, and it has a bar.

**The rule this gives you:** every state must be legible from luminance, weight or position. Colour
may reinforce a state and may never be the only thing carrying it. That is checkable — screenshot a
screen, desaturate it, confirm nothing became ambiguous.

---

## Postures

`Eyes closed` / `Eyes open` replaces `Sleep` / `Stargazing`. It names something a person actually
knows about themselves; nobody knows what magnitude limit they want.

| What it sets | Eyes closed | Eyes open |
|---|---|---|
| altitude floor | **kept** | **kept** |
| magnitude filter | off — nothing has to be visible | on — you have to be able to find it |
| moonlight filter | off | on |
| script `mode` | `sleep` | `stargazing` |
| register | dreamy, leaning fantastic | informative, leaning naturalist |
| voice cluster | Far Country | Fieldnote |
| pace | slow, long gaps between phrases | measured |
| screen | off, or void with ember only | red map, dimmed |

The altitude floor is the invariant, and is deliberately **not** part of the bundle — a posture is
not allowed to move the thing that makes a cue true.

See `PROGRESS.md` §2 for the principle and its corollary.

---

## Voice registers

Four clusters. No narrator persona — what is named is the *register*, how a thing is said, not who
is saying it.

| Cluster | When | Sounds like |
|---|---|---|
| **Fieldnote** | Eyes open, default | Warm, precise, quietly delighted to have noticed something. Facts delivered as gifts rather than as data. |
| **Deep Field** | Eyes open, grander | Awed and patient. Long sentences that arrive somewhere. The scale voice. |
| **Far Country** | Eyes closed, default | The fantastic register. Slower, stranger, more silence than speech. Images rather than explanations. |
| **Close** | Eyes closed, late | Near-whisper, narrow dynamic range, nothing that can startle. For the third hour. |

Each cluster is a voice, a style preset and a pace, resolved server-side. The client sends
`far-country`, never a provider voice name. Rules and their traps are in `PROGRESS.md` §2.

---

## Still open

- **The name.** Both finalists are live and they pull differently — one promises company, the other
  promises drift. The mark does not force the choice; studies 02 and 03 work for either.
- **Whether the porthole comes back.** It was Middle Watch's most distinctive idea and none of
  these four keep it. Worth one more study putting the unrolling stroke inside a ring.
- **Whether "Close" is a cluster or a time-of-night behaviour** — it may not be something to pick
  so much as what every cluster becomes after 3am.
- **Trademark, domain and Play Store name collisions are unchecked** for both finalists.
- **The application ID is permanent after the first Play release.** `com.pfooti.nightsky` cannot
  change without becoming a new listing with zero installs and zero reviews. Decide the name before
  publishing. The Firebase project ID (`narrated-night-sky`) is internal and can stay as it is.
