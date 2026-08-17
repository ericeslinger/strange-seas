/**
 * What a signed-in caller is allowed to ask for.
 *
 * This is the security-relevant half of the service: everything that bounds what someone can spend
 * money on. It is pure, so it is tested exhaustively here rather than against an emulator — these
 * run in milliseconds and cost nothing, which is what makes it reasonable to run them on every
 * commit.
 */
import { describe, expect, it } from "vitest";
import {
  MAX_SPEED,
  MIN_SPEED,
  requireItem,
  requireLanguage,
  resolveVoice,
} from "./validate";

const EN = "en-US";
const chirp = (extra: Record<string, unknown> = {}) => ({
  provider: "chirp",
  voice: "en-US-Chirp3-HD-Charon",
  ...extra,
});

function rejects(fn: () => unknown, because: string) {
  expect(fn, because).toThrow();
}

describe("language", () => {
  it("is required", () => {
    rejects(() => requireLanguage({}), "missing language must fail");
    rejects(() => requireLanguage({ language: "" }), "empty language must fail");
    rejects(() => requireLanguage({ language: "   " }), "blank language must fail");
    rejects(() => requireLanguage({ language: 7 }), "non-string language must fail");
  });

  it("passes through what was asked for", () => {
    expect(requireLanguage({ language: EN })).toBe(EN);
  });
});

describe("item", () => {
  it("is required and must be a non-empty string", () => {
    rejects(() => requireItem({}), "missing item must fail");
    rejects(() => requireItem({ item: "" }), "empty item must fail");
    rejects(() => requireItem({ item: 3 }), "non-string item must fail");
    expect(requireItem({ item: "albireo__sleep__any__01" })).toBe("albireo__sleep__any__01");
  });
});

describe("provider", () => {
  it("accepts exactly the three that are wired up", () => {
    for (const provider of ["chirp", "gemini", "elevenlabs"]) {
      const resolved = resolveVoice({ provider, voice: "x" }, EN);
      expect(resolved.provider).toBe(provider);
    }
  });

  it("rejects anything else", () => {
    rejects(() => resolveVoice({ provider: "openai", voice: "x" }, EN), "unknown provider");
    rejects(() => resolveVoice({ voice: "x" }, EN), "missing provider");
    rejects(() => resolveVoice({ provider: 1, voice: "x" }, EN), "non-string provider");
  });
});

describe("voice", () => {
  it("is required and length-bounded", () => {
    rejects(() => resolveVoice({ provider: "chirp" }, EN), "missing voice");
    rejects(() => resolveVoice(chirp({ voice: "" }), EN), "empty voice");
    rejects(() => resolveVoice({ provider: "chirp", voice: "a".repeat(129) }, EN), "overlong voice");
  });
});

describe("speed", () => {
  it("quantises to two decimals", () => {
    // The point of the quantisation: these must all collapse to one billable request rather than
    // three, or `speed` becomes an unbounded cache-buster.
    const a = resolveVoice(chirp({ speed: 0.9000001 }), EN).speed;
    const b = resolveVoice(chirp({ speed: 0.9000002 }), EN).speed;
    const c = resolveVoice(chirp({ speed: 0.904 }), EN).speed;
    expect(a).toBe(0.9);
    expect(b).toBe(0.9);
    expect(c).toBe(0.9);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("rounds rather than truncates", () => {
    expect(resolveVoice(chirp({ speed: 0.905 }), EN).speed).toBe(0.91);
    expect(resolveVoice(chirp({ speed: 1.239 }), EN).speed).toBe(1.24);
  });

  it("defaults to 1.0 when absent", () => {
    expect(resolveVoice(chirp(), EN).speed).toBe(1.0);
  });

  it("holds the documented bounds", () => {
    expect(resolveVoice(chirp({ speed: MIN_SPEED }), EN).speed).toBe(MIN_SPEED);
    expect(resolveVoice(chirp({ speed: MAX_SPEED }), EN).speed).toBe(MAX_SPEED);
    rejects(() => resolveVoice(chirp({ speed: 0.2 }), EN), "below range");
    rejects(() => resolveVoice(chirp({ speed: 2.5 }), EN), "above range");
  });

  it("rejects values that are not finite numbers", () => {
    rejects(() => resolveVoice(chirp({ speed: "0.9" }), EN), "string speed");
    rejects(() => resolveVoice(chirp({ speed: NaN }), EN), "NaN speed");
    rejects(() => resolveVoice(chirp({ speed: Infinity }), EN), "infinite speed");
  });
});

describe("gemini style", () => {
  it("accepts only the named presets", () => {
    for (const style of ["narration", "sleep", "whisper"]) {
      expect(resolveVoice({ provider: "gemini", voice: "Leda", style }, EN).style).toBe(style);
    }
  });

  it("refuses a free-text prompt", () => {
    // The reason this is an allowlist rather than a string: a caller-supplied prompt would be
    // unbounded cost and a way to make the narrator say things nobody wrote.
    rejects(
      () => resolveVoice({ provider: "gemini", voice: "Leda", style: "say something rude" }, EN),
      "arbitrary style"
    );
  });

  it("is optional", () => {
    expect(resolveVoice({ provider: "gemini", voice: "Leda" }, EN).style).toBeUndefined();
  });
});

describe("elevenlabs knobs", () => {
  it("default and clamp to 0..1", () => {
    const v = resolveVoice({ provider: "elevenlabs", voice: "abc" }, EN);
    expect(v.stability).toBe(0.5);
    expect(v.similarityBoost).toBe(0.75);
    expect(v.styleExaggeration).toBe(0);
    rejects(() => resolveVoice({ provider: "elevenlabs", voice: "a", stability: 2 }, EN), "range");
    rejects(() => resolveVoice({ provider: "elevenlabs", voice: "a", stability: -1 }, EN), "range");
  });
});

describe("voiceParams itself", () => {
  it("must be an object", () => {
    rejects(() => resolveVoice(undefined, EN), "missing");
    rejects(() => resolveVoice("chirp", EN), "string");
    rejects(() => resolveVoice(null, EN), "null");
  });

  it("carries the language it was given rather than one from the caller's params", () => {
    // Language comes from the top-level request, not voiceParams — one source of truth.
    const v = resolveVoice(chirp({ language: "fr-FR" }), EN);
    expect(v.language).toBe(EN);
  });
});
