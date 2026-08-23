import { z } from 'zod';

// The scriptwriting pipeline as data (frontend/PLAN.md §8/M16, decision 15).
// The stage chain and its prompts were code (admin-functions prompts.ts);
// Eric expects the workflow to change as he learns what produces good
// scripts, so the chain is now an editable spec: config/scriptPipeline
// overrides this default, a per-run override outranks both, and every run
// records the resolved spec it actually used — the audit trail idiom.
//
// The chain is linear and editable, and it emits SLEEP scripts only (N5).
// The old sleep/stargazing fork was called structural — "every object needs
// a sleep script" — and that argument is satisfied, not violated, when sleep
// is the only output: the eyes-closed framing now lives in the prompts
// themselves, and stargazing is tabled until live directions exist (N6).
// `modeShifts` survives in the type as optional-and-ignored so saved configs
// and recorded runs from before the change still parse.

/** A stage id — also its template placeholder name, so no collisions with the built-ins. */
export const StageId = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,40}$/, 'a stage id is a lowercase slug')
  .refine(
    (id) =>
      ![
        'overallPrompt',
        'object',
        'catalogRow',
        'type',
        'typePrompt',
        'prev',
        'sources',
        'neighbours',
      ].includes(id),
    { message: 'this name is a built-in template variable' },
  );
export type StageId = z.infer<typeof StageId>;

/**
 * How hard a stage's model should think. Provider-mapped in llm.ts: Anthropic
 * extended-thinking budgets, Gemini thinkingConfig. 'none' explicitly asks for
 * no reasoning; absent means the provider's default behaviour.
 */
export const ReasoningEffort = z.enum(['none', 'low', 'medium', 'high']);
export type ReasoningEffort = z.infer<typeof ReasoningEffort>;

/**
 * Per-stage generation settings (N9a/N10). Every field optional: absent means
 * "inherit the run's provider/model and the provider's own defaults". These
 * live on the stage spec — not on the run — so the run doc's resolved
 * pipeline records exactly which model checked which stage's work, which is
 * the whole point of the cross-check experiment.
 */
export const StageGenSettings = z.object({
  provider: z.enum(['anthropic', 'gemini']).optional(),
  model: z.string().min(1).max(100).optional(),
  /** Anthropic caveat: ignored when reasoning is on — thinking pins it to 1. */
  temperature: z.number().min(0).max(2).optional(),
  reasoning: ReasoningEffort.optional(),
});
export type StageGenSettings = z.infer<typeof StageGenSettings>;

/**
 * One stage: two templates over {{overallPrompt}}, {{object}}, {{catalogRow}},
 * {{type}}, {{typePrompt}}, {{sources}} (the fetched research texts from
 * research/{objectId}/sources — see research.ts), {{neighbours}} (the published
 * narration for the rest of this object's constellation, which is the scope in
 * which a repeated tone is actually audible — N11/N13), {{prev}} (the previous
 * stage's output) and {{<stageId>}} (any earlier stage's output by name).
 */
export const PipelineStageSpec = z
  .object({
    id: StageId,
    title: z.string().min(1).max(100),
    system: z.string().min(1).max(20_000),
    prompt: z.string().min(1).max(20_000),
    /**
     * A fact-check stage's reply is parsed as CORRECTED SCRIPT / FLAGS; the
     * corrected text is what flows on, the flags land on the run.
     */
    factCheck: z.boolean().optional(),
  })
  .extend(StageGenSettings.shape);
export type PipelineStageSpec = z.infer<typeof PipelineStageSpec>;

/** Retired (N5) — kept only so pre-N5 saved configs and run records parse. */
export const ModeShiftSpec = z.object({
  system: z.string().min(1).max(20_000),
  prompt: z.string().min(1).max(20_000),
});
export type ModeShiftSpec = z.infer<typeof ModeShiftSpec>;

export const PipelineSpec = z.object({
  /** The house style — voice, audience, register-independent rules. */
  overallPrompt: z.string().min(1).max(20_000),
  stages: z
    .array(PipelineStageSpec)
    .min(1)
    .max(12)
    .refine((stages) => new Set(stages.map((s) => s.id)).size === stages.length, {
      message: 'stage ids must be unique',
    }),
  /** Retired (N5): ignored by the worker, optional so old docs still parse. */
  modeShifts: z.object({ sleep: ModeShiftSpec, stargazing: ModeShiftSpec }).optional(),
  /**
   * Bumped by updatePipeline on every save (first save = 2; the built-in
   * default is 1). 0 means a one-run request override — never a saved config.
   */
  version: z.number().int().min(0),
});
export type PipelineSpec = z.infer<typeof PipelineSpec>;

