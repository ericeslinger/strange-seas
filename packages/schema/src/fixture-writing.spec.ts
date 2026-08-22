import { describe, expect, it } from 'vitest';

import {
  FIXTURE_SEPARATOR,
  OPENING_SHAPES,
  repeatedOpeners,
  fixturePrompt,
  lintFixture,
  slotBand,
  slotCompassPoint,
  splitFixtureDraft,
} from './fixture-writing.js';
import { FIXTURES_BY_ID } from './fixtures.js';

describe('splitFixtureDraft', () => {
  it('can only cut, never write', () => {
    // The same invariant splitPanes has, and the reason to state it as an inverse rather
    // than as examples: a splitter that could alter text would let a phrasing be quietly
    // improved on its way into a corpus nobody reads again.
    const reply = [
      `${FIXTURE_SEPARATOR} Turn your mind's eye high into the west.`,
      `${FIXTURE_SEPARATOR} Look, without looking, well up in the west.`,
      `${FIXTURE_SEPARATOR} There is a place high in the west; go there.`,
    ].join('\n');
    const pieces = splitFixtureDraft(reply);
    expect(pieces).toHaveLength(3);
    for (const piece of pieces) expect(reply).toContain(piece);
  });

  it('drops the preamble a model actually emits, rather than shipping it as a clip', () => {
    const reply = `Here you go!\n\n${FIXTURE_SEPARATOR} One.\n\n${FIXTURE_SEPARATOR}  Two.\n`;
    expect(splitFixtureDraft(reply)).toEqual(['One.', 'Two.']);
  });
});

describe('fixturePrompt', () => {
  it('carries the slot brief, the family job and the format', () => {
    const prompt = fixturePrompt(FIXTURES_BY_ID.get('fx-dir-low-northeast')!, 4);
    expect(prompt).toContain('low in the northeast');
    expect(prompt).toContain('Write 4 different versions');
    expect(prompt).toContain(FIXTURE_SEPARATOR);
  });
});

describe('opening shapes', () => {
  it('hands every version a different place to start', () => {
    // The first real batch came back as fifteen takes on one arc, because the family
    // prompt described that arc in order. Variety is constructed here rather than asked
    // for: two versions cannot converge without disobeying their own instruction.
    const prompt = fixturePrompt(FIXTURES_BY_ID.get('fx-open')!, 15);
    for (const shape of OPENING_SHAPES) expect(prompt).toContain(shape);
    expect(new Set(OPENING_SHAPES).size).toBe(OPENING_SHAPES.length);
  });

  it('cycles the shapes rather than running out', () => {
    const prompt = fixturePrompt(FIXTURES_BY_ID.get('fx-open')!, OPENING_SHAPES.length + 2);
    expect(prompt).toContain(`${OPENING_SHAPES.length + 2}. ${OPENING_SHAPES[1]}`);
  });

  it('gives the other families the generic variety clause instead', () => {
    const prompt = fixturePrompt(FIXTURES_BY_ID.get('fx-release')!, 6);
    expect(prompt).toContain('No two may begin with the same word');
    expect(prompt).not.toContain(OPENING_SHAPES[0]);
  });
});

describe('repeatedOpeners', () => {
  it('names the batch-level sameness the lint deliberately does not', () => {
    const found = repeatedOpeners(
      ['You can close your eyes now.', 'You can stop looking now.', 'Let the dark be complete.'],
      2,
    );
    expect(found).toEqual([['you can', 2]]);
  });

  it('is empty when every version starts differently', () => {
    expect(repeatedOpeners(['Close your eyes.', 'The music is here.', 'Below you, a turning.'])).toEqual([]);
  });
});

describe('slotCompassPoint', () => {
  it('strips the band and keeps the bearing', () => {
    expect(slotCompassPoint('fx-dir-high-west')).toBe('west');
    expect(slotCompassPoint('fx-dir-low-south-southeast')).toBe('south-southeast');
    expect(slotCompassPoint('fx-dir-overhead')).toBeNull();
  });
});

