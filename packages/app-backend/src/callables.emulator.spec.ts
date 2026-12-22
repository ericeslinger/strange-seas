/**
 * The callables, exercised over HTTP against the emulator suite.
 *
 * Run through `firebase emulators:exec`, which boots auth, functions and firestore, runs this, and
 * tears them down — so these can never accidentally hit the real project or a paid API. What they
 * cover is everything the pure validation tests cannot: the auth gate, Firestore reads, and that
 * the emulator's fixtures really do stand in for speech.
 */
import { beforeAll, describe, expect, it } from "vitest";

const PROJECT = "narrated-night-sky";
const FUNCTIONS = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? "http://127.0.0.1:5001";
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const FIRESTORE = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";

const base = `${FUNCTIONS}/${PROJECT}/us-central1`;

const SCRIPT_ID = "integration__sleep__any__01";
const SCRIPT_TEXT = "A test script, seeded by the integration suite.";

let idToken = "";

/** Writes one script straight into the emulator, bypassing the deny-all rules as the Admin SDK does. */
async function seedScript() {
  const url =
    `http://${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/scripts/${SCRIPT_ID}`;
  const response = await fetch(url, {
    method: "PATCH",
    // `owner` is the Firestore emulator's documented admin bypass. Without it the deny-all rules
    // reject this, which reads as a permissions bug in a database that has no users.
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        text: { stringValue: SCRIPT_TEXT },
        objectId: { stringValue: "integration" },
        mode: { stringValue: "sleep" },
        kind: { stringValue: "any" },
        variant: { stringValue: "01" },
        lang: { stringValue: "en-US" },
        enabled: { booleanValue: true },
        revision: { integerValue: "3" },
      },
    }),
  });
  expect(response.ok, `seeding failed: ${response.status} ${await response.text()}`).toBe(true);
}

/** The auth emulator mints real-shaped tokens for any credentials, which is the point of it. */
async function signIn(): Promise<string> {
  const response = await fetch(
    `http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=any`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `integration-${Date.now()}@example.com`,
        password: "password123",
        returnSecureToken: true,
      }),
    }
  );
  const body = (await response.json()) as { idToken?: string };
  const token = body.idToken;
  // Checked rather than asserted: vitest's toBeTruthy does not narrow the type the way
  // node:assert's ok() did, and an unchecked `!` here would hide a genuinely broken emulator.
  if (!token) throw new Error("auth emulator did not return a token");
  return token;
}

interface CallResult {
  /** HTTP status. Named apart from the callable protocol's own `error.status` string. */
  httpStatus: number;
  result?: any;
  error?: { message?: string; status?: string };
}

