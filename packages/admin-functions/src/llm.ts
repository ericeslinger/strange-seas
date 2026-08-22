/**
 * The LLM providers behind one interface, mirroring the shape of
 * functions/src/providers.ts for speech (frontend/PLAN.md §8/M11): the
 * interface is the point; which model writes better scripts is a listening
 * decision that will change over time, so the console picks per run.
 *
 * Auth is deliberately asymmetric (PLAN §3, decision 13). Anthropic is a
 * function secret (ANTHROPIC_API_KEY) because there is no keyless option.
 * Gemini goes through Vertex AI with ADC — the runtime service account
 * (nightsky-admin@, set in index.ts), the same GoogleAuth shape the TTS proxy
 * uses — so there is no second key to store, rotate or leak, and Vertex
 * prompts are never training data. docs/gcp-gemini.md is the setup doc;
 * tools/check_gemini_credentials.py proves the IAM side.
 *
 * In the emulator the fixture path answers instead, so no test can spend a cent.
 */
import Anthropic from '@anthropic-ai/sdk';
import { HttpsError } from 'firebase-functions/v2/https';
import { GoogleAuth } from 'google-auth-library';

import { LlmProvider, ReasoningEffort } from '@nightsky/schema';

/** Set by the emulator itself; cannot arrive over the wire. */
export const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

export interface LlmRequest {
  system: string;
  prompt: string;
  model: string;
  maxTokens?: number;
  /** Absent = the provider's default. Anthropic ignores it when reasoning is on (pinned to 1). */
  temperature?: number;
  /** Absent = the provider's default behaviour; 'none' explicitly asks for no thinking. */
  reasoning?: ReasoningEffort;
}

/**
 * Effort → Anthropic extended-thinking budget, in tokens. The Anthropic API
 * has no named levels, only budgets; these sit inside the 4096 output cap's
 * order of magnitude so a high-effort stage thinks longer than it speaks.
 */
export const ANTHROPIC_THINKING_BUDGETS: Record<Exclude<ReasoningEffort, 'none'>, number> = {
  low: 2048,
  medium: 8192,
  high: 16384,
};

/**
 * Effort → Gemini thinkingBudget for 2.x models (0 switches thinking off).
 * Gemini 3 models take a named thinkingLevel instead and cannot go below
 * 'low' — geminiRequestBody maps by model-id prefix.
 */
export const GEMINI_THINKING_BUDGETS: Record<ReasoningEffort, number> = {
  none: 0,
  low: 1024,
  medium: 8192,
  high: 24576,
};

export interface LlmResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Vertex is called through the global endpoint, not a region. Regional
 * endpoints stopped receiving new models after the 2.5 family — every Gemini
 * 3.x id 404s in us-central1 while answering on global (probed 2026-08-21,
 * docs/gcp-gemini.md) — so a regional pin quietly re-creates the
 * missing-model bug each time Google ships a generation. The global hostname
 * carries no location prefix; the path still names `locations/global`, and
 * getting host and path out of step is a 404 that looks like a missing model.
 */
export const VERTEX_LOCATION = 'global';
export const VERTEX_HOST = 'aiplatform.googleapis.com';

/** The Vertex model-method URL — exported pure so the spec can pin it. */
function vertexModelUrl(project: string, model: string, method: string): string {
  return (
    `https://${VERTEX_HOST}/v1/projects/${project}` +
    `/locations/${VERTEX_LOCATION}/publishers/google/models/` +
    `${encodeURIComponent(model)}:${method}`
  );
}

export function vertexGenerateContentUrl(project: string, model: string): string {
  return vertexModelUrl(project, model, 'generateContent');
}

/** countTokens is free of charge, which makes it the invokability probe. */
export function vertexCountTokensUrl(project: string, model: string): string {
  return vertexModelUrl(project, model, 'countTokens');
}

/** The request body Vertex and AI Studio share — exported pure for the spec. */
export function geminiRequestBody(request: LlmRequest): object {
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: request.maxTokens ?? 4096,
  };
  if (request.temperature != null) generationConfig['temperature'] = request.temperature;
  if (request.reasoning) {
    // Gemini 3 replaced numeric budgets with named levels and has no true
    // off-switch, so 'none'/'low' floor at 'low' and 'medium'/'high' become
    // 'high'. Everything older takes a budget, where 0 really is off.
    if (/^gemini-3/.test(request.model)) {
      generationConfig['thinkingConfig'] = {
        thinkingLevel: request.reasoning === 'medium' || request.reasoning === 'high' ? 'high' : 'low',
      };
    } else {
      generationConfig['thinkingConfig'] = {
        thinkingBudget: GEMINI_THINKING_BUDGETS[request.reasoning],
      };
    }
  }
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
    generationConfig,
  };
}

