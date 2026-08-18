/** The admin's smoke journey: sign in, see the corpus, and reach data directly. */
import { test } from '@playwright/test';

import {
  PERSONAS,
  browserIdToken,
  expect,
  readDocFromBrowser,
  signIn,
} from '../helpers.js';

test.describe('the admin', () => {
  test('signs in and sees the corpus', async ({ page }) => {
    await signIn(page, PERSONAS.ADMIN);
    await expect(page).toHaveURL(/\/scripts$/);
    await expect(page.getByText('vega__sleep__any__01')).toBeVisible();
    await expect(page.getByText('2 scripts')).toBeVisible();
    // The header knows who this is.
    await expect(page.getByText(PERSONAS.ADMIN.email)).toBeVisible();
  });

  test('may read the corpus directly — the rules admit the claim', async ({ page }) => {
    await page.goto('/sign-in');
    const token = await browserIdToken(page, PERSONAS.ADMIN);
    const r = await readDocFromBrowser(page, 'scripts/vega__sleep__any__01', token);
    expect(r.httpStatus).toBe(200);
  });

  test('sign out returns to the door', async ({ page }) => {
    await signIn(page, PERSONAS.ADMIN);
    await expect(page).toHaveURL(/\/scripts$/);
    await page.getByRole('button', { name: 'sign out' }).click();
    await page.goto('/scripts');
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});
