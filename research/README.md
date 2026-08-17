# research/

Working notes that informed the product but are not the product. Expected to grow.

**Nothing here is binding.** When something in this directory gets decided, it moves to
`PROGRESS.md` §2 with its reasoning, and the note here stays as the record of how it was arrived
at. If the two ever disagree, `PROGRESS.md` is right.

| File | What it is |
|---|---|
| [`competitive-landscape.md`](competitive-landscape.md) | Who else ships something like this, and the two places we are exposed |
| [`branding.md`](branding.md) | Name candidates, mark studies, the night palette and the greyscale constraint |
| `names-for-the-night.html` | The brand board itself. Open in a browser; `img/` is rendered from it |
| `img/` | PNGs referenced by the markdown, exported from the board |

## Regenerating the images

`img/` is rendered from `names-for-the-night.html` with headless Chromium, so the two cannot drift.
There is no build step — the export was ad-hoc. If a mark changes, re-export by screenshotting the
relevant element rather than editing the PNG.
