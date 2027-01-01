import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * 完整用户旅程：在真实浏览器里建一条工作流并保存，
 * 验证 UI → API → 列表渲染 这一整条链路（此前各层都是分开测的）。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test('新建工作流并保存后，列表显示可读的动作链路', async ({ page }) => {
  const name = `e2e-ui-${Date.now()}`;
  const dialog = await openEditor(page, name);
  await chooseAction(page, '列出域名');
  await dialog.getByLabel('结果存入变量（可选）').fill('domains');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  // 列表里应出现这条工作流，并且动作列是可读名称而不是机器标识符
  await expect(page.getByText(name)).toBeVisible();
  const row = page.locator('tr', { hasText: name });
  await expect(row.getByText('列出域名')).toBeVisible();
  await expect(row.getByText('dns.domain.list')).toHaveCount(0);

  // 清理
  const cleanup = await page.request.get('/api/workflows');
  const items = (await cleanup.json()).data.items as Array<{ id: number; name: string }>;
  const created = items.find((item) => item.name === name);
  if (created) await page.request.delete(`/api/workflows/${created.id}`);
});
