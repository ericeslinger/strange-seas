import { describe, expect, it } from "vitest";

import { fallbackDocId } from "./fallbacks.js";
import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  isContentRefusal,
  isVertexRefusal,
  isVertexTtsModel,
  vertexTtsBody,
  vertexTtsUrl,
} from "./providers.js";

/**
 * If the default Gemini TTS model declines soft direction on some voices, the live path answers
 * by speaking the line in 2.5 rather than leaving a listener in silence. Everything hinges on
 * telling a refusal apart from a malformed request.
 */
describe("isContentRefusal", () => {
  const refusal =
    '{"error":{"code":400,"message":"Cloud Text-to-Speech could not generate audio because ' +
    "the input text or prompt violates Vertex AI's usage guidelines. If you think this was an " +
    'error, send feedback. Support codes: 54702341","status":"INVALID_ARGUMENT"}}';

  it("recognises the classifier's wording", () => {
    expect(isContentRefusal(400, refusal)).toBe(true);
    expect(isContentRefusal(400, '{"error":{"message":"PROHIBITED_CONTENT"}}')).toBe(true);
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

describe("isVertexRefusal", () => {
  it("flags refusal finish reasons and prompt block reasons", () => {
    expect(isVertexRefusal("PROHIBITED_CONTENT")).toBe(true);
    expect(isVertexRefusal("SAFETY")).toBe(true);
    expect(isVertexRefusal("OTHER")).toBe(true);
    expect(isVertexRefusal(undefined, "PROHIBITED_CONTENT")).toBe(true);
  });

  it("does not treat normal completion or missing reasons as refusals", () => {
    expect(isVertexRefusal("STOP")).toBe(false);
    expect(isVertexRefusal(undefined, undefined)).toBe(false);
  });
});

describe("the Gemini models", () => {
  it("asks for 3.8 Flash on Vertex AI and falls back to 2.5 on Cloud TTS", () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.8-flash-tts");
    expect(FALLBACK_GEMINI_MODEL).toBe("gemini-2.5-flash-tts");
    expect(isVertexTtsModel(DEFAULT_GEMINI_MODEL)).toBe(true);
    expect(isVertexTtsModel("gemini-3.8-flash-lite-tts")).toBe(true);
    expect(isVertexTtsModel(FALLBACK_GEMINI_MODEL)).toBe(false);
    expect(isVertexTtsModel("gemini-3.1-flash-tts-preview")).toBe(false);
  });

  it("keeps them distinct, or the fallback is a loop", () => {
    expect(DEFAULT_GEMINI_MODEL).not.toBe(FALLBACK_GEMINI_MODEL);
  });

  it("builds the global Vertex AI generateContent URL and 3.8 request body", () => {
    expect(vertexTtsUrl("narrated-night-sky", DEFAULT_GEMINI_MODEL)).toBe(
      "https://aiplatform.googleapis.com/v1/projects/narrated-night-sky" +
        "/locations/global/publishers/google/models/gemini-3.8-flash-tts:generateContent",
    );

    const body = vertexTtsBody("The sky is clear.", "Charon", "en-US", "Low and calm.") as any;
    expect(body).toEqual({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "The sky is clear.",
              speechMetadata: { style: "Low and calm." },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          languageCode: "en-US",
          voiceConfig: { voice: "Charon" },
        },
        responseFormat: [{ audio: { mimeType: "AUDIO_MP3" } }],
      },
    });
    expect(body).not.toHaveProperty("systemInstruction");
  });
});

/**
 * The bucket key for a refused render. It is an id, not a record — the fields are stored on the
 * doc — so the only things that matter are that it is legal and that it groups.
 */
describe("fallbackDocId", () => {
  it("groups repeats of the same script, voice and style", () => {
    expect(fallbackDocId("albireo__sleep__any__01", "Aoede", "sleep")).toBe(
      "albireo__sleep__any__01__Aoede__sleep",
    );
  });

  it("separates the same script in a different voice", () => {
    expect(fallbackDocId("s1", "Aoede", "sleep")).not.toBe(fallbackDocId("s1", "Achernar", "sleep"));
  });

  it("never produces a slash, which Firestore rejects in a document id", () => {
    // The cluster path puts a prompt hash here, and a style is free text on the way in.
    expect(fallbackDocId("a/b", "V", "x/y z")).not.toContain("/");
    expect(fallbackDocId("a/b", "V", "x/y z")).toBe("a-b__V__x-y-z");
  });

  it("bounds each part, so a long id cannot overflow the 1500-byte key", () => {
    expect(fallbackDocId("s".repeat(400), "v".repeat(400), "p".repeat(400)).length)
      .toBeLessThanOrEqual(364);
  });
});
