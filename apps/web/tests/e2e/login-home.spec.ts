/** Logging in lands in the last played career, or the career creator if none. */
import { test, expect } from '@playwright/test';
import { uniq, skipWelcome } from './helpers';

test('test_login_goes_to_last_career_or_creator', async ({ page }) => {
  await skipWelcome(page);
  const username = `home_${uniq()}`;
  const email = `${username}@e2e.test`;
  await page.goto('/signup');
  await page.getByLabel(/usuario|username/i).fill(username);
  await page.getByLabel(/correo|email/i).fill(email);
  await page.getByLabel(/contraseña|password/i).fill('TestPassword123!');
  await page.getByRole('button', { name: /sign up|crear/i }).click();
  await expect(page).toHaveURL(/\/game/, { timeout: 15_000 });

  const login = async () => {
    await page.context().clearCookies();
    await page.goto('/login');
    await page.getByLabel(/correo|email/i).fill(email);
    await page.getByLabel(/contraseña|password/i).fill('TestPassword123!');
    await page.getByRole('button', { name: /entrar|iniciar|login/i }).click();
  };

  await login(); // no career yet → creator
  await expect(page).toHaveURL(/\/game$/, { timeout: 15_000 });

  await page.getByLabel(/tu nombre como m[áa]nager/i).fill(`Mgr ${uniq()}`);
  const first = `Home FC ${uniq()}`;
  await page.getByLabel(/nombre del club/i).fill(first);
  await page.getByLabel(/ciudad/i).fill('Villahome');
  await page.getByRole('button', { name: /comenzar carrera/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

  await login(); // has a career → straight to its dashboard
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: /avanzar semana/i })).toBeVisible();

  // A second career becomes the active one…
  await page.goto('/game');
  await page.getByLabel(/tu nombre como m[áa]nager/i).fill(`Mgr ${uniq()}`);
  await page.getByLabel(/nombre del club/i).fill(`Away FC ${uniq()}`);
  await page.getByLabel(/ciudad/i).fill('Villaway');
  await page.getByRole('button', { name: /comenzar carrera/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
  // …picking the first one in the selector really opens it…
  await page.goto('/game');
  await page.getByRole('button', { name: new RegExp(first) }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(first).first()).toBeVisible();
  // …and the next login lands there (last played).
  await login();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  await expect(page.getByText(first).first()).toBeVisible();
});
