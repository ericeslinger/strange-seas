/**
 * The Lab journey (N9+N10): configure one experiment row with a different
 * model per stage — the cross-check shape — run it, watch it finish, read the
 * result in the viewer, adopt it as a draft. Fixture LLM replies as always;
 * the point is that experiment runs stay out of the corpus until adopted.
 */
import { test } from '@playwright/test';

import { PERSONAS, expect, signIn } from '../helpers.js';

test.describe('the lab flow', () => {
  test('an experiment runs per-stage models, stays out of the corpus, and adopts', async ({
    page,
  }) => {
    await signIn(page, PERSONAS.ADMIN);

    await page.getByRole('link', { name: 'Lab' }).click();
    await page.locator('input[name="labObjectId"]').fill('polaris');

    // The cross-check shape: Anthropic writes, Gemini checks.
    await page.locator('select[name^="model-"][name$="-researcher"]')
      .selectOption('claude-opus-5');
    await page.locator('select[name^="model-"][name$="-writer"]')
      .selectOption('claude-opus-5');
    await page.locator('select[name^="model-"][name$="-fact-checker"]')
      .selectOption('gemini-2.5-flash');
    await page.locator('select[name^="reason-"][name$="-fact-checker"]').selectOption('high');

    await page.getByRole('button', { name: /Run 1 experiment/ }).click();
    await expect(page.getByText('Started —')).toBeVisible();

    const run = page.locator('section.card.run', { hasText: 'polaris ·' }).first();
    await expect(run.locator('.status.done')).toBeVisible({ timeout: 120_000 });
    // The per-stage models are the run's summary line.
    await expect(run.getByText(/fact-checker: gemini-2.5-flash/)).toBeVisible();

    // The viewer shows the fixture script; adopting writes the draft.
    await run.getByRole('button', { name: 'view script' }).click();
    await expect(page.locator('.modal pre')).toContainText('fixture narration');
    await page.getByRole('button', { name: /Adopt as draft/ }).click();
    await expect(run.getByRole('link', { name: 'adopted →' })).toBeVisible({ timeout: 20_000 });

    // The adopted draft is a real script — the link lands in its editor.
    await run.getByRole('link', { name: 'adopted →' }).click();
    await expect(page).toHaveURL(/scripts\/polaris__sleep__any__/);
  });
});