async function call(name: string, data: unknown, token: string | null = idToken): Promise<CallResult> {
  const response = await fetch(`${base}/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ data }),
  });
  const body = (await response.json()) as Omit<CallResult, "httpStatus">;
  return { httpStatus: response.status, ...body };
}

beforeAll(async () => {
  await seedScript();
  idToken = await signIn();
});

describe("the auth gate", () => {
  it("refuses an anonymous caller", async () => {
    const r = await call("listStyles", {}, null);
    expect(r.error?.status).toBe("UNAUTHENTICATED");
  });

  it("refuses a garbage token", async () => {
    const r = await call("listStyles", {}, "not-a-token");
    expect(r.error, "a forged token must not be accepted").toBeTruthy();
  });

  it("admits a signed-in caller", async () => {
    const r = await call("listStyles", {});
    expect(r.result?.styles?.length >= 3, "expected the style presets").toBeTruthy();
  });
});

describe("listScripts", () => {
  it("requires a language", async () => {
    const r = await call("listScripts", {});
    expect(r.error?.status).toBe("INVALID_ARGUMENT");
  });

  it("returns metadata and never the text", async () => {
    const r = await call("listScripts", { language: "en-US" });
    const found = r.result.scripts.find((s: any) => s.id === SCRIPT_ID);
    expect(found, "the seeded script should be listed").toBeTruthy();
    expect(found.revision).toBe(3);
    // The whole point of metadata-only: the corpus must not be readable without paying for it.
    expect(
      JSON.stringify(r.result).includes(SCRIPT_TEXT),
      "script text leaked into listScripts"
    ).toBe(false);
  });

  it("filters by language rather than returning everything", async () => {
    const r = await call("listScripts", { language: "fr-FR" });
    expect(r.result.scripts.length, "en-US scripts must not answer a fr-FR request").toBe(0);
  });
});

describe("synthesize", () => {
  it("returns fixture audio without calling any provider", async () => {
    for (const provider of ["gemini", "chirp"]) {
      const r = await call("synthesize", {
        item: SCRIPT_ID,
        language: "en-US",
        voiceParams: { provider, voice: "whatever", speed: 0.9 },
      });
      expect(r.result?.audioContent, `${provider} returned no audio`).toBeTruthy();
      const bytes = Buffer.from(r.result.audioContent, "base64");
      // Real MP3 frame sync, so the app decodes something rather than trusting a stub.
      expect(bytes[0], `${provider} audio is not MP3`).toBe(0xff);
      expect(r.result.rendered.fixture, `${provider} should be a fixture in the emulator`).toBe(1);
      expect(r.result.rendered.provider).toBe(provider);
    }
  });

  it("echoes the quantised speed, not what was asked", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { provider: "chirp", voice: "x", speed: 0.9000001 },
    });
    expect(r.result.rendered.speed).toBe(0.9);
  });

  it("carries the script revision so the app can drop stale audio", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { provider: "chirp", voice: "x" },
    });
    expect(r.result.rendered.revision).toBe(3);
  });

  it("meters the synthesis against the caller (usage/{uid})", async () => {
    // The seeded script was synthesised several times above by this same signed-in
    // user; the month doc must show it. Exact counts would couple this test to its
    // siblings, so assert presence and shape instead.
    const decoded = JSON.parse(
      Buffer.from(idToken.split(".")[1], "base64url").toString()
    ) as { user_id: string };
    const url =
      `http://${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/usage/` +
      `${decoded.user_id}/months/${new Date().toISOString().slice(0, 7)}`;
    const response = await fetch(url, { headers: { Authorization: "Bearer owner" } });
    expect(response.ok, "expected a usage month doc for the caller").toBe(true);
    const doc = (await response.json()) as any;
    expect(Number(doc.fields.characters.integerValue)).toBeGreaterThan(0);
    expect(Number(doc.fields.requests.integerValue)).toBeGreaterThan(0);
    const touched = doc.fields.scriptsTouched.arrayValue.values.map(
      (v: any) => v.stringValue
    );
    expect(touched).toContain(SCRIPT_ID);
  });

  it("refuses a script that does not exist", async () => {
    const r = await call("synthesize", {
      item: "no-such-script",
      language: "en-US",
      voiceParams: { provider: "chirp", voice: "x" },
    });
    expect(r.error?.status).toBe("NOT_FOUND");
  });

  it("refuses an unknown provider", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { provider: "openai", voice: "x" },
    });
    expect(r.error?.status).toBe("INVALID_ARGUMENT");
  });
});

/** Writes a cluster doc the way the admin console's callable would. */
async function seedCluster(id: string, fields: Record<string, unknown>) {
  const url =
    `http://${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/voiceClusters/${id}`;
  const body = {
    fields: Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [
        k,
        typeof v === "number" ? { doubleValue: v } : { stringValue: String(v) },
      ])
    ),
  };
  const response = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.ok, `cluster seed failed: ${await response.text()}`).toBe(true);
}

