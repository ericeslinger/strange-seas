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
    'Each opening is the first thing anyone hears in a session. Speak to one person, in ' +
    'the present tense and the second person. Invite them to close their eyes and stop ' +
    'looking. Hand them to the music first and to the sky second. Place them somewhere ' +
    'real and moving — the planet turning, carrying them under stars they are under ' +
    'whether or not they can see them. End outward, on distance or drift or scale, and ' +
    'never on an instruction. Do not promise anything specific about what comes next, and ' +
    'do not say "welcome back" or "tonight we will" or anything else that implies a lesson.',
  direction:
    'Each line turns the mind\'s eye to one region of sky and then stops. It is followed ' +
    'by music, so it needs no hand-off and no closing thought. The region is a band, not a ' +
    'point: never a number, never a degree, never a rooftop or a treeline, never a named ' +
    'object. Do not mention any compass direction other than the one given.',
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
  return [
    `Write ${count} different versions of one short piece of narration.`,
    '',
    `WHAT THIS ONE IS: ${fixture.brief}`,
    '',
    `THE FAMILY IT BELONGS TO: ${FAMILY_PROMPTS[fixture.family]}`,
    '',
    `LENGTH: ${min} to ${max} words each.`,
    '',
    'They will be chosen between at random on different nights, so they must differ in ' +
      'wording and in image, not merely in word order. No digits and no degree signs — ' +
      'write any number as a word, or better, not at all.',
    '',
    `FORMAT: exactly ${count} versions, each on its own line, each line beginning with ` +
      `"${FIXTURE_SEPARATOR} " and nothing else. No numbering, no commentary, no preamble.`,
  ].join('\n');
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
