import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * 记录类型必须至少选一个：全不选时工作流能保存却永远不触发，界面上看不出异常。
 * 这里验证界面上直接拦住。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(60_000);

test('一个记录类型都不选时不允许保存', async ({ page }) => {
  const name = 'e2e-rt-guard-' + Date.now();
  const dialog = await openEditor(page, name);
  await chooseAction(page, '列出域名');
  const save = dialog.getByRole('button', { name: '保存', exact: true });
  await expect(save).toBeEnabled();
  await dialog.getByRole('checkbox', { name: 'A', exact: true }).uncheck();
  const aaaa = dialog.getByRole('checkbox', { name: 'AAAA', exact: true });
  await aaaa.uncheck();
  await expect(dialog.getByText('请至少选择一种记录类型。')).toBeVisible();
  await expect(save).toBeDisabled();
  const list = await page.request.get('/api/workflows');
  expect((await list.json()).data.items.some((item: { name: string }) => item.name === name)).toBe(false);
  await aaaa.check();
  await expect(save).toBeEnabled();
});
