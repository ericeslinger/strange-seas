/**
 * The "M4 go" journey (M17): save batch defaults once in the Pipeline panel,
 * then generate every type for an object from the Writer with nothing typed
 * but the object. Fixture LLM replies — no key, no cent — but everything else
 * is real: callables, Firestore trigger, live run list.
 */
import { test } from '@playwright/test';

import { PERSONAS, expect, signIn } from '../helpers.js';

test.describe('the scriptgen flow', () => {
  test('defaults once, then one press fans an object into every enabled type', async ({
    page,
  }) => {
    await signIn(page, PERSONAS.ADMIN);

    // Set the defaults in the Pipeline panel (models come from the emulator fixture).
    await page.getByRole('link', { name: 'Pipeline' }).click();
    await page.locator('select[name="default-model"]').selectOption('claude-opus-5');
    await page.getByRole('button', { name: 'Save defaults' }).click();
    await expect(page.getByText('Defaults saved.')).toBeVisible();

    // The quick flow: pick the object, press go.
    await page.getByRole('link', { name: 'Writer' }).click();
    await expect(page.getByText(/enabled types/)).toBeVisible();
    await page.locator('select[name="batchObjectId"]').selectOption('m42');
    await page.getByRole('button', { name: 'Generate all types' }).click();
    await expect(page.getByText('Batch started')).toBeVisible();

    // One run per enabled type (the seed enables 5), each wearing its batch chip.
    await expect(page.locator('section.card', { hasText: 'm42 ·' })).toHaveCount(5, {
      timeout: 20_000,
    });
    await expect(page.getByText(/batch [a-zA-Z0-9]{6}/).first()).toBeVisible();

    // The worker finishes them all on fixture replies.
    await expect(
      page.locator('section.card', { hasText: 'm42 ·' }).locator('.status.done'),
    ).toHaveCount(5, { timeout: 120_000 });
  });
});
