/**
 * What a signed-in caller is allowed to ask for.
 *
 * This is the security-relevant half of the service: everything that bounds what someone can spend
 * money on. It is pure, so it is tested exhaustively here rather than against an emulator — these
 * run in milliseconds and cost nothing, which is what makes it reasonable to run them on every
 * commit.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  MAX_SPEED,
  MIN_SPEED,
  requireItem,
  requireLanguage,
  resolveVoice,
} from "../validate";

const EN = "en-US";
const chirp = (extra: Record<string, unknown> = {}) => ({
  provider: "chirp",
  voice: "en-US-Chirp3-HD-Charon",
  ...extra,
});

function rejects(fn: () => unknown, because: string) {
  assert.throws(fn, (error: unknown) => error instanceof Error, because);
}

describe("language", () => {
  it("is required", () => {
    rejects(() => requireLanguage({}), "missing language must fail");
    rejects(() => requireLanguage({ language: "" }), "empty language must fail");
    rejects(() => requireLanguage({ language: "   " }), "blank language must fail");
    rejects(() => requireLanguage({ language: 7 }), "non-string language must fail");
  });

  it("passes through what was asked for", () => {
    assert.equal(requireLanguage({ language: EN }), EN);
  });
});

describe("item", () => {
  it("is required and must be a non-empty string", () => {
    rejects(() => requireItem({}), "missing item must fail");
    rejects(() => requireItem({ item: "" }), "empty item must fail");
    rejects(() => requireItem({ item: 3 }), "non-string item must fail");
    assert.equal(requireItem({ item: "albireo__sleep__any__01" }), "albireo__sleep__any__01");
  });
});

describe("provider", () => {
  it("accepts exactly the three that are wired up", () => {
    for (const provider of ["chirp", "gemini", "elevenlabs"]) {
      const resolved = resolveVoice({ provider, voice: "x" }, EN);
      assert.equal(resolved.provider, provider);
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
    assert.equal(a, 0.9);
    assert.equal(b, 0.9);
    assert.equal(c, 0.9);
    assert.equal(a, b);
    assert.equal(b, c);
  });

  it("rounds rather than truncates", () => {
    assert.equal(resolveVoice(chirp({ speed: 0.905 }), EN).speed, 0.91);
    assert.equal(resolveVoice(chirp({ speed: 1.239 }), EN).speed, 1.24);
  });

  it("defaults to 1.0 when absent", () => {
    assert.equal(resolveVoice(chirp(), EN).speed, 1.0);
  });

  it("holds the documented bounds", () => {
    assert.equal(resolveVoice(chirp({ speed: MIN_SPEED }), EN).speed, MIN_SPEED);
    assert.equal(resolveVoice(chirp({ speed: MAX_SPEED }), EN).speed, MAX_SPEED);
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
      assert.equal(resolveVoice({ provider: "gemini", voice: "Leda", style }, EN).style, style);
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
    assert.equal(resolveVoice({ provider: "gemini", voice: "Leda" }, EN).style, undefined);
  });
});

describe("elevenlabs knobs", () => {
  it("default and clamp to 0..1", () => {
    const v = resolveVoice({ provider: "elevenlabs", voice: "abc" }, EN);
    assert.equal(v.stability, 0.5);
    assert.equal(v.similarityBoost, 0.75);
    assert.equal(v.styleExaggeration, 0);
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
    assert.equal(v.language, EN);
  });
});
