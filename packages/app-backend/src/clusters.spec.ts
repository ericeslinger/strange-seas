/**
 * The pure half of cluster resolution: which requests name a register, and
 * which are refused before any lookup. The Firestore half lives in the
 * emulator suite.
 */
import { describe, expect, it } from "vitest";

import { CLUSTER_IDS, clusterRenderKey, clusterVoiceRequest, requestedCluster } from "./clusters";

describe("requestedCluster", () => {
  it("returns null for the explicit-voiceParams path", () => {
    expect(requestedCluster({ provider: "chirp", voice: "x" })).toBeNull();
    expect(requestedCluster(undefined)).toBeNull();
    expect(requestedCluster("garbage")).toBeNull();
  });

  it("accepts each of the four registers", () => {
    for (const id of CLUSTER_IDS) {
      expect(requestedCluster({ cluster: id })).toBe(id);
    }
  });

  it("refuses a register outside the fixed vocabulary", () => {
    expect(() => requestedCluster({ cluster: "attenborough" })).toThrow(/must be one of/);
    expect(() => requestedCluster({ cluster: 7 })).toThrow();
  });

  it("refuses a cluster combined with any explicit knob — the server owns the mapping", () => {
    for (const knob of [
      { voice: "Leda" },
      { provider: "gemini" },
      { style: "sleep" },
      { model: "gemini-2.5-flash-tts" },
      { speed: 0.9 },
    ]) {
      expect(() => requestedCluster({ cluster: "close", ...knob })).toThrow(/cannot be combined/);
    }
  });
});

describe("clusterRenderKey", () => {
  const gemini = { provider: "gemini", voiceName: "Leda", promptText: "Low and slow." };
  const chirp = { provider: "chirp", voiceName: "en-US-Chirp3-HD-Leda", speakingRate: 0.85 };
  const key = (doc: Record<string, unknown>, language = "en-US") =>
    clusterRenderKey(clusterVoiceRequest(doc, "far-country", language));

  it("is deterministic, and never the cluster name", () => {
    expect(key(gemini)).toBe(key(gemini));
    expect(key(gemini)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("changes when the resolved mapping changes — the remap-invalidates-cache rule", () => {
    expect(key({ ...gemini, voiceName: "Charon" })).not.toBe(key(gemini));
    expect(key({ ...gemini, promptText: "Slower, lower, remapped." })).not.toBe(key(gemini));
    expect(key({ ...chirp, speakingRate: 0.9 })).not.toBe(key(chirp));
    expect(key(gemini, "en-GB")).not.toBe(key(gemini, "en-US"));
  });

  it("does not change when only presentation fields change", () => {
    expect(key({ ...gemini, label: "Far Country", description: "renamed" })).toBe(key(gemini));
  });

  it("a malformed doc refuses rather than hashing garbage", () => {
    expect(() => key({ provider: "gemini" })).toThrow(/malformed/);
    expect(() => key({ provider: "elevenlabs", voiceName: "x" })).toThrow(/malformed/);
  });
});
