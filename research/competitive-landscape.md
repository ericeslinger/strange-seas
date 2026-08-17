# Who else is doing this

A scan of the Google Play store and the adjacent podcast/sleep-audio market, 2026-08-17.

**Short version: nobody is doing this.** Two adjacent categories exist, and one of them is closer
than is comfortable.

Caveat on method: `play.google.com` was unreachable from the machine this was run on, so listings
were read through vendor sites, user guides and review roundups rather than directly. Download
counts and current pricing are therefore unconfirmed.

---

## Neighbour 1 — planetarium apps with audio tours bolted on

This is the real overlap.

| App | Platform | Audio |
|---|---|---|
| **SkySafari 7** (Simulation Curriculum) | Android + iOS | "Guided Audio Tours" — **4+ hours** of narration on history, mythology and science, in the ~$3 Cosmos Collection IAP |
| **SkyPortal** (Celestron) | Android, free | Same engine, same 4 hours of narration; also lists what is overhead now |
| **universe2go+** (Innospiring / Omegon) | Android + iOS | **3+ hours**. Aim the phone at an object and narration starts. Built around a cardboard-viewer accessory, but planetarium mode plays the same audio phone-only |
| **Night Sky** (iCandi) | **iOS / tvOS / watchOS only** | Spatial-audio "chirps" to find an object by ear with AirPods, plus an AI assistant. Not on Play at all |
| Sky Tonight, Star Walk 2, Stellarium Mobile, SkyView | Android | No narration. (One roundup claims Stellarium Mobile has audio tours; Stellarium Labs' own materials do not, so treat that as wrong) |

All of these are **eyes-open, screen-driven, on-demand**. You point, tap, listen.

The telling detail is in SkySafari's own support documentation: *audio tours stop when the device
goes to sleep*, and the recommended workaround is to disable auto-lock. That is a product that has
never once considered someone lying down with their eyes closed.

## Neighbour 2 — sleep audio with space content

Calm's sleep stories, Headspace's sleepcasts, Slumber, Sleep Worlds: narration ducked over an
ambient bed — exactly our delivery shape — but the content is fiction and it has no idea where or
when you are.

Closest single thing is the **Bedtime Astronomy** podcast: AI-narrated, human-researched, ~234
episodes at ~17 minutes, explicitly "unwind and explore the universe before drifting off". Real
astronomy in a sleep register, zero sky awareness.

On the pure-ambience end, Celestial Sounds and Space: Deep Sleep Cosmic Noise are space-themed
noise with no words at all.

---

## What nobody has

The four load-bearing choices, unoccupied in combination:

1. **The claim is true right now.** Altitude floor, your location, your clock. Every audio tour
   above is a fixed recording that plays whether or not the object is up.
2. **Eyes closed is the design point**, not a degraded mode. Dropping magnitude and moonlight
   filters while keeping the altitude floor is a distinction nobody else has needed to make.
3. **All-night scheduling.** Dusk to dawn, plan-and-wait, cues at the moment they become true.
   Everyone else has a play button.
4. **Ducking under the listener's own music.** Nobody in the astronomy category touches audio
   focus; nobody in the sleep category lets you bring your own bed.

## Two things to take seriously

**The 4-hour benchmark.** SkySafari and universe2go ship 3–4 hours of narration as a ~$3 one-off.
The corpus today is 26 scripts / ~26k characters. The script-variety work in `PROGRESS.md` §3 is not
polish — it is what stands between a subscription and an obviously thinner corpus at ten times the
price. The multi-type axis (historical / scientific / informative / dreamy) is also the thing they
structurally cannot match, because a recorded tour cannot be re-registered.

**Celestron and Simulation Curriculum are one feature away.** They already own the ephemeris *and*
the narration; a "tonight, hands-free, screen off" mode is a small build for them. What they do not
have is the sleep framing, the register, or any reason to care — SkySafari's audience is telescope
owners. That is a real moat *as long as we compete on sleep, not on astronomy*. If the positioning
ever drifts toward "learn the sky", we are fighting a 4-hour corpus with 26 scripts.

---

## Sources

- [SkySafari Pro 8 user guide](https://userguide.skysafariastronomy.com/introduction)
- [Space.com — Put a Personal Astronomer in Your Pocket](https://www.space.com/40998-personal-astronomer-smartphone-mobile-apps.html)
- [Space.com — Best stargazing apps 2026](https://www.space.com/best-stargazing-apps)
- [universe2go](https://universe2go.com/en/)
- [Night Sky (Wikipedia)](https://en.wikipedia.org/wiki/Night_Sky_(app))
- [iCandi Apps](https://icandiapps.com/)
- [Bedtime Astronomy podcast](https://podcasts.apple.com/us/podcast/bedtime-astronomy/id1736397134)
- [Headspace sleepcasts](https://www.headspace.com/sleep/sleepcasts)
- [BBC Sky at Night — best astronomy apps](https://www.skyatnightmagazine.com/top-astronomy-kit/best-astronomy-stargazing-apps)
