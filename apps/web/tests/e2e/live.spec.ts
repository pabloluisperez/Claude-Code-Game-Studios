/**
 * Live 1v1 E2E (ADR-036): two real careers in two browsers.
 * Room by link/code → guest accepts → both jump in → lockstep match over the
 * /live socket, each side bot-driven → the guest drops mid-match and rejoins
 * (fast-forward resume) → both screens end on the SAME score as the server
 * → replay available.
 *
 * Uses dev-only arcade hooks: run against `pnpm dev` + the API on :3001.
 */
import { test, expect, type Page } from '@playwright/test';
import { arcadeState, installBot, careerToMatchday } from './helpers';

const tick = async (p: Page) => (await arcadeState(p))?.tick ?? 0;

test('test_live_1v1_lockstep_match_with_rejoin_ends_with_same_score', async ({ browser }) => {
  test.setTimeout(480_000);
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await careerToMatchday(a, 'local');
  await careerToMatchday(b, 'visita');

  // ── Host opens a room ────────────────────────────────────────────
  await a.goto('/comunidad');
  await a.getByRole('button', { name: /crear sala/i }).click();
  await expect(a).toHaveURL(/\/directo\/[0-9a-f-]{36}$/);
  const code = (await a.locator('code.kbd').textContent())!.trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  // ── Guest joins by code and accepts ─────────────────────────────
  await b.goto(`/directo?codigo=${code}`);
  await expect(b).toHaveURL(a.url());
  await b.getByRole('button', { name: /aceptar el amistoso/i }).click();
  await expect(b.getByRole('button', { name: /saltar al campo/i })).toBeVisible();
  await expect(a.getByRole('button', { name: /saltar al campo/i })).toBeVisible({ timeout: 10_000 }); // host's lobby polls

  // ── Both jump in; lockstep play with bots ───────────────────────
  await a.getByRole('button', { name: /saltar al campo/i }).click();
  await expect(a.getByText(/esperando a que tu rival/i)).toBeVisible();
  await b.getByRole('button', { name: /saltar al campo/i }).click();
  await expect.poll(() => tick(a), { timeout: 20_000 }).toBeGreaterThan(30);
  await expect.poll(() => tick(b), { timeout: 20_000 }).toBeGreaterThan(30);
  const cfgA = await a.evaluate(() => (window as unknown as { __arcadeState: () => { config: { humanSide: string } } }).__arcadeState().config.humanSide);
  expect(cfgA).toBe('both');
  await installBot(a, 4);
  await installBot(b, 4);

  // Lockstep: neither client can get ahead of the other by more than the delay window.
  await expect.poll(() => tick(a), { timeout: 60_000 }).toBeGreaterThan(1500);
  const [ta, tb] = [await tick(a), await tick(b)];
  expect(Math.abs(ta - tb)).toBeLessThan(400);

  // ── Pause: A pauses (both freeze), makes a sub (applied on both), resumes ─
  type W = { __arcadeState: () => { subs: { home: string[] } } };
  const subsHome = (p: Page) => p.evaluate(() => (window as unknown as W).__arcadeState().subs.home.length);
  await a.getByRole('button', { name: /^pausa/i }).click();
  await expect(a.getByRole('heading', { name: 'Pausa', exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(b.getByRole('heading', { name: /pausa del rival/i })).toBeVisible({ timeout: 10_000 });
  await a.waitForTimeout(700); // let both reach the server's last frame
  const frozenA = await tick(a);
  await a.waitForTimeout(1500);
  expect(await tick(a)).toBe(frozenA);
  expect(await tick(b)).toBe(frozenA);
  await a.getByRole('button', { name: /^cambios/i }).click();
  await a.getByRole('list', { name: 'En el campo' }).getByRole('button').nth(9).click();
  await a.getByRole('list', { name: 'Banquillo' }).getByRole('button').first().click();
  await a.getByRole('button', { name: /confirmar cambio/i }).click();
  await expect.poll(() => subsHome(a), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => subsHome(b), { timeout: 10_000 }).toBe(1);
  await a.getByRole('button', { name: /volver/i }).click();
  await a.getByRole('button', { name: /reanudar/i }).click();
  await expect(b.getByRole('heading', { name: /pausa del rival/i })).toBeHidden({ timeout: 10_000 });
  await expect.poll(() => tick(a), { timeout: 20_000 }).toBeGreaterThan(frozenA + 120);
  await expect.poll(() => tick(b), { timeout: 20_000 }).toBeGreaterThan(frozenA + 120);
  await expect(a.getByRole('button', { name: /pausa \(te quedan 1\)/i })).toBeVisible();

  // ── Guest drops and rejoins: resumes by fast-forwarding ─────────
  await b.reload();
  await expect(a.getByText(/el rival se ha desconectado/i)).toBeVisible({ timeout: 10_000 });
  await b.getByRole('button', { name: /saltar al campo/i }).click();
  await expect.poll(() => tick(b), { timeout: 20_000 }).toBeGreaterThan(ta);
  await installBot(b, 4);
  await expect(a.getByText(/el rival se ha desconectado/i)).toBeHidden({ timeout: 10_000 });

  // ── No desync: identical state fingerprints at every common checkpoint ─
  await expect.poll(() => tick(b), { timeout: 60_000 }).toBeGreaterThan(ta + 1500);
  const trace = (p: Page) => p.evaluate(() => (window as unknown as { __liveTrace?: Record<number, string> }).__liveTrace ?? {});
  const [trA, trB] = [await trace(a), await trace(b)];
  const common = Object.keys(trA).filter((k) => k in trB);
  expect(common.length).toBeGreaterThan(3);
  for (const k of common) expect(trB[Number(k)], `tick ${k}`).toBe(trA[Number(k)]);

  // ── Full time: both screens show the server's result ────────────
  const resultRe = /^(¡Victoria!|Derrota|Empate)/;
  await expect(a.locator('p.text-xl', { hasText: resultRe })).toBeVisible({ timeout: 300_000 });
  await expect(b.locator('p.text-xl', { hasText: resultRe })).toBeVisible({ timeout: 30_000 });
  const scoreA = (await a.locator('.font-mono.text-3xl').textContent())!.replace(/\s+/g, '');
  const scoreB = (await b.locator('.font-mono.text-3xl').textContent())!.replace(/\s+/g, '');
  expect(scoreA).toMatch(/^\d+–\d+$/);
  expect(scoreB).toBe(scoreA);
  // Outcomes are mirror images (or both a draw).
  const oa = await a.locator('p.text-xl').textContent();
  const ob = await b.locator('p.text-xl').textContent();
  if (oa?.startsWith('Empate')) expect(ob).toMatch(/^Empate/);
  else expect(new Set([oa?.split(' ')[0], ob?.split(' ')[0]])).toEqual(new Set(['¡Victoria!', 'Derrota']));

  // ── Replay of both logs ──────────────────────────────────────────
  await a.getByRole('button', { name: /ver repetici[óo]n/i }).click();
  await expect(a.locator('canvas')).toBeVisible({ timeout: 15_000 });

  // ── Rematch: A asks, B sees the invite on the result screen and accepts ─
  const oldUrl = a.url();
  await a.getByRole('button', { name: /pedir la revancha/i }).click();
  await expect(a).not.toHaveURL(oldUrl, { timeout: 15_000 });
  await expect(a.getByText(/esperando a que entre/i)).toBeVisible();
  const invite = b.getByRole('link', { name: /tu rival pide la revancha/i });
  await expect(invite).toBeVisible({ timeout: 15_000 });
  await invite.click();
  await expect(b).toHaveURL(a.url());
  await b.getByRole('button', { name: /aceptar el amistoso/i }).click();
  await expect(a.getByRole('button', { name: /saltar al campo/i })).toBeVisible({ timeout: 15_000 });

  await ctxA.close();
  await ctxB.close();
});
