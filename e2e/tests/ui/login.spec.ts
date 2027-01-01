import { test, expect } from '@playwright/test';
import { CREDENTIALS, gotoLogin } from './_helpers';

// 登录页使用独立匿名会话，避免用全局登录态绕过登录表单。
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('登录', () => {
  test('窄屏首页直接登录，可切换密码显示，已安装时不能回到安装表单', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    await expect(page.locator('#username')).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
    await expect(page.getByText(/把散落在各家的|交流群|核心能力/)).toHaveCount(0);
    await page.locator('#password').fill('visibility-check');
    await page.getByRole('button', { name: '显示密码' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: '隐藏密码' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'password');
    await expect(page.locator('#password')).toHaveValue('visibility-check');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.goto('/setup');
    await expect(page.locator('#username')).toBeVisible();
    await expect(page.locator('#admin-username')).toHaveCount(0);
  });

  test('同时展示用户名和密码输入框', async ({ page }) => {
    const form = await gotoLogin(page);
    await expect(page).toHaveTitle(/HiDNS/i);
    await expect(form.password).toHaveAttribute('type', 'password');
    await expect(form.submit).toBeVisible();
  });

  test('拒绝空凭据', async ({ page }) => {
    const form = await gotoLogin(page);
    await form.submit.click();
    await expect(form.username).toHaveAttribute('aria-invalid', 'true');
    await expect(form.password).toHaveAttribute('aria-invalid', 'true');
  });

  test('只填用户名时提示缺少密码', async ({ page }) => {
    const form = await gotoLogin(page);
    await form.username.fill(CREDENTIALS.username);
    await form.submit.click();
    await expect(form.password).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('密码错误时拒绝会话并留在登录页', async ({ page }) => {
    const form = await gotoLogin(page);
    await form.username.fill(CREDENTIALS.username);
    await form.password.fill('definitely-not-the-password');
    const response = page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
    await form.submit.click();
    expect((await response).status()).toBe(401);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  });

  test('正确凭据可登录并取得当前会话', async ({ page }) => {
    const form = await gotoLogin(page);
    await form.username.fill(CREDENTIALS.username);
    await form.password.fill(CREDENTIALS.password);
    await form.submit.click();
    await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible({ timeout: 15000 });
    const me = await page.request.get('/api/auth/me');
    expect(me.status()).toBe(200);
    expect((await me.json()).data.username).toBe(CREDENTIALS.username);
  });
});
