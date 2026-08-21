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

import { LlmProvider } from '@nightsky/schema';

/** Set by the emulator itself; cannot arrive over the wire. */
export const IS_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

export interface LlmRequest {
  system: string;
  prompt: string;
  model: string;
  maxTokens?: number;
}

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
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
    generationConfig: { maxOutputTokens: request.maxTokens ?? 4096 },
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

async function callAnthropic(request: LlmRequest): Promise<LlmResponse> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new HttpsError(
      'failed-precondition',
      'ANTHROPIC_API_KEY is not set — firebase functions:secrets:set ANTHROPIC_API_KEY.',
    );
  }
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model: request.model,
    max_tokens: request.maxTokens ?? 4096,
    system: request.system,
    messages: [{ role: 'user', content: request.prompt }],
  });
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
