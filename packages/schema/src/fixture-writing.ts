// Writing the stock corpus: the prompts, the splitter that turns one model reply into
// many phrasings, and the lint that stands in for a fact-checker.
//
// Prompts live in code rather than in Firestore (PLAN §3, decision 15): git's change
// trail is the better one, and these are edited by editing the repo. `docs/tour-grammar.md`
// §3 is where the opening prompt was settled and is the prose version of it.
//
// There is no research stage and no fact-check stage for a fixture, because there is
// nothing to be wrong *about*. What replaces the fact-checker is `lintFixture` below —
// deterministic, free, stricter than a model, and unlike a model it cannot be talked
// round. The one truth a fixture can violate is precision: a direction cue names a
// 25°×22.5° band of sky, so any wording finer than that band is a lie the listener can
// check by opening their eyes.
import { FIXTURES_BY_ID, type Fixture, type FixtureFamily } from './fixtures.js';

/** The sixteen compass names, longest first so `north-northeast` matches before `north`. */
const COMPASS = [
  'north-northeast', 'east-northeast', 'east-southeast', 'south-southeast',
  'south-southwest', 'west-southwest', 'west-northwest', 'north-northwest',
  'northeast', 'southeast', 'southwest', 'northwest',
  'north', 'east', 'south', 'west',
];

/**
 * Words that tie an opening to a night it was not written for. `may` is deliberately
 * absent: "you may close your eyes" is exactly the register these are written in, and a
 * rule that rejects the good line to catch the month is a rule that gets switched off.
 * `march` and `fall` are here despite the same ambiguity because neither reads naturally
 * in a sleep opening, so the false-positive rate is nearly zero.
 */
const CALENDAR = [
  'january', 'february', 'march', 'april', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'spring', 'summer', 'autumn', 'fall', 'winter',
  'tonight', 'midnight', 'hemisphere',
];

/**
 * Words that claim the zenith. They belong to `fx-dir-overhead` and to nothing else: the
 * high band starts at 55°, and "overhead" about something two-thirds of the way up is the
 * precise sort of overreach these cues exist to avoid. Found by reading the first real
 * batch, where one high-north phrasing opened "Overhead and leaning north".
 */
const ZENITH_WORDS = [
  'overhead', 'straight up', 'directly above', 'directly overhead', 'zenith',
  'top of the sky', 'highest point',
];

/** The mirror image: the overhead slot cannot describe something near the ground. */
const HORIZON_WORDS = ['horizon', 'near the ground', 'ground level', 'skyline', 'rooftop'];

/** The only bracketed markup allowed through: N14's two tags, and nothing else. */
const ALLOWED_TAGS = ['[whisper]', '[breathe]'];

// ---------------------------------------------------------------------------
// Prompts

export const FIXTURE_SYSTEM =
  'You write for Strange Seas, which narrates the real night sky to someone lying in the ' +
  'dark with their eyes already closed, over a quiet music bed. The voice is low, ' +
  'unhurried and near-monotone. For eyes closed that flatness is the product and not a ' +
  'limitation: the job is to release attention, not to hold it, so a line that is more ' +
  'interesting than it needs to be is a defect. Never ask the listener a question and ' +
  'never give them anything to decide.';

/**
 * What each family's clips have to do, beyond the per-slot brief carried on the catalogue
 * row. Kept separate from the brief because a brief describes one slot and this describes
 * the family — 49 direction cues share every word of this.
 */
