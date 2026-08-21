/**
 * The object-centred view (N7): the catalogue lists what the seed put in
 * `catalogObjects/`, search resolves aliases and designations — the names
 * people actually use — and the detail page holds the object's scripts with
 * a route through to the editor.
 */
import { test } from '@playwright/test';

import { PERSONAS, expect, signIn } from '../helpers.js';

test.describe('the objects view', () => {
  test('lists the catalogue, finds by alias, and reaches a script', async ({ page }) => {
    await signIn(page, PERSONAS.ADMIN);

    await page.getByRole('link', { name: 'Objects' }).click();
    await expect(page).toHaveURL(/\/objects$/);
    await expect(page.getByText('4 of 4 objects')).toBeVisible();

    // Search by alias — "Great Nebula in Orion" is on m42's row, not its id.
    await page.getByLabel('Search objects').fill('great nebula');
    await expect(page.getByText('1 of 4 objects')).toBeVisible();
    await expect(page.getByRole('link', { name: 'm42' })).toBeVisible();

    // And by catalogue designation.
    await page.getByLabel('Search objects').fill('ngc1976');
    await expect(page.getByRole('link', { name: 'm42' })).toBeVisible();

    // The detail page: facts, the seeded script, and the generate affordance.
    await page.getByLabel('Search objects').fill('');
    await page.getByRole('link', { name: 'vega', exact: true }).click();
    await expect(page).toHaveURL(/\/objects\/vega$/);
    await expect(page.getByRole('heading', { name: 'Vega' })).toBeVisible();
    await expect(page.getByText('Lyra', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Generate all types' })).toBeVisible();

    // Click through to the script editor.
    await page.getByRole('link', { name: 'vega__sleep__any__01' }).click();
    await expect(page.getByRole('heading', { name: 'vega__sleep__any__01' })).toBeVisible();
  });

  test('the silent filter is Health’s queue', async ({ page }) => {
    await signIn(page, PERSONAS.ADMIN);

    // Health links into the objects list filtered to silence.
    await page.getByRole('link', { name: 'Health' }).click();
    await page.getByRole('link', { name: /Work the queue/ }).click();
    await expect(page).toHaveURL(/\/objects\?filter=silent$/);

    // vega and moon have published sleep scripts; m42 and polaris are silent.
    await expect(page.getByText('2 of 4 objects')).toBeVisible();
    await expect(page.getByRole('link', { name: 'polaris' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'vega', exact: true })).toHaveCount(0);
  });
});
