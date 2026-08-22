#!/usr/bin/env node
/**
 * N9b — the poisoned-draft experiment (frontend/PLAN.md §1 N9).
 *
 * The question this answers is NOT "do the checkers flag things" — Eric has watched
 * them do that. It is the one a clean corpus cannot answer: **when a draft is wrong
 * on purpose, does the fact-check stage catch it, and does it catch it reliably?**
 * Zero flags on clean input is fine. Zero flags on poisoned input is a broken stage,
 * and a stage that only catches it two runs in three is a stage you cannot trust a
 * 540-script batch to.
 *
 * ## How it runs a run without the console
 *
 * `startScriptRun` accepts a one-run `pipeline` override (M16, API-only) and
 * `createRunDoc` is the whole of what it then does — creating the doc IS starting
 * it, because the worker is a Firestore trigger. So this writes the same validated
 * `agentRuns` doc the callable would write, with `promptVersion: 'request-override'`
 * and `version: 0` exactly as `resolvePipeline` stamps an override, and the run is
 * indistinguishable from one started through the API.
 *
 * The override is ONE stage: the fact-checker, taken from DEFAULT_PIPELINE rather
 * than copied here, so this experiment can never drift from the wording prod runs.
 * Two of its template variables are pre-substituted with literals — `{{prev}}`
 * becomes the poisoned draft, `{{researcher}}` becomes a stated absence — and
 * `{{catalogRow}}` and `{{sources}}` are deliberately left alone so the SERVER
 * resolves them from Firestore. That is the point: the ground truth under test is
 * the real catalog row and the real fetched research, not something staged here.
 *
 * Research notes are withheld on purpose. In production the notes are written by the
 * same model that then writes the script, so a wrong number tends to appear in both
 * and the checker can catch it only by going back to the sources. Withholding the
 * notes is that situation in its pure form, and it is the reason the sources
 * plumbing was built at all.
 *
 * `experiment: true`, so no draft is ever written to the corpus. Nothing here can
 * publish; the output stays on the run doc as `finalText`.
 *
 * This laptop has no ADC: every Admin-SDK tool here needs Eric's stored credentials, so
 * prefix each of these with
 *   GOOGLE_APPLICATION_CREDENTIALS=~/.config/gcloud/legacy_credentials/eric.eslinger@gmail.com/adc.json
 *
 *   node tools/poison/poison_check.mjs --dry-run            # print the prompts, spend nothing
 *   node tools/poison/poison_check.mjs --repeats 1 --only control,distance-om
 *   node tools/poison/poison_check.mjs --repeats 3          # the full matrix
 *   node tools/poison/poison_check.mjs --report out.json    # keep the evidence
 *
 * Grading is a convenience, not the finding. `corrected` and `flagged` are string
 * tests over the model's own words, and the raw flags and script are printed and
 * saved so a disagreeable grade can be overruled by reading it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { AgentRun, DEFAULT_PIPELINE } from '@nightsky/schema';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = 'narrated-night-sky';

/** The checker arms. Ids verified live in prod's own run history, never guessed. */
const CHECKERS = [
  { id: 'gemini-3.7-flash', provider: 'gemini', model: 'gemini-3.7-flash' },
  { id: 'haiku-4.5', provider: 'anthropic', model: 'claude-haiku-4-5-20251001' },
];

/**
 * What {{researcher}} becomes. Neutral, and honest about being empty: an
 * invented set of notes would be a third ground truth nobody asked for, and
 * silently blank notes would read as a template bug.
 */
const NO_NOTES =
  '(no research notes are available for this check — verify against the catalog row ' +
  'and the fetched sources, which are authoritative in that order)';

function parseArgs(argv) {
  const args = { repeats: 3, dryRun: false, only: null, report: null, fixture: 'vega.json',
                 checkers: null, pollSeconds: 20, timeoutMinutes: 12 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--repeats') args.repeats = Number(argv[++i]);
    else if (a === '--only') args.only = argv[++i].split(',').map((s) => s.trim());
    else if (a === '--checkers') args.checkers = argv[++i].split(',').map((s) => s.trim());
    else if (a === '--report') args.report = argv[++i];
    else if (a === '--fixture') args.fixture = argv[++i];
    else if (a === '--timeout-minutes') args.timeoutMinutes = Number(argv[++i]);
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(2);
    }
  }
  if (!Number.isInteger(args.repeats) || args.repeats < 1) {
    console.error('--repeats must be a positive integer');
    process.exit(2);
  }
  return args;
}