describe('lintFixture', () => {
  const clean = (id: string, text: string) => expect(lintFixture(id, text)).toEqual([]);
  const rules = (id: string, text: string) => lintFixture(id, text).map((f) => f.rule);

  it('passes a direction cue that names its own band and nothing finer', () => {
    clean('fx-dir-high-west', "Turn your mind's eye to a place high in the west, and rest there.");
  });

  it('refuses precision the band cannot support', () => {
    expect(rules('fx-dir-high-west', 'Look 40 degrees up in the west.')).toContain('digits');
    expect(rules('fx-dir-high-west', 'Look 40° up in the west.')).toContain('degrees');
  });

  it('refuses a cue that points somewhere else, or nowhere', () => {
    // The failure that matters: a clip filed under one slot describing another is wrong
    // on every night it is ever played, and nothing downstream would ever notice.
    expect(rules('fx-dir-high-west', 'Turn to a place high in the east.')).toContain('compass');
    expect(rules('fx-dir-high-west', 'Turn your mind somewhere well above you.')).toContain('compass');
    expect(rules('fx-dir-overhead', 'Straight up, in the north.')).toContain('compass');
  });

  it('holds a cue to its altitude band as well as its bearing', () => {
    // The half that drifts. The first real batch of 196 direction cues passed every other
    // rule and got the height wrong 34 times — "overhead" for a band that stops at eighty
    // degrees, and "low" twenty-eight times for one that starts a third of the way up.
    expect(rules('fx-dir-high-west', 'Overhead and leaning west, a long stretch of night.')).toContain('band');
    expect(rules('fx-dir-mid-west', 'Low in the west, a broad and quiet stretch of sky.')).toContain('band');
    expect(rules('fx-dir-mid-west', 'High in the west, a broad and quiet stretch of sky.')).toContain('band');
    expect(rules('fx-dir-low-west', 'Straight up and to the west, the dark is open.')).toContain('band');
    expect(rules('fx-dir-overhead', 'Just above the horizon, the dark is open and still.')).toContain('band');
    clean('fx-dir-mid-west', 'Out toward the west, halfway up, a broad and quiet stretch of sky.');
    // Negations are how the good writing says it, and the rule is about what a clip
    // *claims*. Reading "neither high nor low" as a claim would reject the best line in
    // the batch — which is the way a lint stops being run.
    clean('fx-dir-mid-west', 'Out in the west, in the middle band of sky, neither high nor low.');
    clean('fx-dir-high-west', 'Across the west and far up, though short of the highest point.');
    clean('fx-dir-overhead', 'Directly above you, the dark is open and entirely still.');
  });

  it('knows which band a slot is filed under', () => {
    expect(slotBand('fx-dir-high-west')).toBe('high');
    expect(slotBand('fx-dir-mid-south-southeast')).toBe('mid');
    expect(slotBand('fx-dir-overhead')).toBe('overhead');
  });

  it('reads a compound bearing as one bearing', () => {
    // "north-northeast" contains "north" and "northeast"; counting those as extra
    // mentions would fail every compound slot there is.
    clean('fx-dir-mid-north-northeast', 'Somewhere out toward the north-northeast, halfway up.');
  });

  it('lets no other family place something in the sky', () => {
    expect(rules('fx-settle', 'There, in the west.')).toContain('compass');
  });

  it('tells locating a thing apart from merely mentioning a direction', () => {
    // Both of these came out of the first real run of the openings. "turning eastward" is
    // true from everywhere on every night; "in the west" is a claim about a sky this clip
    // will never see. A rule that cannot separate them rejects the good line, and a rule
    // that gets switched off protects nothing.
    const eastward =
      'You can close your eyes now and let the looking stop. Let the sound take the ' +
      'weight of the room. Beneath your back the ground is turning eastward at its own ' +
      'steady pace, carrying you through the dark under an open sky that goes on without ' +
      'an edge, out into cold and quiet depth.';
    expect(rules('fx-open', eastward)).toEqual([]);
    expect(rules('fx-open', eastward.replace('turning eastward', 'turning in the east'))).toContain(
      'compass',
    );
  });

  it('does not read the modal "may" as the month', () => {
    const mayOpen =
      'You may close your eyes and let all the looking end. The sound will keep you ' +
      'company in the dark while the rest falls away. Beneath you, the earth turns ' +
      'silently in place, sweeping you along through the night, beneath an open reach of ' +
      'sky that widens into the cold, endless drift of space.';
    expect(rules('fx-open', mayOpen)).toEqual([]);
    expect(rules('fx-open', mayOpen.replace('the night', 'a night in August'))).toContain('calendar');
  });

  it('keeps an opening free of any particular night', () => {
    const withSeason =
      'Close your eyes. It is a summer night, and the planet is turning beneath you, ' +
      'carrying you slowly under stars you do not have to see. Let your mind go out past ' +
      'the room, past the roof, past the air, and keep going for as long as it likes.';
    expect(rules('fx-open', withSeason)).toContain('calendar');
  });

  it('holds each family to its own length', () => {
    expect(rules('fx-settle', 'There.')).toEqual([]);
    expect(rules('fx-settle', 'There it is, just there, exactly where you were told.')).toContain(
      'length',
    );
  });

  it('never asks anything, and allows only the two audio tags', () => {
    expect(rules('fx-settle', 'Ready?')).toContain('question');
    expect(rules('fx-settle', '[whisper] There.')).toEqual([]);
    expect(rules('fx-settle', '[excited] There.')).toContain('markup');
  });

  it('says so rather than throwing when the id is not a fixture', () => {
    expect(rules('vega', 'anything')).toEqual(['unknown-fixture']);
  });
});
