/**
 * Quick match ("Buscar rival") + ELO season header.
 * Two real careers press "Buscar rival": the first opens a quick room, the
 * second lands in it; both see the kick-off button. /ranking shows the season.
 */
import { test, expect } from '@playwright/test';
import { careerToMatchday } from './helpers';

test('test_quick_match_pairs_two_managers_and_ranking_shows_season', async ({ browser }) => {
  test.setTimeout(240_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await careerToMatchday(a, 'rapido');
  await careerToMatchday(b, 'veloz');

  await a.goto('/comunidad');
  await a.getByRole('button', { name: /buscar rival/i }).click();
  await expect(a).toHaveURL(/\/directo\/[0-9a-f-]+$/);
  await expect(a.getByText(/buscando rival/i)).toBeVisible();

  await b.goto('/comunidad');
  await expect(b.getByText(/manager(s)? buscando rival/i)).toBeVisible();
  await b.getByRole('button', { name: /buscar rival/i }).click();
  await expect(b).toHaveURL(a.url());
  await expect(b.getByRole('button', { name: /saltar al campo/i })).toBeVisible({ timeout: 15_000 });
  await expect(a.getByRole('button', { name: /saltar al campo/i })).toBeVisible({ timeout: 15_000 });

  await a.goto('/ranking');
  await expect(a.getByTestId('season-header')).toContainText(/Temporada \d+ · termina/);

  await ctxA.close();
  await ctxB.close();
});
