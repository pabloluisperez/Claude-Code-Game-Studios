/**
 * Copa Comunidad E2E (ADR-038): bots fill the open cup to 7/8 (bots CLI), a
 * real manager joins and completes the draw → bracket starts → plays their own
 * quarter-final leg away at the rival's ground → back to the cup, leg done.
 * Uses dev-only arcade hooks: run against `pnpm dev`.
 */
import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import { installBot, careerToMatchday } from './helpers';

test('test_cup_join_completes_draw_and_play_own_leg', async ({ page }) => {
  test.setTimeout(420_000);
  await careerToMatchday(page, 'copa');
  await page.goto('/comunidad');
  await page.getByRole('button', { name: /hacer p[úu]blica/i }).click();
  await expect(page.locator('code.kbd')).toBeVisible();

  // A previous edition may still be running in the test DB: finish it (assistant), then
  // fill the new open cup to 7/8 with launch bots (needs bots in the DB: `bots seed`).
  execSync('npx tsx scripts/bots.ts cup-finish', { cwd: process.cwd(), env: process.env, encoding: 'utf8' });
  const out = execSync('npx tsx scripts/bots.ts cup 7', { cwd: process.cwd(), env: process.env, encoding: 'utf8' });
  expect(out).toMatch(/\(7\/8\)/);

  await page.goto('/comunidad/copa');
  await page.getByRole('button', { name: /apuntarme a la copa/i }).click();
  await expect(page.getByRole('status')).toContainText(/cuadro completo/i);
  await expect(page.getByRole('heading', { name: 'Cuartos' })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(4); // round 1 only

  await page.getByRole('button', { name: /jugar mi partido/i }).click();
  await expect(page).toHaveURL(/\/comunidad\/reto\/[0-9a-f-]+\/jugar/);
  await page.getByRole('button', { name: /a jugar/i }).click();
  await installBot(page, 8);
  await page.waitForURL(/\/comunidad\/reto\/[0-9a-f-]+\?fin=1/, { timeout: 240_000 });
  await expect(page.getByText(/copa comunidad/i)).toBeVisible();
  await page.getByRole('link', { name: /volver a la copa/i }).click();
  await expect(page.getByText(/ya jugaste tu partido|en casa de/i).first()).toBeVisible();
});