describe("synthesize through a cluster", () => {
  it("resolves the register server-side, and the name never reaches the cache key", async () => {
    await seedCluster("deep-field", {
      label: "Deep field",
      description: "sleep register",
      provider: "gemini",
      voiceName: "Leda",
      promptText: "Low and soft, for the emulator.",
    });
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { cluster: "deep-field" },
    });
    expect(r.result?.audioContent, JSON.stringify(r.error)).toBeTruthy();
    // Resolved values, not the name: this is what makes a remap invalidate
    // caches instead of serving the old voice off disk forever (PROGRESS §2).
    expect(r.result.rendered.provider).toBe("gemini");
    expect(r.result.rendered.voice).toBe("Leda");
    expect(typeof r.result.rendered.promptHash).toBe("string");
    expect(JSON.stringify(r.result.rendered)).not.toContain("deep-field");
  });

  it("serves from the durable Storage cache on repeat calls and invalidates on remap", async () => {
    await seedCluster("deep-field", {
      label: "Deep field",
      description: "sleep register",
      provider: "gemini",
      voiceName: "Leda",
      promptText: "Cache isolation initial wording.",
    });
    const miss = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "deep-field" },
    });
    expect(miss.result?.cached).toBe(false);
    expect(miss.result?.audioContent).toBeTruthy();

    const hit = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "deep-field" },
    });
    expect(hit.result?.cached).toBe(true);
    expect(hit.result?.audioContent).toBe(miss.result.audioContent);

    await seedCluster("deep-field", {
      label: "Deep field",
      description: "sleep register",
      provider: "gemini",
      voiceName: "Charon",
      promptText: "Slower, lower, remapped.",
    });
    const after = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "deep-field" },
    });
    expect(after.result.rendered.voice).toBe("Charon");
    expect(after.result.rendered.promptHash).not.toBe(miss.result.rendered.promptHash);
    expect(after.result.cached).toBe(false);

    const afterRepeat = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "deep-field" },
    });
    expect(afterRepeat.result.cached).toBe(true);
    expect(afterRepeat.result.audioContent).toBe(after.result.audioContent);
  });

  it("a chirp cluster carries its quantised rate", async () => {
    await seedCluster("close", {
      label: "Close",
      description: "chirp register",
      provider: "chirp",
      voiceName: "en-US-Chirp3-HD-Leda",
      speakingRate: 0.85,
    });
    const r = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "close" },
    });
    expect(r.result?.rendered.provider, JSON.stringify(r.error)).toBe("chirp");
    expect(r.result.rendered.speed).toBe(0.85);
  });

  it("refuses an unknown register and a register mixed with explicit knobs", async () => {
    const unknown = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "attenborough" },
    });
    expect(unknown.error?.status).toBe("INVALID_ARGUMENT");

    const mixed = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "close", voice: "Leda" },
    });
    expect(mixed.error?.status).toBe("INVALID_ARGUMENT");
  });

  it("an unseeded register is a server-state error, not a caller error", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID, language: "en-US", voiceParams: { cluster: "fieldnote" },
    });
    expect(r.error?.status).toBe("FAILED_PRECONDITION");
  });
});

describe("listClusters", () => {
  it("refuses an anonymous caller", async () => {
    const r = await call("listClusters", { language: "en-US" }, null);
    expect(r.error?.status).toBe("UNAUTHENTICATED");
  });

  it("requires a language — the digest is language-specific", async () => {
    const r = await call("listClusters", {});
    expect(r.error?.status).toBe("INVALID_ARGUMENT");
  });

  it("returns registers by name and never the provider mapping", async () => {
    const r = await call("listClusters", { language: "en-US" });
    const clusters = r.result?.clusters as { id: string; label: string }[];
    const deepField = clusters.find((c) => c.id === "deep-field");
    expect(deepField?.label).toBe("Deep field");
    // The mapping is the server's business — a settings screen naming a
    // provider voice becomes a lie the day that voice is withdrawn.
    expect(JSON.stringify(r.result)).not.toContain("Charon");
    expect(JSON.stringify(r.result)).not.toContain("voiceName");
  });

  it("carries a renderKey per register that a remap changes — the app's cache key", async () => {
    const before = await call("listClusters", { language: "en-US" });
    const beforeKey = (before.result?.clusters as { id: string; renderKey: string | null }[]).find(
      (c) => c.id === "deep-field"
    )?.renderKey;
    expect(beforeKey).toMatch(/^[0-9a-f]{16}$/);

    await seedCluster("deep-field", {
      label: "Deep field",
      description: "sleep register",
      provider: "gemini",
      voiceName: "Leda",
      promptText: "Remapped for the listClusters spec.",
    });
    const after = await call("listClusters", { language: "en-US" });
    const afterKey = (after.result?.clusters as { id: string; renderKey: string | null }[]).find(
      (c) => c.id === "deep-field"
    )?.renderKey;
    expect(afterKey).toMatch(/^[0-9a-f]{16}$/);
    expect(afterKey).not.toBe(beforeKey);
  });
});

describe("listVoices", () => {
  it("returns a fixed catalogue per provider", async () => {
    const r = await call("listVoices", { provider: "gemini", language: "en-US" });
    expect(r.result.provider).toBe("gemini");
    expect(r.result.voices.length > 0, "expected fixture voices").toBeTruthy();
  });

  it("requires a known provider", async () => {
    const r = await call("listVoices", { provider: "nope", language: "en-US" });
    expect(r.error?.status).toBe("INVALID_ARGUMENT");
  });
});
