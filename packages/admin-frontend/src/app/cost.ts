/**
 * Rough planning numbers for "what will this cost to speak", shown before the
 * button is pressed (PLAN §3, item 10 of the original sketch's additions).
 * Cloud TTS bills per character; these are ballpark USD per million characters,
 * NOT billing truth — confirm against the current price sheet (PLAN §11).
 */
export const USD_PER_MILLION_CHARS: Record<string, number> = {
  gemini: 30,
  chirp: 30,
};

export function estimateCostUsd(characters: number, provider = 'gemini'): number {
  return (characters / 1_000_000) * (USD_PER_MILLION_CHARS[provider] ?? 30);
}
