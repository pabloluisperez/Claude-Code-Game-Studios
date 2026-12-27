/**
 * Shared E2E helpers: new career advanced to its first matchday, and the
 * naive in-page arcade bot (dev-only hooks window.__arcadeBot/__arcadeSpeed).
 */
import { expect, type Page } from '@playwright/test';

export const uniq = () => Math.random().toString(36).slice(2, 10);

type Cfg = { humanSide: 'home' | 'away'; home: { bench?: unknown[] }; away: { bench?: unknown[] }; ambience?: { crowd: number; pitch: number } };
type St = { phase: string; tick: number; config: Cfg; subs: Record<'home' | 'away', string[]>; tactics: Record<'home' | 'away', { formation: string; mentality: string }> };

export async function arcadeState(page: Page): Promise<St | null> {
  return page.evaluate(() => {
    const f = (window as unknown as { __arcadeState?: () => unknown }).__arcadeState;
    if (!f) return null;
    const s = f() as St;
    return { phase: s.phase, tick: s.tick, config: { humanSide: s.config.humanSide, home: { bench: s.config.home.bench }, away: { bench: s.config.away.bench }, ambience: s.config.ambience }, subs: s.subs, tactics: s.tactics };
  });
}

/** Naive in-page bot: run at goal, shoot in range, chase the ball otherwise. */
export async function installBot(page: Page, speed: number): Promise<void> {
  await page.evaluate((sp) => {
    const IN = { UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, PASS: 16, SHOOT: 32, SPRINT: 64 };
    type P = { id: string; x: number; y: number; side: string };
    type S = { tick: number; half: number; ctl: Record<'home' | 'away', { id: string | null }>; players: P[]; ball: { x: number; y: number; owner: string | null }; restart: { takerId: string } | null; config: { humanSide: string } };
    (window as unknown as { __arcadeSpeed: number }).__arcadeSpeed = sp;
    (window as unknown as { __arcadeBot: (s: S, side?: 'home' | 'away') => number }).__arcadeBot = (s: S, side?: 'home' | 'away') => {
      const mySide = side ?? (s.config.humanSide === 'away' ? 'away' : 'home');
      const me = s.players.find((p) => p.id === s.ctl[mySide].id);
      if (!me) return 0;
      const dir = (s.half === 1) === (mySide === 'home') ? 1 : -1;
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

/** Pre-dismiss the first-visit welcome dialog (covered by mobile.spec). */
export async function skipWelcome(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('tsm-welcome-seen', '1'));
}

export async function careerToMatchday(page: Page, prefix = 'arcade'): Promise<string> {
  await skipWelcome(page);
  const username = `${prefix}_${uniq()}`;
  await page.goto('/signup');
  await page.getByLabel(/usuario|username/i).fill(username);
  await page.getByLabel(/correo|email/i).fill(`${username}@e2e.test`);
  await page.getByLabel(/contraseña|password/i).fill('TestPassword123!');
  await page.getByRole('button', { name: /sign up|crear/i }).click();
  await expect(page).toHaveURL(/\/(dashboard|game|$)/, { timeout: 15_000 });
  await page.goto('/game');
  await page.getByLabel(/tu nombre como m[áa]nager/i).fill(`Mgr ${uniq()}`);
  await page.getByLabel(/nombre del club/i).fill(`Arcade FC ${uniq()}`);
  await page.getByLabel(/ciudad/i).fill('Villarcade');
  await page.getByRole('button', { name: /comenzar carrera/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

  // ── Advance to the user's matchday fixture ─────────────────────
  const goMatch = page.getByTestId('match-of-the-day');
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
    // The modal stays up as a cover until the post-advance navigation lands;
    // checking the dashboard before that re-clicks "Avanzar" (double advance).
    await expect(page.locator('.advance-modal')).toBeHidden({ timeout: 90_000 });
    await page.waitForLoadState('networkidle');
  }
  // Today's fixture is shown big on the dashboard with the play/manage choice.
  await expect(goMatch.getByRole('heading', { name: /jugarlo t[úu]/i })).toBeVisible({ timeout: 15_000 });
  return username;
}