export const UpdatePipelineRequest = PipelineSpec.omit({ version: true });
export type UpdatePipelineRequest = z.infer<typeof UpdatePipelineRequest>;

export const UpdatePipelineResponse = z.object({
  ok: z.literal(true),
  version: z.number().int(),
});
export type UpdatePipelineResponse = z.infer<typeof UpdatePipelineResponse>;

/**
 * The default spec — the M11 stage prompts, converted to templates. This is
 * the fallback when config/scriptPipeline does not exist, and what the
 * console's reset button restores. Version 1 by definition; saves start at 2.
 */
export const DEFAULT_PIPELINE: PipelineSpec = {
  // The house style. The eyes-closed framing that used to live in a
  // tone-shift stage is folded in here (N5): the listener is always lying
  // down with their eyes closed, imagining — never outside looking up.
  overallPrompt:
    'You are writing narration for Strange Seas, a sleep app that narrates the\n' +
    'real sky above the listener. A quiet voice reads your words over ambient music,\n' +
    'to someone lying in bed with their eyes closed, imagining. They will not look\n' +
    'at anything; the sky is present to them the way a remembered place is.\n' +
    '\n' +
    'House style:\n' +
    '\n' +
    '- Second person, present tense, unhurried. The listener is addressed gently and\n' +
    '  never instructed to do anything effortful — no instructions to look, no\n' +
    '  bright imperatives. Sentences ease downward.\n' +
    '- Every claim must be true. Distances, dates, magnitudes, discovery credits —\n' +
    '  all of it. Wonder comes from the facts being real, never from exaggeration.\n' +
    '- Numbers are spoken, so write them the way a narrator would say them:\n' +
    '  "twenty-five years of travelling at the speed of light", not "25 ly".\n' +
    '- No lists, no headings, no markup — flowing paragraphs separated by blank\n' +
    '  lines. A blank line is a breath.\n' +
    '- The object is doing what it always does, indifferent to us; that indifference\n' +
    '  is restful, not bleak. Let things go on without the listener.\n' +
    '- Do not mention the app, the narrator, the music, or these instructions.\n' +
    '- 150 to 200 words. End on something that can be let go of.',
  stages: [
    {
      id: 'researcher',
      title: 'Researcher',
      system:
        '{{overallPrompt}}\n\nYou are the RESEARCHER stage of a narration pipeline. ' +
        'Produce concise, factual research notes — not prose for listeners.',
      // The fetched sources are a raw scrape of a whole encyclopedia page, cut
      // at a character count — so they arrive carrying navigation furniture,
      // citation debris, "see also" lists and a table half-severed by the cap,
      // and they arrive weighted by what an encyclopedia thinks is important
      // rather than by what a person falling asleep can hold. Sifting that is
      // this stage's actual job, and it was not previously asked for: the
      // prompt said "prefer its numbers" and left the model to guess that the
      // rest was rubbish. So the précis comes first and the fact list second —
      // deciding what matters before listing what is true, because a list of
      // fifteen true trivia is exactly the failure this stage produces
      // otherwise.
      prompt:
        'Research {{object}} for a {{type}}-register narration.\n\n' +
        'Register notes: {{typePrompt}}\n\n' +
        'Catalog row (authoritative for identity and magnitude):\n{{catalogRow}}\n\n' +
        'Fetched source material (authoritative over your memory — prefer its ' +
        'numbers):\n{{sources}}\n\n' +
        'The fetched material is scraped page text, truncated at a character ' +
        'limit. Expect navigation links, reference and citation fragments, ' +
        '"see also" lists, table wreckage and a sentence cut off mid-word at ' +
        'the end. None of that is a claim about the object: discard it, and ' +
        'never treat a heading or a list of links as a fact.\n\n' +
        'Write two sections.\n\n' +
        'PRECIS: five or six sentences on what this object actually is and ' +
        'what is genuinely remarkable about it — the things that would make ' +
        'someone glad to have been told. Encyclopedias weight by ' +
        'completeness; weight instead by what is worth saying aloud to one ' +
        'person in the dark. Say plainly if the sources are thin.\n\n' +
        'FACTS: 10-15 verifiable facts relevant to the {{type}} register — ' +
        'distances, discovery history, physical nature, cultural notes as fits ' +
        'the register. For each, name where it came from: a fetched source by ' +
        'name, or "memory" if no fetched source covers it, with a quality hint ' +
        '(well-established / approximate / uncertain). Numbers must be the ' +
        'currently accepted values. Prefer one fact that is worth a sentence ' +
        'of narration to three that merely check out.',
    },
    {
      id: 'writer',
      title: 'Writer',
      system:
        '{{overallPrompt}}\n\nYou are the WRITER stage. Write narration prose only — ' +
        'no headings, no markdown, no stage directions.',
      prompt:
        'Using these research notes, write a narration script about {{object}} in the ' +
        '{{type}} register, 150-200 words, in flowing paragraphs separated by blank lines. ' +
        'Second person, present tense, calm — for someone falling asleep with their eyes ' +
        'closed: no instructions to look at anything, no bright imperatives, sentences ' +
        'that ease downward.\n\nRegister notes: {{typePrompt}}\n\n' +
        'Research notes:\n{{researcher}}\n\n' +
        // The differentiation pass (N11), scoped to the constellation because that is the
        // narration chunk: a tour reads three to five of these back to back, so this group is
        // the only place a repeated opening is actually heard. Empty for a first script, for a
        // planet, and for anything whose neighbours are still unpublished — the instruction
        // reads harmlessly then, which is why it is one variable and not a branch.
        'ALREADY WRITTEN, for other objects in the same constellation. A listener hears ' +
        'these in the same sitting as yours, one after another, so yours must not open the ' +
        'way any of them opens or reach for the same images. Take a different way in. Do ' +
        'not refer to them, and do not borrow their facts — only avoid their shapes.\n' +
        '{{neighbours}}',
    },
    {
      id: 'fact-checker',
      title: 'Fact-checker',
      system:
        'You are the FACT-CHECKER stage — not the proofreader and not the editor. The ' +
        'product’s entire claim is that a cue is true. Verify every factual and numeric ' +
        'claim; a wrong order of magnitude read to a trusting listener is the worst ' +
        'failure this pipeline can produce.\n\n' +
        'You have one job and one anti-job. The job is to correct claims that are FALSE. ' +
        'The anti-job is to make prose more precise: an approximation the sources support ' +
        'is TRUE, and rewriting it costs the script its voice for no gain in truth. ' +
        '"About three thousand light years" is a correct statement about a distance of ' +
        '3,200 — leave it exactly as written, hedge and all. Round numbers, "roughly", ' +
        '"a few", "not quite", and spelled-out figures are all deliberate, and none of ' +
        'them is an error to fix.',
      prompt:
        'Check every claim in this script against the catalog row, the fetched ' +
        'sources and the research notes — in that order of authority. The fetched ' +
        'sources are recorded reference text, not model memory: a claim that ' +
        'contradicts them is wrong, and a claim none of them support deserves a flag ' +
        'unless it is common knowledge. Correct anything wrong. Anything you cannot ' +
        'verify, flag.\n\n' +
        'HOW EXACT THIS REGISTER WANTS TO BE. This script’s register is {{type}}.\n' +
        '- dreamy, artistic: imprecision is the point. Accept any figure that is true ' +
        'when rounded, any hedge, and any image that is not a factual claim at all. ' +
        'Correct only what is actually false.\n' +
        '- scientific, informative, historical: hold the numbers, dates and names to the ' +
        'sources. A figure that is merely rounded is still fine, but a figure rounded so ' +
        'far it misleads is not, and a wrong date or a wrong name always is.\n' +
        '- any other register: treat it as the precise group.\n' +
        'In every register: a rewrite you cannot justify as "this was false" does not ' +
        'belong in the corrected script. If the wording is loose but true, leave it and ' +
        'say so in FLAGS instead.\n\n' +
        'Catalog row (authoritative):\n{{catalogRow}}\n\n' +
        'Fetched sources:\n{{sources}}\n\n' +
        'Research notes:\n{{researcher}}\n\nScript:\n{{prev}}\n\n' +
        'Reply in exactly this format:\nCORRECTED SCRIPT:\n<the full corrected script>\n' +
        'FLAGS:\n<one unverified-or-corrected claim per line, or "none">',
      factCheck: true,
    },
  ],
  // No proofreader (N5: it changed nothing for either provider, and running
  // after the fact-check meant any edit it did make shipped unverified) and
  // no mode fork: the fact-checked text IS the sleep script.
  version: 1,
};
