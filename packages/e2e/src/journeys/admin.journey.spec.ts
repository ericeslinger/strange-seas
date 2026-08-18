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

  test('edits, publishes, and the revision moves', async ({ page }) => {
    await signIn(page, PERSONAS.ADMIN);
    await page.getByRole('link', { name: 'moon__sleep__any__01' }).click();
    await expect(page.getByRole('heading', { name: 'moon__sleep__any__01' })).toBeVisible();

    // Edit the body → save draft. Phones must see nothing yet.
    const textarea = page.locator('textarea');
    await expect(textarea).toHaveValue(/seeded for the journey suite/);
    await textarea.fill('The Moon, rewritten by the journey suite.');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/Draft saved as v2/)).toBeVisible();
    await expect(page.getByText('draft ahead of published')).toBeVisible();

    // Publish (accepting the re-synthesis warning) → revision bumps.
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: /^Publish/ }).click();
    await expect(page.getByText(/Published v2 at revision 2/)).toBeVisible();
    await expect(page.getByText('live · revision 2')).toBeVisible();
  });

  test('sign out returns to the door', async ({ page }) => {
    await signIn(page, PERSONAS.ADMIN);
    await expect(page).toHaveURL(/\/scripts$/);
    await page.getByRole('button', { name: 'sign out' }).click();
    // The nav disappearing is the app acknowledging the signed-out state;
    // navigating before that races the auth listener.
    await expect(page.locator('nav')).toHaveCount(0);
    await page.goto('/scripts');
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});
