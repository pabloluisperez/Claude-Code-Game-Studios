/**
 * Async multiplayer E2E (ADR-035) with two real careers:
 * public profile + share code → visit → daily fan visit (reward + once/day)
 * → challenge gated on being public → ghost challenge played AWAY by the bot,
 * server-replayed, ELO applied → replay → daily per-rival limit → the
 * defender sees "Te retó" with a return-challenge link.
 *
 * Uses dev-only arcade hooks: run against `pnpm dev`.
 */
import { test, expect } from '@playwright/test';
import { arcadeState, installBot, careerToMatchday } from './helpers';

test('test_community_visit_fan_and_ghost_challenge_flow', async ({ browser }) => {
  test.setTimeout(480_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();

  // ── A: career, make it public, read the share code ─────────────
  await careerToMatchday(a, 'defensor');
  await a.goto('/comunidad');
  await a.getByRole('button', { name: /hacer p[úu]blica/i }).click();
  const codeEl = a.locator('code.kbd');
  await expect(codeEl).toBeVisible();
  const code = (await codeEl.textContent())!.trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  // ── B: visit A, become a fan (rewarded), only once per day ─────
  await careerToMatchday(b, 'retador');
  await b.goto(`/comunidad/${code}`);
  const fansStat = b.locator('.stat', { hasText: /aficionados online/i }).locator('.stat-value');
  await expect(fansStat).toHaveText('0');
  await b.getByRole('button', { name: /hacerme aficionado/i }).click();
  await expect(b.getByRole('status')).toContainText('1.000 €');
  await expect(fansStat).toHaveText('1');
  await expect(b.getByText(/ya has venido hoy/i)).toBeVisible();
  await b.goto('/comunidad');
  await expect(b.getByText(/visitado hoy/i)).toBeVisible();

  // ── Challenge needs a public career ────────────────────────────
  await b.goto(`/comunidad/${code}`);
  await expect(b.getByRole('button', { name: /retar!/i })).toBeDisabled();
  await expect(b.getByText(/haz p[úu]blica/i)).toBeVisible();
  await b.goto('/comunidad');
  await b.getByRole('button', { name: /hacer p[úu]blica/i }).click();
  await expect(b.locator('code.kbd')).toBeVisible();

  // ── Ghost challenge: B plays AWAY at A's ground ────────────────
  await b.goto(`/comunidad/${code}`);
  await b.getByRole('button', { name: /retar!/i }).click();
  await expect(b).toHaveURL(/\/comunidad\/reto\/[0-9a-f-]+\/jugar/, { timeout: 20_000 });
  const challengeUrl = b.url().replace(/\/jugar$/, '');
  await b.getByRole('button', { name: /a jugar/i }).click();
  await expect.poll(async () => (await arcadeState(b))?.tick ?? 0).toBeGreaterThan(0);
  const st = (await arcadeState(b))!;
  expect(st.config.humanSide).toBe('away');
  expect(st.config.ambience?.crowd).toBeGreaterThan(0);
  await installBot(b, 8);
  await b.waitForURL(/\/comunidad\/reto\/[0-9a-f-]+\?fin=1/, { timeout: 300_000 });
  await expect(b.getByText(/^ELO [+-]?\d+$/)).toBeVisible();
  await b.getByRole('button', { name: /ver repetici[óo]n/i }).click();
  await expect(b.locator('canvas')).toBeVisible({ timeout: 15_000 });

  // ── Reloading the play page of a finished challenge goes to the result ─
  await b.goto(`${challengeUrl}/jugar`);
  await expect(b).toHaveURL(challengeUrl);

  // ── One challenge per rival per day ────────────────────────────
  await b.goto(`/comunidad/${code}`);
  await b.getByRole('button', { name: /retar!/i }).click();
  await expect(b.getByRole('alert')).toContainText(/ya has retado hoy/i);
  // Head-to-head card: the challenge just played, from B's perspective.
  await expect(b.getByRole('heading', { name: /cara a cara/i })).toBeVisible();
  await expect(b.getByTestId('h2h-summary')).toContainText('en 1 partido');

  // ── A gets a nav badge, then sees the challenge (tagged new) and can return it ──
  await a.goto('/dashboard');
  await expect(a.getByRole('link', { name: /comunidad/i }).locator('.badge')).toHaveText('1');
  await a.goto('/comunidad');
  await expect(a.getByText(/te retó/i)).toBeVisible();
  await expect(a.getByText('Nuevo', { exact: true })).toBeVisible();
  await expect(a.getByRole('link', { name: /devolver/i })).toBeVisible();
  await expect(a.locator('table').getByText(/\d{3,4}/).first()).toBeVisible();
  await a.goto('/dashboard');
  await expect(a.getByRole('link', { name: /comunidad/i }).locator('.badge')).toHaveCount(0);

  await ctxA.close();
  await ctxB.close();
});
