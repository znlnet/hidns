import { expect, type Page } from '@playwright/test';

export async function openEditor(page: Page, name?: string, trigger = '解析记录变更') {
  await page.goto('/dash/workflows');
  await page.getByRole('button', { name: '新增工作流' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '新增工作流' })).toBeVisible();
  if (name) await dialog.locator('#wf-name').fill(name);
  await dialog.locator('#wf-trigger').click();
  await page.getByRole('option', { name: trigger, exact: true }).click();
  await expect(dialog.locator('#wf-trigger')).toContainText(trigger);
  return dialog;
}

export async function chooseAction(page: Page, action: string) {
  await page.getByRole('combobox', { name: '动作类型' }).click();
  await page.getByRole('option', { name: action, exact: true }).click();
}

export async function openRun(page: Page, name: string) {
  const row = page.locator('tr', { hasText: name });
  await row.getByRole('button', { name: '运行', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const domains = dialog.getByLabel('选择已有域名');
  const domain = domains.locator('option', { hasText: 'test-example.com' });
  await expect(domain).toHaveText(/test-example\.com.*#\d+/);
  await domains.selectOption({ label: (await domain.innerText()).trim() });
  await expect(dialog.locator('#run-domain')).toHaveValue('test-example.com');
  await dialog.locator('#run-name').fill('www');
  await dialog.locator('#run-type').fill('A');
  await dialog.locator('#run-value').fill('1.2.3.4');
  return dialog;
}
