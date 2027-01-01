import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * 设计 §788：服务端会拒绝内网/回环源站，前端应提前提示。
 * 这里验证选到源站组动作、在 target 里填内网地址时，界面上立刻出现警告。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(60_000);

test('target 填内网地址时立即提示会被服务端拒绝', async ({ page }) => {
  const dialog = await openEditor(page);
  await chooseAction(page, '预览源站组更新');
  const input = dialog.getByPlaceholder('目标源站');
  // 公网地址：不应提示
  await input.fill('8.8.8.8');
  await expect(page.getByText('这是内网 / 回环地址，服务端会拒绝该源站。')).toHaveCount(0);

  // 内网地址：应立刻提示
  await input.fill('10.0.0.5');
  await expect(page.getByText('这是内网 / 回环地址，服务端会拒绝该源站。')).toBeVisible();

  // 回退成公网后提示消失
  await input.fill('1.1.1.1');
  await expect(page.getByText('这是内网 / 回环地址，服务端会拒绝该源站。')).toHaveCount(0);
});