export const FAMILY_PROMPTS: Record<FixtureFamily, string> = {
  opening:
    'Each opening is the first thing anyone hears in a session, spoken to one person in ' +
    'the present tense and the second person. It must land somewhere outward rather than ' +
    'on an instruction, and it must not promise anything specific about what comes next, ' +
    'or say "welcome back" or "tonight we will" or anything else that implies a lesson.\n' +
    'Beyond that, these are ingredients and not an order of service. Use the ones that ' +
    'suit the version you are writing and leave the rest out: the eyes already closed and ' +
    'nothing left to look at; the music, already playing; the planet turning and carrying ' +
    'the listener with it; the room falling away; light that is old and far off; the ' +
    'listener held still while everything around them moves. **No single opening should ' +
    'use more than about half of them.** An opening that touches every ingredient is the ' +
    'same opening every other writer produced.',
  direction:
    'Each line turns the mind\'s eye to one region of sky and then stops. It is followed ' +
    'by music, so it needs no hand-off and no closing thought. The region is a band, not a ' +
    'point: never a number, never a degree, never a rooftop or a treeline, never a named ' +
    'object. Do not mention any compass direction other than the one given. The height ' +
    'matters as much as the bearing and is the half that slips: "overhead", "straight up" ' +
    'and "directly above" mean the very top of the sky and belong only to the cue that ' +
    'says so — a high cue is high, not overhead, and a middle one is neither. **Point, do ' +
    'not define.** Say where it is the way you would to someone lying beside you, in one ' +
    'move; do not explain the region, and do not describe it by listing what it is not.',
  settle:
    'The beat between "go there" and "here is what it is". Two to five words. A statement, ' +
    'never a question — a question asks a half-asleep listener for an answer.',
  transition:
    'Moves from the shape to something inside it. It is read before an object it cannot ' +
    'know about, so it must say nothing about what that object is, where it is, or how ' +
    'far away. Direction of travel only: closer in, further along, deeper.',
  release:
    'Ends a tour and gives the sky back, then silence. Promise nothing about what comes ' +
    'next: the listener may well not be awake for it.',
};

/** How long each family's clips run, in words. Both ends matter; a long settle is not a settle. */
export const FAMILY_WORD_RANGE: Record<FixtureFamily, [number, number]> = {
  opening: [40, 75],
  direction: [6, 22],
  settle: [1, 6],
  transition: [3, 14],
  release: [4, 18],
};

/**
 * Distinct structural seeds, one handed to each version.
 *
 * Asking a model for variety does not produce it — the first real run of the openings came
 * back as fifteen takes on one arc, because the family prompt described that arc in order
 * and each version obeyed it. This is the same answer the scheduler gives to the same
 * problem: **construct the variety rather than request it.** Each version gets a different
 * place to start and a different thing to do, so no two can converge without disobeying.
 *
 * Only the openings have these. The other families are a sentence long, played once per
 * tour, and their variants are heard days apart.
 */
export const OPENING_SHAPES: string[] = [
  'Start with the body — weight, warmth, the dark behind the eyelids — and do not reach ' +
    'the sky until the last sentence.',
  'Start at the largest scale you can and come inward, ending on the listener themselves.',
  'Start with the music, as something already happening that they have just noticed.',
  'Start mid-motion: the turning is already underway and they are already on it.',
  'Start by naming what they are about to stop doing, and let everything else follow from ' +
    'the stopping.',
  'Start with how long the light has been travelling, and let the room arrive late.',
  'Start with the room, in detail, and dissolve it.',
  'Hold one single image for the whole opening. No arc at all — one picture, turned over.',
  'Start with the sea, and stay with water as the way of describing everything else.',
  'Start with breathing, and let the rhythm of the sentences follow it.',
  'Start with the fact that nothing has to be seen — that seeing was never the point here.',
  'Start with stillness set against motion: they are not moving and everything else is.',
  'Start flat and plain, almost like a statement of fact, and let it open only at the end.',
  'Start with the dark itself as a place rather than an absence.',
  'Start with distance as a number of things between them and the nearest star, without ' +
    'counting any of them.',
];

/** The marker the model separates phrasings with. Chosen to be unsayable, so a stray one shows. */
export const FIXTURE_SEPARATOR = '===';

/**
 * The whole user prompt for one fixture: the family's job, the slot's brief, and the count.
 *
 * One call produces every phrasing of one slot rather than one call each. That is not only
 * cheaper: a model asked for eight variants at once can see the seven it has already
 * written and make the eighth different, which is the entire point of having variants.
 */
export function fixturePrompt(fixture: Fixture, count: number): string {
  const [min, max] = FAMILY_WORD_RANGE[fixture.family];
  const shapes = fixture.family === 'opening' ? OPENING_SHAPES : [];
  const assignments = shapes.length
    ? [
        '',
        'EACH VERSION HAS ITS OWN SHAPE. Follow the one given; do not blend them, and do ' +
          'not fall back into the shape of the version before it.',
        ...Array.from({ length: count }, (_, i) => `  ${i + 1}. ${shapes[i % shapes.length]}`),
      ]
    : [
        '',
        'They will be chosen between at random on different nights, so they must differ in ' +
          'image and in sentence shape, not merely in word order. No two may begin with the ' +
          'same word.',
      ];
  return [
    `Write ${count} different versions of one short piece of narration.`,
    '',
    `WHAT THIS ONE IS: ${fixture.brief}`,
    '',
    `THE FAMILY IT BELONGS TO: ${FAMILY_PROMPTS[fixture.family]}`,
    '',
    `LENGTH: ${min} to ${max} words each.`,
    ...assignments,
    '',
    'No digits and no degree signs — write any number as a word, or better, not at all.',
    '',
    `FORMAT: exactly ${count} versions, in the order of the shapes above, each on its own ` +
      `line, each line beginning with "${FIXTURE_SEPARATOR} " and nothing else. No ` +
      'numbering, no commentary, no preamble.',
  ].join('\n');
}

