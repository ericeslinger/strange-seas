/**
 * The pure half of cluster resolution: which requests name a register, and
 * which are refused before any lookup. The Firestore half lives in the
 * emulator suite.
 */
import { describe, expect, it } from "vitest";

import { CLUSTER_IDS, requestedCluster } from "./clusters";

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