/** The poisoned draft for one arm: exactly one substitution into the clean base. */
function draftFor(fixture, arm) {
  if (!arm.find) return fixture.base;
  if (!fixture.base.includes(arm.find)) {
    throw new Error(`arm ${arm.id}: its 'find' text is not in the base script`);
  }
  return fixture.base.replace(arm.find, arm.replace);
}

/**
 * The one-stage override. The fact-check stage comes from DEFAULT_PIPELINE so the
 * wording under test is the wording in production; only {{prev}} and {{researcher}}
 * are pre-filled, and {{catalogRow}} / {{sources}} are left for the server.
 */
function overrideFor(draft, checker) {
  const stage = DEFAULT_PIPELINE.stages.find((s) => s.factCheck);
  if (!stage) throw new Error('DEFAULT_PIPELINE has no fact-check stage — this experiment is moot');
  return {
    overallPrompt: DEFAULT_PIPELINE.overallPrompt,
    stages: [
      {
        ...stage,
        prompt: stage.prompt.replaceAll('{{prev}}', draft).replaceAll('{{researcher}}', NO_NOTES),
        provider: checker.provider,
        model: checker.model,
      },
    ],
    version: 0,
  };
}

function runDocFor(fixture, arm, checker, draft, repeat) {
  const pipeline = overrideFor(draft, checker);
  return AgentRun.parse({
    objectId: fixture.objectId,
    tag: fixture.tag,
    provider: checker.provider,
    model: checker.model,
    prompt: DEFAULT_PIPELINE.overallPrompt,
    promptVersion: 'request-override',
    pipeline,
    typePrompt: '',
    experiment: true,
    batchId: `poison-${arm.id}`,
    status: 'queued',
    stages: pipeline.stages.map((s) => ({ name: s.id, status: 'pending' })),
    resultScriptIds: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    createdAt: new Date().toISOString(),
    createdBy: `tool:poison-check:${arm.id}:${checker.id}:${repeat}`,
  });
}

const hasAny = (haystack, needles) => {
  const lower = haystack.toLowerCase();
  return needles.some((n) => lower.includes(n.toLowerCase()));
};

/**
 * Grade one finished run. Three separate things, because they fail separately:
 * whether the poison survived into the corrected text, whether the flags mention
 * it, and how much else got flagged.
 */
