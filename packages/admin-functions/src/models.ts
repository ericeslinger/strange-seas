/**
 * Model enumeration (frontend/PLAN.md §8/M14, decision 14): the Writer dropdown
 * renders what the providers actually serve today, so a retired model
 * disappears from the UI instead of 404ing a run. Hard lesson behind this:
 * the old hardcoded default (`gemini-flash-latest`) was an AI-Studio-only
 * alias that Vertex never served.
 *
 * A provider that cannot be listed reports an error string instead of taking
 * the other one down with it — a missing ANTHROPIC_API_KEY should not blank
 * the Gemini list.
 */
import { defineSecret } from 'firebase-functions/params';
import { onCall } from 'firebase-functions/v2/https';

import { ListLlmModelsRequest, ListLlmModelsResponse, LlmModelInfo } from '@nightsky/schema';

import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';
import { IS_EMULATOR, VERTEX_HOST, vertexCountTokensUrl, vertexToken } from './llm.js';

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

/** Deterministic list for the emulator — enough to exercise both providers' UI paths. */
const FIXTURE_MODELS: LlmModelInfo[] = [
  { provider: 'anthropic', id: 'claude-opus-5', label: 'Claude Opus 5' },
  { provider: 'anthropic', id: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
  { provider: 'gemini', id: 'gemini-3-pro-preview', label: 'Gemini 3 Pro Preview' },
  { provider: 'gemini', id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
];

async function anthropicModels(): Promise<LlmModelInfo[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not set — firebase functions:secrets:set ANTHROPIC_API_KEY.');
  }
  const response = await fetch('https://api.anthropic.com/v1/models?limit=100', {
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
  });
  if (!response.ok) {
    throw new Error(`Anthropic /v1/models returned ${response.status}.`);
  }
  const body = (await response.json()) as {
    data?: { id?: string; display_name?: string }[];
  };
  return (body.data ?? [])
    .filter((m): m is { id: string; display_name?: string } => !!m.id)
    .map((m) => ({ provider: 'anthropic' as const, id: m.id, label: m.display_name ?? m.id }));
}

/**
 * Vertex serves one flat catalog of everything Google publishes — TTS, image,
 * video, embeddings. Scriptwriting wants the text-generation gemini models
 * only, so the filter is by exclusion of the known non-text suffixes.
 */
const NON_TEXT = /(-tts|-image|image-|embedding|computer-use|robotics|-audio|imagen|veo|-omni)/;

export function isTextGeminiModel(id: string): boolean {
  return id.startsWith('gemini-') && !NON_TEXT.test(id);
}

/** 'gemini-2.5-flash-lite' → 'Gemini 2.5 Flash Lite'. */
export function geminiLabel(id: string): string {
  return id
    .split('-')
    .map((part) => (/^\d/.test(part) ? part : part[0].toUpperCase() + part.slice(1)))
    .join(' ');
}

/**
 * The catalog also lists models that no longer answer: `gemini-3-pro-preview`
 * 404s on every endpoint (2026-08-21) yet its metadata — launchStage
 * included — is indistinguishable from a live preview's. The only truthful
 * filter is to ask, so each candidate gets a countTokens probe (free of
 * charge) and only the ones that answer reach the dropdown. A probe that
 * errors drops its model for this listing rather than failing the provider.
 */
async function isInvokable(token: string, project: string, id: string): Promise<boolean> {
  try {
    const probe = await fetch(vertexCountTokensUrl(project, id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ok' }] }] }),
    });
    return probe.ok;
  } catch {
    return false;
  }
}

async function geminiModels(): Promise<LlmModelInfo[]> {
  const { token, project } = await vertexToken();
  const response = await fetch(
    `https://${VERTEX_HOST}/v1beta1/publishers/google/models?pageSize=200`,
    // The quota-project header is what plain ADC needs locally; deployed, the
    // runtime identity already carries it. Harmless in both places.
    { headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': project } },
  );
  if (!response.ok) {
    throw new Error(`Vertex publisher models list returned ${response.status}.`);
  }
  const body = (await response.json()) as { publisherModels?: { name?: string }[] };
  const candidates = (body.publisherModels ?? [])
    .map((m) => m.name?.split('/').pop() ?? '')
    .filter(isTextGeminiModel);
  const alive = await Promise.all(
    candidates.map(async (id) => ((await isInvokable(token, project, id)) ? id : null)),
  );
  return alive
    .filter((id): id is string => id !== null)
    // Numeric-aware descending: 3.1 before 3 before 2.5 — newest first.
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .map((id) => ({ provider: 'gemini' as const, id, label: geminiLabel(id) }));
}

export const listLlmModels = onCall({ secrets: [ANTHROPIC_API_KEY] }, async (request) => {
  const actor = requireAdmin(request);
  parseRequest(ListLlmModelsRequest, request.data ?? {});
  await requireLiveGrant(actor);

  if (IS_EMULATOR) {
    const response: ListLlmModelsResponse = { models: FIXTURE_MODELS, errors: [] };
    return response;
  }

  const models: LlmModelInfo[] = [];
  const errors: ListLlmModelsResponse['errors'] = [];
  const attempts: [LlmModelInfo['provider'], Promise<LlmModelInfo[]>][] = [
    ['anthropic', anthropicModels()],
    ['gemini', geminiModels()],
  ];
  for (const [provider, attempt] of attempts) {
    try {
      models.push(...(await attempt));
    } catch (err) {
      errors.push({ provider, message: err instanceof Error ? err.message : String(err) });
    }
  }
  const response: ListLlmModelsResponse = { models, errors };
  return response;
});
