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
import { test, expect, type Page } from '@playwright/test';

const uniq = () => Math.random().toString(36).slice(2, 10);

type Cfg = { humanSide: 'home' | 'away'; home: { bench?: unknown[] }; away: { bench?: unknown[] }; ambience?: { crowd: number; pitch: number } };
type St = { phase: string; tick: number; config: Cfg; subs: Record<'home' | 'away', string[]>; tactics: Record<'home' | 'away', { formation: string; mentality: string }> };

async function arcadeState(page: Page): Promise<St | null> {
  return page.evaluate(() => {
    const f = (window as unknown as { __arcadeState?: () => unknown }).__arcadeState;
    if (!f) return null;
    const s = f() as St;
    return { phase: s.phase, tick: s.tick, config: { humanSide: s.config.humanSide, home: { bench: s.config.home.bench }, away: { bench: s.config.away.bench }, ambience: s.config.ambience }, subs: s.subs, tactics: s.tactics };
  });
}

/** Naive in-page bot: run at goal, shoot in range, chase the ball otherwise. */
async function installBot(page: Page, speed: number): Promise<void> {
  await page.evaluate((sp) => {
    const IN = { UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, PASS: 16, SHOOT: 32, SPRINT: 64 };
    type P = { id: string; x: number; y: number; side: string };
    type S = { tick: number; half: number; controlledId: string | null; players: P[]; ball: { x: number; y: number; owner: string | null }; restart: { takerId: string } | null; config: { humanSide: string } };
    (window as unknown as { __arcadeSpeed: number }).__arcadeSpeed = sp;
    (window as unknown as { __arcadeBot: (s: S) => number }).__arcadeBot = (s: S) => {
      const me = s.players.find((p) => p.id === s.controlledId);
      if (!me) return 0;
      const dir = (s.half === 1) === (s.config.humanSide === 'home') ? 1 : -1;
      const gx = dir > 0 ? 105 : 0;
      const mv = (tx: number, ty: number) => {
        let m = 0;
        if (tx - me.x > 0.5) m |= IN.RIGHT;
        if (tx - me.x < -0.5) m |= IN.LEFT;
        if (ty - me.y > 0.5) m |= IN.DOWN;
        if (ty - me.y < -0.5) m |= IN.UP;
        return m;
      };
      if (s.restart) return s.restart.takerId === me.id && s.tick % 40 < 4 ? IN.PASS | mv(gx, 34) : 0;
      if (s.ball.owner === me.id) return Math.hypot(gx - me.x, 34 - me.y) < 22 && s.tick % 30 < 16 ? mv(gx, 34) | IN.SHOOT : mv(gx, 34) | IN.SPRINT;
      return mv(s.ball.x, s.ball.y) | IN.SPRINT;
    };
  }, speed);
}

async function careerToMatchday(page: Page): Promise<void> {
  const username = `arcade_${uniq()}`;
  await page.goto('/signup');
  await page.getByLabel(/username/i).fill(username);
  await page.getByLabel(/email/i).fill(`${username}@e2e.test`);
  await page.getByLabel(/password/i).fill('TestPassword123!');
  await page.getByRole('button', { name: /sign up|crear/i }).click();
  await expect(page).toHaveURL(/\/(dashboard|game|$)/, { timeout: 15_000 });
  await page.goto('/game');
  await page.getByLabel(/tu nombre como m[áa]nager/i).fill(`Mgr ${uniq()}`);
  await page.getByLabel(/nombre del club/i).fill(`Arcade FC ${uniq()}`);
  await page.getByLabel(/ciudad/i).fill('Villarcade');
  await page.getByRole('button', { name: /comenzar carrera/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

  // ── Advance to the user's matchday fixture ─────────────────────
  const goMatch = page.getByRole('link', { name: /ir al partido/i });
  const btn = (re: RegExp) => page.getByRole('button', { name: re }).first();
  const done = btn(/volver al dashboard/i);
  const toMatchDay = btn(/avanzar a d[íi]a de partido/i);
  const resume = btn(/reanudar/i);
  const skip = btn(/avanzar a fin de semana/i);
  for (let i = 0; i < 6 && !(await goMatch.isVisible()); i++) {
    await btn(/avanzar semana/i).click();
    // Walk through the week modal: auto-pauses for news, skip-to-weekend, end panel.
    for (let k = 0; k < 40; k++) {
      await expect(done.or(toMatchDay).or(resume).or(skip)).toBeVisible({ timeout: 90_000 });
      if (await done.isVisible()) { await done.click(); break; }
      if (await toMatchDay.isVisible()) await toMatchDay.click();
      else if (await skip.isVisible()) await skip.click();
      else if (await resume.isVisible()) await resume.click();
      await page.waitForTimeout(500);
    }
    await page.waitForLoadState('networkidle');
  }
  await page.getByRole('link', { name: /ir al partido/i }).click();
  await expect(page.getByRole('heading', { name: /jugarlo t[úu]/i })).toBeVisible({ timeout: 15_000 });
}

test.describe('Arcade match', () => {
  test('matchday fixture: arcade with subs + tactics, server-replayed and re-watchable', async ({ page }) => {
    test.setTimeout(300_000);
    await careerToMatchday(page);

    // ── Mode choice → arcade, Fácil, 4 minutes ─────────────────────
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