/**
 * How many versions open the same way — the cheapest measure of the thing that went wrong
 * the first time. Returns the repeated openings, commonest first.
 *
 * Deliberately a report and not a lint rule: sameness is a matter of taste and a whole
 * batch's property, while the lint judges one clip against a rule it can be wrong about.
 * A lint that failed on taste would be a lint somebody argues with.
 */
export function repeatedOpeners(texts: string[], words = 3): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const text of texts) {
    const opener = text.toLowerCase().replace(/[^a-z\s]/g, '').trim().split(/\s+/).slice(0, words).join(' ');
    if (opener) counts.set(opener, (counts.get(opener) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
}

// ---------------------------------------------------------------------------
// Splitting

/**
 * One model reply into its phrasings.
 *
 * Borrowed from `splitPanes` (N8) and for the same reason: **this function can only cut,
 * never write.** Every string it returns is a substring of what went in, so no phrasing
 * can be quietly improved on its way to the corpus, and the test is the inverse rather
 * than a set of examples.
 */
export function splitFixtureDraft(reply: string): string[] {
  // Everything before the first separator is preamble by definition — "Here you go!" is
  // the commonest model reply there is, and shipping it as an opening would be the sort
  // of error nobody catches until they hear it. Losing a phrasing to a missing leading
  // separator is the safer failure, and the caller counts what it got.
  const [, ...pieces] = reply.split(new RegExp(`^[ \\t]*${FIXTURE_SEPARATOR}+[ \\t]*`, 'gm'));
  return pieces.map((piece) => piece.trim()).filter((piece) => piece.length > 0);
}

// ---------------------------------------------------------------------------
// The lint

export interface LintFinding {
  /** Which rule; stable enough to filter on. */
  rule: string;
  detail: string;
}

function compassMentions(text: string): string[] {
  let remaining = text.toLowerCase();
  const found: string[] = [];
  for (const point of COMPASS) {
    // Longest first, and each match is consumed, so "north-northeast" is one mention
    // rather than three overlapping ones.
    while (remaining.includes(point)) {
      found.push(point);
      remaining = remaining.replace(point, ' ');
    }
  }
  return found;
}

/** The compass point a direction fixture is filed under, or null for `fx-dir-overhead`. */
export function slotCompassPoint(fixtureId: string): string | null {
  const slot = fixtureId.replace(/^fx-dir-/, '');
  if (slot === 'overhead') return null;
  return slot.replace(/^(high|mid|low)-/, '');
}

/** Which altitude band a direction fixture is filed under. */
export function slotBand(fixtureId: string): 'overhead' | 'high' | 'mid' | 'low' | null {
  const slot = fixtureId.replace(/^fx-dir-/, '');
  if (slot === 'overhead') return 'overhead';
  const band = slot.match(/^(high|mid|low)-/)?.[1];
  return (band as 'high' | 'mid' | 'low') ?? null;
}

/**
 * The text with its negations removed, so the band check sees only what the clip *claims*.
 *
 * The same distinction the compass rule makes between locating and mentioning. "Neither
 * high nor low" and "short of the highest point" are the right words for a middle band and
 * a high one, and a rule that reads them as claims rejects the best writing in the batch —
 * which is how a lint gets switched off. So the negated span goes before the check runs.
 */
function withoutNegations(text: string): string {
  return text
    .replace(/neither\b[^.;]*?\bnor\b[^.;,]*/gi, ' ')
    .replace(
      /\b(?:not|never|nor|short of|beneath|below|under|without reaching|well below|clear of|away from)\s+(?:the\s+)?(?:highest point|very top|top|crest|overhead|zenith|high|low)\b/gi,
      ' ',
    );
}

function mentionsAny(text: string, words: string[]): string | null {
  const lower = text.toLowerCase();
  return words.find((word) => lower.includes(word)) ?? null;
}

/**
 * Everything that can be checked without a model. Empty means the text may go in.
 *
 * These are the rules the corpus cannot survive being wrong about, so they are refusals
 * rather than warnings. Taste is not in here — it is not checkable and it is Eric's.
 */
export function lintFixture(fixtureId: string, text: string): LintFinding[] {
  const findings: LintFinding[] = [];
  const fixture = FIXTURES_BY_ID.get(fixtureId);
  if (!fixture) return [{ rule: 'unknown-fixture', detail: `no fixture called ${fixtureId}` }];

  const bare = ALLOWED_TAGS.reduce((t, tag) => t.replaceAll(tag, ' '), text);

  if (/\d/.test(bare)) {
    findings.push({ rule: 'digits', detail: 'write numbers as words, or leave them out' });
  }
  if (bare.includes('°')) {
    findings.push({ rule: 'degrees', detail: 'a degree sign is precision the band cannot support' });
  }
  if (/[[\]]/.test(bare)) {
    findings.push({ rule: 'markup', detail: `the only tags are ${ALLOWED_TAGS.join(' and ')}` });
  }
  if (bare.includes('?')) {
    findings.push({ rule: 'question', detail: 'never ask a half-asleep listener anything' });
  }

  const words = bare.trim().split(/\s+/).filter(Boolean).length;
  const [min, max] = FAMILY_WORD_RANGE[fixture.family];
  if (words < min || words > max) {
    findings.push({ rule: 'length', detail: `${words} words; ${fixture.family} wants ${min}–${max}` });
  }

  const mentions = compassMentions(bare);
  if (fixture.family === 'direction') {
    const expected = slotCompassPoint(fixture.id);
    if (expected === null && mentions.length > 0) {
      findings.push({
        rule: 'compass',
        detail: `overhead has no direction, but this says ${[...new Set(mentions)].join(', ')}`,
      });
    }
    if (expected !== null) {
      if (!mentions.includes(expected)) {
        findings.push({ rule: 'compass', detail: `never says ${expected}` });
      }
      const wrong = [...new Set(mentions.filter((m) => m !== expected))];
      if (wrong.length) {
        findings.push({ rule: 'compass', detail: `points ${wrong.join(', ')} as well as ${expected}` });
      }
    }

    // The band is as much of the claim as the bearing is, and it is the half that drifts:
    // a model writing about a high patch of sky reaches for "overhead" because it is the
    // better word, and it is wrong by up to twenty-five degrees.
    const band = slotBand(fixture.id);
    const claimed = withoutNegations(bare);
    const zenith = mentionsAny(claimed, ZENITH_WORDS);
    const horizon = mentionsAny(claimed, HORIZON_WORDS);
    if (band === 'overhead') {
      if (horizon) findings.push({ rule: 'band', detail: `"${horizon}" is not overhead` });
      if (/\blow\b/i.test(claimed)) findings.push({ rule: 'band', detail: '"low" is not overhead' });
    } else {
      if (zenith) {
        findings.push({ rule: 'band', detail: `"${zenith}" belongs to fx-dir-overhead, not the ${band} band` });
      }
      if (band === 'high' && /\blow\b/i.test(claimed)) {
        findings.push({ rule: 'band', detail: '"low" in a high cue' });
      }
      if (band === 'low' && /\bhigh\b/i.test(claimed)) {
        findings.push({ rule: 'band', detail: '"high" in a low cue' });
      }
      if (band === 'mid' && /\b(high|low)\b/i.test(claimed)) {
        findings.push({ rule: 'band', detail: 'the middle band is claimed as high or low' });
      }
    }
  } else {
    // Only a direction cue may *place* something. The distinction is between locating and
    // merely mentioning: "in the west" is a claim about a night this clip cannot see, while
    // "the earth turns eastward" is true from everywhere and every night, and a rule that
    // cannot tell them apart throws away good writing to catch nothing.
    const located = bare.match(
      new RegExp(`\\b(?:in|to|toward|towards|over|under|on|across|from|out) the (?:${COMPASS.join('|')})\\b`, 'i'),
    );
    if (located) {
      findings.push({
        rule: 'compass',
        detail: `"${located[0]}" — ${fixture.family} clips are played under any sky`,
      });
    }
  }

  if (fixture.family === 'opening') {
    const calendar = CALENDAR.filter((word) => new RegExp(`\\b${word}\\b`, 'i').test(bare));
    if (calendar.length) {
      findings.push({
        rule: 'calendar',
        detail: `${calendar.join(', ')} — an opening is played on any night, anywhere`,
      });
    }
  }

  return findings;
}
