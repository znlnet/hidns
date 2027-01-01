import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * recordId 候选源（设计 §3.3 的级联候选）：选定域名后，记录 ID 才能从下拉里选。
 * 未选域名时控件应禁用并提示缺哪个参数，而不是让人手填 ID。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(60_000);

test('未选域名时记录 ID 下拉禁用并提示缺哪个参数', async ({ page }) => {
  const dialog = await openEditor(page);
  await chooseAction(page, '更新解析记录');
  const records = dialog.getByRole('combobox', { name: /记录 ID/ });
  await expect(records).toBeDisabled();
  await expect(records).toContainText('请先填写依赖参数');
  await expect(dialog.getByText(/请先填写「域名」/)).toBeVisible();
  await expect(dialog.getByText(/选定域名后/)).toBeVisible();
});
