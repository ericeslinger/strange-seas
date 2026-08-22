/**
 * The research-source registry: where fetched ground truth comes from
 * (schema: research.ts; fetcher: fetch_research.mjs).
 *
 * Each entry is { id, label, appliesTo(object), fetch(object, get) } where
 * `get` is the rate-limited HTTP text getter the runner supplies — a fetcher
 * never talks to the network directly, so the politeness policy lives in one
 * place. `fetch` returns { url, title?, text } or throws with a reason.
 *
 * Adding a source is adding an entry here. Candidates already named for
 * later: ESA/Hubble object pages and astropixels — both need a URL-resolution
 * strategy before they can be entries, because a scraper that guesses URLs
 * and quietly 404s is worse than no source at all.
 */

/** Crude but adequate HTML→text for the static reference pages fetched here. */
export function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|table|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&deg;/gi, '°')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** "the Crab Nebula" → "Crab Nebula": search engines do not want the article. */
const bareName = (object) => object.displayName.replace(/^the\s+/i, '');

/**
 * What to type into Wikipedia's search box for this object. The kind hint
 * disambiguates the one-word names — plain "Vega" can reach the airline,
 * "Mercury" the element — and Messier objects search best by designation.
 */
export function wikipediaQueryFor(object) {
  if (object.catalog?.messier) {
    return `Messier ${String(object.catalog.messier).replace(/^M/i, '')}`;
  }
  switch (object.kind) {
    case 'MOON':
      return 'Moon';
    case 'PLANET':
      return `${bareName(object)} planet`;
    case 'STAR':
      return `${bareName(object)} star`;
    case 'CONSTELLATION':
      return `${bareName(object)} constellation`;
    case 'ASTERISM':
      return `${bareName(object)} asterism`;
    default:
      return bareName(object);
  }
}

async function fetchWikipedia(object, get) {
  const api = 'https://en.wikipedia.org/w/api.php';
  const search = JSON.parse(
    await get(
      `${api}?action=query&list=search&srlimit=1&format=json&srsearch=` +
        encodeURIComponent(wikipediaQueryFor(object)),
    ),
  );
  const title = search?.query?.search?.[0]?.title;
  if (!title) throw new Error(`no Wikipedia search hit for "${wikipediaQueryFor(object)}"`);

  const extract = JSON.parse(
    await get(
      `${api}?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=` +
        encodeURIComponent(title),
    ),
  );
  const pages = extract?.query?.pages ?? {};
  const text = Object.values(pages)[0]?.extract;
  if (!text || !text.trim()) throw new Error(`empty extract for "${title}"`);
  return {
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
    title,
    text,
  };
}

/**
 * SEDS' Messier pages (messier.seds.org) — zero-padded, with a fallback
 * probe. Plain http on purpose: the server offers no TLS (the https
 * handshake fails outright, probed 2026-08-22), and reference text fetched by
 * a tool a human reviews is an acceptable place to accept that.
 */
async function fetchSeds(object, get) {
  const number = String(object.catalog.messier).replace(/^M/i, '');
  const candidates = [
    `http://www.messier.seds.org/m/m${number.padStart(3, '0')}.html`,
    `http://www.messier.seds.org/m/m${number}.html`,
  ];
  let lastError;
  for (const url of [...new Set(candidates)]) {
    try {
      const text = htmlToText(await get(url));
      if (text.length < 200) throw new Error(`suspiciously short page at ${url}`);
      return { url, title: `SEDS Messier ${number}`, text };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** NASA NSSDC planetary fact sheets — static tables of the actual numbers. */
async function fetchNssdc(object, get) {
  const url = `https://nssdc.gsfc.nasa.gov/planetary/factsheet/${object.id}fact.html`;
  const text = htmlToText(await get(url));
  if (text.length < 200) throw new Error(`suspiciously short page at ${url}`);
  return { url, title: `NSSDC ${object.displayName} fact sheet`, text };
}

export const SOURCES = [
  { id: 'wikipedia', label: 'Wikipedia', appliesTo: () => true, fetch: fetchWikipedia },
  {
    id: 'seds',
    label: 'SEDS Messier pages',
    appliesTo: (object) => object.catalog?.messier != null,
    fetch: fetchSeds,
  },
  {
    // DISABLED 2026-08-22: nssdc.gsfc.nasa.gov now 301s every path to a
    // generic nasa.gov archive-status page, so this fetched seven identical
    // homepages as "planet facts" (caught by Eric spot-checking Firestore;
    // the bad docs were deleted). The fact sheets need a new home —
    // science.nasa.gov/jupiter/jupiter-facts/ exists but the moon/mercury
    // shapes 404, so the URL scheme is not uniform — before this re-enables.
    // The mentions-the-object guard in fetch_research.mjs now exists to
    // catch exactly this failure mode.
    id: 'nssdc',
    label: 'NASA NSSDC fact sheets (dead host — kept for the record)',
    appliesTo: () => false,
    fetch: fetchNssdc,
  },
];
