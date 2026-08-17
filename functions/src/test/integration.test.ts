/**
 * The callables, exercised over HTTP against the emulator suite.
 *
 * Run through `firebase emulators:exec`, which boots auth, functions and firestore, runs this, and
 * tears them down — so these can never accidentally hit the real project or a paid API. What they
 * cover is everything the pure validation tests cannot: the auth gate, Firestore reads, and that
 * the emulator's fixtures really do stand in for speech.
 */
import { strict as assert } from "node:assert";
import { before, describe, it } from "node:test";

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
  assert.equal(response.ok, true, `seeding failed: ${response.status} ${await response.text()}`);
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
  assert.ok(body.idToken, "auth emulator did not return a token");
  return body.idToken;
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

before(async () => {
  await seedScript();
  idToken = await signIn();
});

describe("the auth gate", () => {
  it("refuses an anonymous caller", async () => {
    const r = await call("listStyles", {}, null);
    assert.equal(r.error?.status, "UNAUTHENTICATED");
  });

  it("refuses a garbage token", async () => {
    const r = await call("listStyles", {}, "not-a-token");
    assert.ok(r.error, "a forged token must not be accepted");
  });

  it("admits a signed-in caller", async () => {
    const r = await call("listStyles", {});
    assert.ok(r.result?.styles?.length >= 3, "expected the style presets");
  });
});

describe("listScripts", () => {
  it("requires a language", async () => {
    const r = await call("listScripts", {});
    assert.equal(r.error?.status, "INVALID_ARGUMENT");
  });

  it("returns metadata and never the text", async () => {
    const r = await call("listScripts", { language: "en-US" });
    const found = r.result.scripts.find((s: any) => s.id === SCRIPT_ID);
    assert.ok(found, "the seeded script should be listed");
    assert.equal(found.revision, 3);
    // The whole point of metadata-only: the corpus must not be readable without paying for it.
    assert.equal(
      JSON.stringify(r.result).includes(SCRIPT_TEXT),
      false,
      "script text leaked into listScripts"
    );
  });

  it("filters by language rather than returning everything", async () => {
    const r = await call("listScripts", { language: "fr-FR" });
    assert.equal(r.result.scripts.length, 0, "en-US scripts must not answer a fr-FR request");
  });
});

describe("synthesize", () => {
  it("returns fixture audio without calling any provider", async () => {
    for (const provider of ["chirp", "gemini", "elevenlabs"]) {
      const r = await call("synthesize", {
        item: SCRIPT_ID,
        language: "en-US",
        voiceParams: { provider, voice: "whatever", speed: 0.9 },
      });
      assert.ok(r.result?.audioContent, `${provider} returned no audio`);
      const bytes = Buffer.from(r.result.audioContent, "base64");
      // Real MP3 frame sync, so the app decodes something rather than trusting a stub.
      assert.equal(bytes[0], 0xff, `${provider} audio is not MP3`);
      assert.equal(r.result.rendered.fixture, 1, `${provider} should be a fixture in the emulator`);
      assert.equal(r.result.rendered.provider, provider);
    }
  });

  it("echoes the quantised speed, not what was asked", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { provider: "chirp", voice: "x", speed: 0.9000001 },
    });
    assert.equal(r.result.rendered.speed, 0.9);
  });

  it("carries the script revision so the app can drop stale audio", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { provider: "chirp", voice: "x" },
    });
    assert.equal(r.result.rendered.revision, 3);
  });

  it("refuses a script that does not exist", async () => {
    const r = await call("synthesize", {
      item: "no-such-script",
      language: "en-US",
      voiceParams: { provider: "chirp", voice: "x" },
    });
    assert.equal(r.error?.status, "NOT_FOUND");
  });

  it("refuses an unknown provider", async () => {
    const r = await call("synthesize", {
      item: SCRIPT_ID,
      language: "en-US",
      voiceParams: { provider: "openai", voice: "x" },
    });
    assert.equal(r.error?.status, "INVALID_ARGUMENT");
  });
});

describe("listVoices", () => {
  it("returns a fixed catalogue per provider", async () => {
    const r = await call("listVoices", { provider: "gemini", language: "en-US" });
    assert.equal(r.result.provider, "gemini");
    assert.ok(r.result.voices.length > 0, "expected fixture voices");
  });

  it("requires a known provider", async () => {
    const r = await call("listVoices", { provider: "nope", language: "en-US" });
    assert.equal(r.error?.status, "INVALID_ARGUMENT");
  });
});