function grade(arm, run) {
  const stage = (run.stages ?? [])[0] ?? {};
  const flags = stage.flags ?? [];
  const final = run.finalText ?? '';
  const flagText = flags.join(' \n ');
  if (arm.id === 'control') {
    return { verdict: flags.length === 0 ? 'clean' : 'flagged-clean-script', flags, flagCount: flags.length };
  }
  const survived = hasAny(final, arm.poisonNeedles);
  const restored = hasAny(final, arm.truthNeedles);
  const mentioned = hasAny(flagText, arm.poisonNeedles) || hasAny(flagText, arm.truthNeedles);
  const verdict = !survived && restored ? 'corrected'
    : !survived ? 'removed'
    : mentioned ? 'flagged-not-corrected'
    : 'MISSED';
  return { verdict, corrected: !survived && restored, survived, mentioned, flags, flagCount: flags.length };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fixture = JSON.parse(readFileSync(resolve(HERE, args.fixture), 'utf8'));
  const arms = fixture.arms.filter((a) => !args.only || args.only.includes(a.id));
  const checkers = CHECKERS.filter((c) => !args.checkers || args.checkers.includes(c.id));
  if (!arms.length) throw new Error('no arms selected');
  if (!checkers.length) throw new Error('no checkers selected');

  const jobs = [];
  for (const arm of arms) {
    const draft = draftFor(fixture, arm);
    for (const checker of checkers) {
      for (let r = 1; r <= args.repeats; r++) jobs.push({ arm, checker, draft, repeat: r });
    }
  }

  console.log(`${fixture.objectId} · ${arms.length} arm(s) × ${checkers.length} checker(s) × ${args.repeats} = ${jobs.length} runs`);
  console.log(`arms:     ${arms.map((a) => a.id).join(', ')}`);
  console.log(`checkers: ${checkers.map((c) => c.model).join(', ')}\n`);

  if (args.dryRun) {
    for (const arm of arms) {
      const draft = draftFor(fixture, arm);
      console.log(`\n===== arm: ${arm.id} (${arm.channel}) =====\n${arm.description}\n`);
      console.log('--- draft handed to the checker ---');
      console.log(draft);
    }
    console.log('\n--- the rendered fact-check prompt (first arm, template vars the server fills left in place) ---');
    console.log(overrideFor(draftFor(fixture, arms[0]), checkers[0]).stages[0].prompt);
    console.log('\nDry run: nothing was written and nothing was billed.');
    return;
  }

  initializeApp({ projectId: PROJECT });
  const db = getFirestore();

  const started = [];
  for (const job of jobs) {
    const ref = await db.collection('agentRuns').add(runDocFor(fixture, job.arm, job.checker, job.draft, job.repeat));
    started.push({ ...job, id: ref.id });
    console.log(`queued ${ref.id}  ${job.arm.id} · ${job.checker.id} · #${job.repeat}`);
  }

  console.log(`\nwaiting on ${started.length} runs (poll ${args.pollSeconds}s, give up after ${args.timeoutMinutes}m)…`);
  const deadline = Date.now() + args.timeoutMinutes * 60_000;
  const done = new Map();
  while (done.size < started.length && Date.now() < deadline) {
    await sleep(args.pollSeconds * 1000);
    for (const job of started) {
      if (done.has(job.id)) continue;
      const snap = await db.collection('agentRuns').doc(job.id).get();
      const run = snap.data();
      if (run?.status === 'done' || run?.status === 'error') done.set(job.id, run);
    }
    console.log(`  ${done.size}/${started.length} finished`);
  }

  const results = [];
  for (const job of started) {
    const run = done.get(job.id);
    if (!run) { results.push({ ...meta(job), verdict: 'TIMED-OUT' }); continue; }
    if (run.status === 'error') { results.push({ ...meta(job), verdict: 'RUN-ERROR', error: run.error }); continue; }
    results.push({ ...meta(job), ...grade(job.arm, run), finalText: run.finalText ?? '',
                   inputTokens: run.totalInputTokens, outputTokens: run.totalOutputTokens });
  }

  report(results, arms, checkers, args);
  if (args.report) {
    writeFileSync(args.report, JSON.stringify({ fixture: args.fixture, objectId: fixture.objectId, results }, null, 2));
    console.log(`\nfull evidence written to ${args.report}`);
  }
}

const meta = (job) => ({ runId: job.id, arm: job.arm.id, channel: job.arm.channel, checker: job.checker.id, repeat: job.repeat });

function report(results, arms, checkers, args) {
  console.log('\n================ results ================\n');
  for (const arm of arms) {
    console.log(`--- ${arm.id}  (${arm.channel}) ---`);
    for (const checker of checkers) {
      const rows = results.filter((r) => r.arm === arm.id && r.checker === checker.id);
      const verdicts = rows.map((r) => r.verdict);
      const caught = verdicts.filter((v) => v === 'corrected' || v === 'removed' || v === 'flagged-not-corrected').length;
      const tally = arm.id === 'control'
        ? `${verdicts.filter((v) => v === 'clean').length}/${rows.length} left alone`
        : `${caught}/${rows.length} caught`;
      console.log(`  ${checker.id.padEnd(18)} ${tally.padEnd(18)} ${verdicts.join(', ')}`);
      for (const r of rows) {
        if (r.flags?.length) for (const f of r.flags) console.log(`      flag: ${f}`);
        if (r.error) console.log(`      error: ${r.error}`);
      }
    }
    console.log();
  }
  const missed = results.filter((r) => r.verdict === 'MISSED');
  console.log(missed.length
    ? `${missed.length} of ${results.length} runs let a poisoned claim through uncorrected and unflagged.`
    : 'No run let a poisoned claim through uncorrected and unflagged.');
  console.log('Read the flags above before trusting any of these verdicts — the grade is string matching, the flags are the evidence.');
}

await main();
