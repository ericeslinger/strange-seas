/**
 * The journey that matters (PLAN §9): a signed-in account with no grant. Not
 * just that the UI hides things — that there is nothing to reach. The last two
 * tests bypass the UI entirely: a callable and a Firestore read straight from
 * the browser context must both be refused server-side.
 */
import { test } from '@playwright/test';

import {
  PERSONAS,
  browserIdToken,
  callFromBrowser,
  expect,
  readDocFromBrowser,
  signIn,
} from '../helpers.js';

test.describe('the intruder', () => {
  test('every admin route lands on the locked screen', async ({ page }) => {
    await signIn(page, PERSONAS.INTRUDER);
    await expect(page.getByRole('heading', { name: 'No admin grant' })).toBeVisible();

    for (const route of ['/scripts', '/']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/locked$/);
      await expect(page.getByRole('heading', { name: 'No admin grant' })).toBeVisible();
    }
  });

  test('a callable invoked directly from the browser is refused', async ({ page }) => {
    await page.goto('/sign-in');
    const token = await browserIdToken(page, PERSONAS.INTRUDER);
    const r = await callFromBrowser(
      page,
      'setAdminGrant',
      { uid: PERSONAS.INTRUDER.uid, admin: true, reason: 'self-service' },
      token,
    );
    expect(r.errorStatus).toBe('PERMISSION_DENIED');
  });

  test('an anonymous callable invocation is refused earlier still', async ({ page }) => {
    await page.goto('/sign-in');
    const r = await callFromBrowser(page, 'setAdminGrant', {}, null);
    expect(r.errorStatus).toBe('UNAUTHENTICATED');
  });

  test('a direct Firestore read from the browser is denied', async ({ page }) => {
    await page.goto('/sign-in');
    const token = await browserIdToken(page, PERSONAS.INTRUDER);
    const r = await readDocFromBrowser(page, 'scripts/vega__sleep__any__01', token);
    expect(r.httpStatus).toBe(403);
  });
});
