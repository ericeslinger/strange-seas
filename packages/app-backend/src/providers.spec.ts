import { describe, expect, it } from "vitest";

import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  isContentRefusal,
} from "./providers.js";

/**
 * 3.1 declines soft direction on some voices, and the live path answers that by speaking the line
 * in 2.5 rather than not at all. Everything about that hinges on telling a refusal apart from a
 * malformed request: both are a bare 400, and only one of them should be quietly retried.
 */
describe("isContentRefusal", () => {
  const refusal =
    '{"error":{"code":400,"message":"Cloud Text-to-Speech could not generate audio because ' +
    "the input text or prompt violates Vertex AI's usage guidelines. If you think this was an " +
    'error, send feedback. Support codes: 54702341","status":"INVALID_ARGUMENT"}}';

  it("recognises the classifier's wording", () => {
    expect(isContentRefusal(400, refusal)).toBe(true);
  });

  it("ignores the support code, which varies", () => {
    expect(isContentRefusal(400, refusal.replace("54702341", "11111111"))).toBe(true);
  });

  it("leaves an ordinary bad request alone", () => {
    // This one is the app's bug and must keep failing loudly rather than re-rendering in 2.5.
    expect(isContentRefusal(400, '{"error":{"message":"Invalid voice name: Nope."}}')).toBe(false);
  });

  it("is not fooled by a different status carrying the same words", () => {
    expect(isContentRefusal(500, refusal)).toBe(false);
    expect(isContentRefusal(429, refusal)).toBe(false);
  });
});

describe("the Gemini models", () => {
  it("asks for 3.1 and falls back to 2.5", () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.1-flash-tts-preview");
    expect(FALLBACK_GEMINI_MODEL).toBe("gemini-2.5-flash-tts");
  });

  it("keeps them distinct, or the fallback is a loop", () => {
    expect(DEFAULT_GEMINI_MODEL).not.toBe(FALLBACK_GEMINI_MODEL);
  });
});
