import { Page, expect } from '@playwright/test';

import { E2E_PORTS, PERSONAS, PROJECT } from '../personas.js';

type Persona = (typeof PERSONAS)[keyof typeof PERSONAS];

/** Sign a persona in through the UI's emulator email+password form. */
export async function signIn(page: Page, persona: Persona): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(persona.email);
  await page.getByLabel('Password').fill(persona.password);
  await page.getByRole('button', { name: /Sign in \/ create/ }).click();
}

/**
 * An ID token for a persona, fetched from the auth emulator INSIDE the browser
 * context — the raw material for bypassing the UI entirely (PLAN §9).
 */
export async function browserIdToken(page: Page, persona: Persona): Promise<string> {
  return page.evaluate(
    async ({ authPort, email, password }) => {
      const response = await fetch(
        `http://localhost:${authPort}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=any`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
      );
      const body = await response.json();
      if (!body.idToken) throw new Error(`no idToken: ${JSON.stringify(body)}`);
      return body.idToken as string;
    },
    { authPort: E2E_PORTS.auth, email: persona.email, password: persona.password },
  );
}

/** Invoke a callable over raw HTTP from the browser, returning the protocol error status. */
export async function callFromBrowser(
  page: Page,
  name: string,
  data: unknown,
  idToken: string | null,
): Promise<{ httpStatus: number; errorStatus?: string; result?: unknown }> {
  return page.evaluate(
    async ({ functionsPort, project, name, data, idToken }) => {
      const response = await fetch(
        `http://localhost:${functionsPort}/${project}/us-central1/${name}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({ data }),
        },
      );
      const body = await response.json();
      return {
        httpStatus: response.status,
        errorStatus: body?.error?.status,
        result: body?.result,
      };
    },
    { functionsPort: E2E_PORTS.functions, project: PROJECT, name, data, idToken },
  );
}

/** Read one Firestore document over REST from the browser. */
export async function readDocFromBrowser(
  page: Page,
  path: string,
  idToken: string,
): Promise<{ httpStatus: number }> {
  return page.evaluate(
    async ({ firestorePort, project, path, idToken }) => {
      const response = await fetch(
        `http://localhost:${firestorePort}/v1/projects/${project}/databases/(default)/documents/${path}`,
        { headers: { Authorization: `Bearer ${idToken}` } },
      );
      return { httpStatus: response.status };
    },
    { firestorePort: E2E_PORTS.firestore, project: PROJECT, path, idToken },
  );
}

export { PERSONAS, expect };
