/**
 * Mobile shell (iPhone-size viewport): no empty horizontal scroll on the main
 * pages, the side menu opens and closes (✕, backdrop, after a link), and a new
 * manager gets the welcome guide + "Primeros pasos" checklist.
 */
import { test, expect, devices } from '@playwright/test';

test.use({ ...devices['iPhone 13'], browserName: 'chromium' });

test('test_mobile_menu_closes_no_horizontal_scroll_and_onboarding', async ({ page }) => {
  test.setTimeout(180_000);
  const u = `mob_${Date.now().toString(36)}`;
  await page.goto('/signup');
  await page.getByLabel(/usuario/i).fill(u);
  await page.getByLabel(/correo/i).fill(`${u}@e2e.test`);
  await page.getByLabel(/contraseña/i).fill('TestPassword123!');
  await page.getByRole('button', { name: /crear/i }).click();
  await page.waitForURL(/dashboard|game/);
  await page.goto('/game');
  await page.getByLabel(/tu nombre como m[áa]nager/i).fill('Mgr Movil');
  await page.getByLabel(/nombre del club/i).fill(`Movil FC ${u.slice(-4)}`);
  await page.getByLabel(/ciudad/i).fill('Movilandia');
  await page.getByRole('button', { name: /comenzar carrera/i }).click();
  await page.waitForURL(/dashboard/);

  // ── Onboarding: welcome dialog, then the checklist ──
  await expect(page.getByRole('dialog', { name: /bienvenido/i })).toBeVisible();
  await page.getByRole('button', { name: /vamos/i }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const onb = page.getByTestId('onboarding');
  await expect(onb).toContainText('Primeros pasos');
  await expect(onb).toContainText('0/7');
  await expect(onb).toContainText('Elige tu once');

  // ── Menu: open → ✕ closes; open → backdrop closes; open → link closes ──
  const toggle = page.getByRole('button', { name: /toggle sidebar/i });
  const aside = page.locator('aside');
  const inView = async () => (await aside.boundingBox())!.x >= 0;
  await toggle.click();
  await expect.poll(inView).toBe(true);
  await aside.getByRole('button', { name: /cerrar menú/i }).click();
  await expect.poll(inView).toBe(false);
  await toggle.click();
  await page.mouse.click(370, 400); // backdrop, right of the 256px drawer
  await expect.poll(inView).toBe(false);
  await toggle.click();
  await aside.getByRole('link', { name: /comunidad/i }).click();
  await page.waitForURL(/comunidad/);
  await expect.poll(inView).toBe(false);

  // ── No page wider than the screen ──
  for (const p of ['/dashboard', '/squad', '/lineup', '/league', '/finance', '/stadium', '/comunidad', '/ranking', '/directo', '/scouting', '/calendar', '/inbox', '/city', '/staff', '/manager', '/matches']) {
    await page.goto(p);
    const [w, sw] = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    expect(sw, `${p} scrollWidth`).toBeLessThanOrEqual(w);
  }

  // Guide reopens from the menu.
  await page.goto('/dashboard?guia=1');
  await expect(page.getByRole('dialog', { name: /bienvenido/i })).toBeVisible();
});
