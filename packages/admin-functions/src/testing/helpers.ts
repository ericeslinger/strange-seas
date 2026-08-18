// Spec-support helpers (test-only; never imported from production code, so
// esbuild never bundles them). Shape borrowed from hubbub-club.
import type { CallableRequest } from 'firebase-functions/v2/https';

export interface FakeAuth {
  uid: string;
  token?: Record<string, unknown>;
}

/** Invoke a v2 callable's handler directly, shaped like the emulator would. */
export async function runCallable<Res>(
  fn: { run: (req: CallableRequest<unknown>) => Res | Promise<Res> },
  data: unknown,
  auth?: FakeAuth,
): Promise<Res> {
  return fn.run({
    data,
    auth: auth ? { uid: auth.uid, token: auth.token ?? {} } : undefined,
    rawRequest: {},
  } as unknown as CallableRequest<unknown>);
}

/** Await a rejection and assert it is an HttpsError with the given code. */
export async function expectHttpsError(
  promise: Promise<unknown>,
  code: string,
): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    const actual = (err as { code?: string }).code;
    if (actual !== code) {
      throw new Error(`expected HttpsError '${code}', got '${actual}' (${err})`);
    }
    return err as Error;
  }
  throw new Error(`expected HttpsError '${code}', but the call succeeded`);
}
