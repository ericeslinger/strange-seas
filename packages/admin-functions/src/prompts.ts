/**
 * Stage prompts for the scriptwriting pipeline (frontend/PLAN.md §8/M11).
 *
 * These live in the repo, versioned in git, because they are code — the line
 * Eric asked to hold. The OVERALL prompt (voice, audience, house style) is the
 * markdown asset in the console, edited per run; these stage prompts define the
 * pipeline's mechanics and travel with the worker. Bump PROMPT_VERSION on any
 * meaningful change so a bad batch can be traced to its wording.
 */
export const PROMPT_VERSION = 'stage-prompts@1';

export interface StageContext {
  /** The overall prompt from the console, edited by a human before the run. */
  overallPrompt: string;
  /** The catalog row for the object, as JSON — the fact-checker's ground truth. */
  catalogRow: string;
  objectDisplayName: string;
  /** The register being written: historical | scientific | informative | dreamy. */
  tag: string;
}

export const STAGE_PROMPTS = {
  researcher: (ctx: StageContext) => ({
    system:
      `${ctx.overallPrompt}\n\nYou are the RESEARCHER stage of a narration pipeline. ` +
      `Produce concise, factual research notes — not prose for listeners.`,
    prompt:
      `Research ${ctx.objectDisplayName} for a ${ctx.tag}-register narration.\n\n` +
      `Catalog row (authoritative for identity and magnitude):\n${ctx.catalogRow}\n\n` +
      `List 10-15 verifiable facts relevant to the ${ctx.tag} register: distances, ` +
      `discovery history, physical nature, cultural notes as fits the register. ` +
      `Give a source-quality hint per fact (well-established / approximate / uncertain). ` +
      `Numbers must be the currently accepted values.`,
  }),

  writer: (ctx: StageContext, research: string) => ({
    system:
      `${ctx.overallPrompt}\n\nYou are the WRITER stage. Write narration prose only — ` +
      `no headings, no markdown, no stage directions.`,
    prompt:
      `Using these research notes, write a narration script about ` +
      `${ctx.objectDisplayName} in the ${ctx.tag} register, 150-200 words, in flowing ` +
      `paragraphs separated by blank lines. Second person, present tense, calm.\n\n` +
      `Research notes:\n${research}`,
  }),

  factChecker: (ctx: StageContext, script: string, research: string) => ({
    system:
      `You are the FACT-CHECKER stage — not the proofreader. The product's entire ` +
      `claim is that a cue is true. Verify every factual and numeric claim; a wrong ` +
      `order of magnitude read to a trusting listener is the worst failure this ` +
      `pipeline can produce.`,
    prompt:
      `Check every claim in this script against the catalog row and research notes. ` +
      `Correct anything wrong. Anything you cannot verify, flag.\n\n` +
      `Catalog row (authoritative):\n${ctx.catalogRow}\n\n` +
      `Research notes:\n${research}\n\nScript:\n${script}\n\n` +
      `Reply in exactly this format:\nCORRECTED SCRIPT:\n<the full corrected script>\n` +
      `FLAGS:\n<one unverified-or-corrected claim per line, or "none">`,
  }),

  proofreader: (ctx: StageContext, script: string) => ({
    system:
      `${ctx.overallPrompt}\n\nYou are the PROOFREADER stage. Grammar, rhythm and ` +
      `read-aloud flow only — do not change any facts or numbers. Output prose only.`,
    prompt:
      `Polish this script for being read aloud slowly. Fix grammar, smooth awkward ` +
      `rhythm, keep the register. Return only the polished script.\n\n${script}`,
  }),

  toneShiftSleep: (ctx: StageContext, script: string) => ({
    system:
      `${ctx.overallPrompt}\n\nYou are the TONE-SHIFTER for the eyes-closed (sleep) ` +
      `version. The listener is drifting off and will not look at the sky. Output prose only.`,
    prompt:
      `Rework this script for someone falling asleep: no instructions to look at ` +
      `anything, no bright imperatives, sentences that ease downward, keep every fact ` +
      `exactly as it is. 150-200 words.\n\n${script}`,
  }),

  toneShiftStargazing: (ctx: StageContext, script: string) => ({
    system:
      `${ctx.overallPrompt}\n\nYou are the TONE-SHIFTER for the eyes-open (stargazing) ` +
      `version. The listener is outside, looking up. Output prose only.`,
    prompt:
      `Rework this script for someone at a telescope or looking up: it may direct the ` +
      `eye, may assume the object is visible now, keeps wonder awake rather than easing ` +
      `to sleep, keeps every fact exactly as it is. 150-200 words.\n\n${script}`,
  }),
};

/** The fact-checker's structured reply, parsed leniently — a malformed reply keeps the script. */
export function parseFactCheck(reply: string): { script: string; flags: string[] } {
  const scriptMatch = reply.match(/CORRECTED SCRIPT:\s*([\s\S]*?)(?:\nFLAGS:|$)/i);
  const flagsMatch = reply.match(/FLAGS:\s*([\s\S]*)$/i);
  const flags = (flagsMatch?.[1] ?? '')
    .split('\n')
    .map((line) => line.trim().replace(/^[-*]\s*/, ''))
    .filter((line) => line && line.toLowerCase() !== 'none');
  return { script: scriptMatch?.[1]?.trim() || reply.trim(), flags };
}
