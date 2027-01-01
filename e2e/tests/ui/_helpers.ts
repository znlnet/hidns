import { Page, expect } from '@playwright/test';

export const CREDENTIALS = {
  username: process.env.E2E_USERNAME || 'admin',
  password: process.env.E2E_PASSWORD || 'admin',
};

export async function gotoLogin(page: Page) {
  await page.goto('/login');
  const username = page.locator('#username');
  const password = page.locator('#password');
  const submit = page.getByRole('button', { name: '登录', exact: true });
  await expect(username).toBeVisible();
  await expect(password).toBeVisible();
  return { username, password, submit };
}
