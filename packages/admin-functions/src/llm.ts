/**
 * The LLM providers behind one interface, mirroring the shape of
 * functions/src/providers.ts for speech (frontend/PLAN.md §8/M11): the
 * interface is the point; which model writes better scripts is a listening
 * decision that will change over time, so the console picks per run.
 *
 * Keys are function secrets (ANTHROPIC_API_KEY / GEMINI_API_KEY); in the
 * emulator the fixture path answers instead, so no test can spend a cent.
 */
import Anthropic from '@anthropic-ai/sdk';
import { HttpsError } from 'firebase-functions/v2/https';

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

const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';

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
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new HttpsError(
      'failed-precondition',
      'GEMINI_API_KEY is not set — firebase functions:secrets:set GEMINI_API_KEY.',
    );
  }
  const response = await fetch(
    `${GEMINI_ORIGIN}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: { maxOutputTokens: request.maxTokens ?? 4096 },
      }),
    },
  );
  const raw = await response.text();
  if (!response.ok) {
    throw new HttpsError(
      response.status === 429 ? 'resource-exhausted' : 'internal',
      `Gemini returned ${response.status}: ${raw.slice(0, 400)}`,
    );
  }
  const body = JSON.parse(raw) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const text = (body.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('');
  if (!text) throw new HttpsError('internal', 'Gemini returned no text.');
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
