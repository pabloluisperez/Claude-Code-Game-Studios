/**
 * Arcade match E2E (ADR-034): a matchday fixture played in arcade mode end to
 * end against the real stack — mode choice → play (bot-driven input through
 * the real engine loop) → pause-menu substitution + tactic change → server
 * replay of input log + commands → result persisted → 2D replay re-applies
 * the substitution. Also checks the bench and stadium ambience reached the
 * client config.
 *
 * Uses dev-only hooks (window.__arcadeBot / __arcadeSpeed / __arcadeState),
 * so it must run against `pnpm dev`, not a production build.
 *
 * Story: ARCADE-006
 */
import { test, expect } from '@playwright/test';
import { arcadeState, installBot, careerToMatchday } from './helpers';

test.describe('Arcade match', () => {
  test('matchday fixture: arcade with subs + tactics, server-replayed and re-watchable', async ({ page }) => {
    test.setTimeout(300_000);
    await careerToMatchday(page);

    // ── Future fixtures are previews only: no playing ahead of the calendar ─
    await page.goto('/calendar');
    const hrefs = await page.locator('a[href^="/match/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    const future = hrefs[hrefs.length - 1]!;
    await page.goto(future);
    await expect(page.getByTestId('match-not-yet')).toBeVisible();
    await expect(page.getByRole('heading', { name: /jugarlo t[úu]/i })).toHaveCount(0);
    await page.goto(`${future}/play?dif=facil&min=4`);
    await expect(page).toHaveURL(new RegExp(`${future}$`));
    await expect(page.getByTestId('match-not-yet')).toBeVisible();
    await page.goto('/dashboard');
    await expect(page.getByTestId('match-of-the-day')).toBeVisible();

    // ── Mode choice (on the dashboard) → arcade, Fácil, 4 minutes ──
    await page.locator('select[name="dif"]').selectOption('facil');
    await page.locator('select[name="min"]').selectOption('4');
    await page.getByRole('button', { name: /jugar partido/i }).click();
    await expect(page).toHaveURL(/\/play/, { timeout: 15_000 });
    await page.getByRole('button', { name: /a jugar/i }).click();

    // Config reaching the client: real bench + venue ambience.
    await expect.poll(async () => (await arcadeState(page))?.tick ?? 0).toBeGreaterThan(0);
    const st0 = (await arcadeState(page))!;
    const side = st0.config.humanSide;
    expect((st0.config[side].bench ?? []).length).toBeGreaterThan(0);
    expect(st0.config.ambience?.crowd).toBeGreaterThanOrEqual(0);
    expect(st0.config.ambience?.pitch).toBeGreaterThanOrEqual(0);

    // ── Pause menu: one substitution + formation/mentality change ──
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^cambios/i }).click();
    await page.getByRole('list', { name: 'En el campo' }).getByRole('button').nth(9).click();
    await page.getByRole('list', { name: 'Banquillo' }).getByRole('button').first().click();
    await page.getByRole('button', { name: /confirmar cambio/i }).click();
    await expect(page.getByText(/cambios hechos/i)).toBeVisible();
    await page.getByRole('button', { name: /volver/i }).click();
    await page.getByRole('button', { name: /t[áa]ctica/i }).click();
    await page.getByRole('button', { name: '4-3-3' }).click();
    await page.getByRole('button', { name: 'Ofensiva' }).click();
    await page.getByRole('button', { name: /volver/i }).click();
    const st1 = (await arcadeState(page))!;
    expect(st1.subs[side]).toHaveLength(1);
    expect(st1.tactics[side]).toEqual({ formation: '4-3-3', mentality: 'attacking' });
    await page.getByRole('button', { name: /continuar/i }).click();

    // ── Play it out fast with the bot; the server replays + persists ─
    await installBot(page, 8);
    await page.waitForURL(/\/match\/[^/]+\?.*done=1/, { timeout: 240_000 });
    await expect(page.getByText(/visionado 2d/i)).toBeVisible({ timeout: 15_000 });

    // ── Re-watch: the replay re-applies the logged substitution ─────
    await page.getByRole('link', { name: /ver repetici[óo]n/i }).click();
    await expect(page).toHaveURL(/\/watch/);
    await page.evaluate(() => { (window as unknown as { __arcadeSpeed: number }).__arcadeSpeed = 8; });
    await expect.poll(async () => (await arcadeState(page))?.subs[side]?.length ?? 0, { timeout: 30_000 }).toBe(1);
  });

  test('phone landscape: play page goes fullscreen with touch controls and a usable pause menu', async ({ browser }) => {
    test.setTimeout(240_000);
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    await careerToMatchday(page);
    await page.getByRole('button', { name: /jugar partido/i }).click();
    await expect(page).toHaveURL(/\/play/, { timeout: 15_000 });
    // Phone intro shows only the touch help.
    await expect(page.getByText(/joystick/i).first()).toBeVisible();
    await expect(page.getByText(/^teclado$/i)).toHaveCount(0);
    await page.getByRole('button', { name: /a jugar/i }).click();
    // The canvas fills the whole viewport (immersive), touch buttons on top.
    await expect.poll(async () => page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return 0;
      const r = c.getBoundingClientRect();
      return Math.round((r.width * r.height) / (window.innerWidth * window.innerHeight) * 100);
    })).toBeGreaterThanOrEqual(95);
    for (const name of ['Pasar', 'Tirar', 'Sprint']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    // Pause → subs panel fits/scrolls on a phone.
    await page.getByRole('button', { name: 'Pausa' }).click();
    await page.getByRole('button', { name: /^cambios/i }).click();
    await expect(page.getByRole('list', { name: 'Banquillo' })).toBeVisible();
    await page.getByRole('list', { name: 'Banquillo' }).getByRole('button').last().scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: /confirmar cambio/i })).toBeVisible();
    await ctx.close();
  });
});
