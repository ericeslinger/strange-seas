import { describe, expect, it } from "vitest";

import { clusterRenderKey, clusterVoiceRequest } from "./clusters";
import { renderStoragePath, textHash, voiceCacheKey } from "./render-cache";

describe("render-cache key derivation", () => {
  it("matches clusterRenderKey for gemini and chirp voices", () => {
    const geminiVoice = {
      provider: "gemini" as const,
      voice: "Charon",
      language: "en-US",
      speed: 1,
      promptOverride: "Low and unhurried.",
    };
    expect(voiceCacheKey(geminiVoice)).toBe(clusterRenderKey(geminiVoice));

    const chirpVoice = {
      provider: "chirp" as const,
      voice: "en-US-Chirp3-HD-Leda",
      language: "en-US",
      speed: 0.85,
    };
    expect(voiceCacheKey(chirpVoice)).toBe(clusterRenderKey(chirpVoice));
  });

  it("trims cluster promptText so untrimmed docs keep cache-key parity with admin-functions", () => {
    const clean = clusterVoiceRequest(
      { provider: "gemini", voiceName: "Charon", promptText: "Low and unhurried." },
      "far-country",
      "en-US",
    );
    const padded = clusterVoiceRequest(
      { provider: "gemini", voiceName: "Charon", promptText: "  Low and unhurried.\n" },
      "far-country",
      "en-US",
    );
    expect(voiceCacheKey(padded)).toBe(voiceCacheKey(clean));
  });

  it("changes the storage path whenever the script text or voice changes", () => {
    const voice = {
      provider: "gemini" as const,
      voice: "Charon",
      language: "en-US",
      speed: 1,
      promptOverride: "Low and unhurried.",
    };
    const a = renderStoragePath("vega__sleep__any__01", "First wording.", voice);
    const b = renderStoragePath("vega__sleep__any__01", "Second wording.", voice);
    const c = renderStoragePath("vega__sleep__any__01", "First wording.", {
      ...voice,
      voice: "Leda",
    });

    expect(a.textHash).toMatch(/^[0-9a-f]{16}$/);
    expect(a.voiceKey).toMatch(/^[0-9a-f]{16}$/);
    expect(a.path).toBe(`renders/vega__sleep__any__01/${a.textHash}_${a.voiceKey}.mp3`);
    expect(a.path).not.toBe(b.path);
    expect(a.path).not.toBe(c.path);
    expect(textHash("First wording.")).toBe(a.textHash);
  });
});