// Lazy so importing this module (specs, emulator) never touches ADC.
let auth: GoogleAuth | undefined;
/** An ADC token as the runtime identity, plus the project it belongs to. */
export async function vertexToken(): Promise<{ token: string; project: string }> {
  auth ??= new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const project = await auth.getProjectId();
  const client = await auth.getClient();
  const token = await client.getAccessToken();
  if (!token.token) {
    throw new HttpsError('internal', 'Could not obtain a Google access token for Vertex.');
  }
  return { token: token.token, project };
}

function fixtureReply(request: LlmRequest): LlmResponse {
  // Deterministic and format-tolerant: contains the fact-checker's sections so
  // the parser exercises its real path, and reads plausibly as narration prose.
  const text =
    'CORRECTED SCRIPT:\n' +
    'A fixture narration, written by no model at all. Somewhere overhead the ' +
    'object is doing what it always does, indifferent to tests.\n' +
    'FLAGS:\nnone';
  return {
    text,
    inputTokens: Math.ceil((request.system.length + request.prompt.length) / 4),
    outputTokens: Math.ceil(text.length / 4),
  };
}

/**
 * The Claude 5 family retired `thinking: enabled` + budget_tokens in favour
 * of `thinking: adaptive` + `output_config.effort` — sending the old shape is
 * a 400, found live on claude-sonnet-5 (2026-08-22). Older generations
 * (Haiku 4.5 included: it is a 4.5, whatever the id's trailing "-5-" looks
 * like) still take the budget shape. Matched on the generation segment right
 * after the family name.
 */
export function usesAdaptiveThinking(model: string): boolean {
  return /^claude-[a-z]+-5([.-]|$)/.test(model);
}

/** The Anthropic message params — exported pure so the spec can pin the thinking/temperature rules. */
export function anthropicRequestBody(request: LlmRequest): Anthropic.MessageCreateParamsNonStreaming {
  const effort = request.reasoning && request.reasoning !== 'none' ? request.reasoning : null;
  const adaptive = usesAdaptiveThinking(request.model);
  // Thinking tokens come out of max_tokens either way, so headroom rides on
  // top of the output cap rather than eating it.
  const headroom = effort ? ANTHROPIC_THINKING_BUDGETS[effort] : 0;
  return {
    model: request.model,
    max_tokens: (request.maxTokens ?? 4096) + headroom,
    system: request.system,
    messages: [{ role: 'user', content: request.prompt }],
    ...(effort
      ? adaptive
        ? { thinking: { type: 'adaptive' as const }, output_config: { effort } }
        : { thinking: { type: 'enabled' as const, budget_tokens: ANTHROPIC_THINKING_BUDGETS[effort] } }
      : // 'none' on a 5-family model is an explicit off-switch — omitting the
        // field would leave the model free to think adaptively by default.
        // The API refuses temperature ≠ 1 with thinking on, so temperature
        // only rides along on non-thinking calls.
        {
          ...(adaptive && request.reasoning === 'none'
            ? { thinking: { type: 'disabled' as const } }
            : {}),
          ...(request.temperature != null ? { temperature: request.temperature } : {}),
        }),
  };
}

async function callAnthropic(request: LlmRequest): Promise<LlmResponse> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new HttpsError(
      'failed-precondition',
      'ANTHROPIC_API_KEY is not set — firebase functions:secrets:set ANTHROPIC_API_KEY.',
    );
  }
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create(anthropicRequestBody(request));
  if (response.stop_reason === 'refusal') {
    throw new HttpsError('internal', 'The model declined this request.');
  }
  const text = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
  return {
    text,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}

async function callGemini(request: LlmRequest): Promise<LlmResponse> {
  const { token, project } = await vertexToken();
  const response = await fetch(vertexGenerateContentUrl(project, request.model), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(geminiRequestBody(request)),
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new HttpsError(
      response.status === 429 ? 'resource-exhausted' : 'internal',
      `Vertex returned ${response.status}: ${raw.slice(0, 400)}`,
    );
  }
  const body = JSON.parse(raw) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = (body.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('');
  if (!text) throw new HttpsError('internal', 'Vertex returned no text.');
  return {
    text,
    inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

export async function callLlm(provider: LlmProvider, request: LlmRequest): Promise<LlmResponse> {
  if (IS_EMULATOR) return fixtureReply(request);
  return provider === 'anthropic' ? callAnthropic(request) : callGemini(request);
}
