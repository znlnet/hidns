import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * 设计 §1153 的前端义务：域名变动触发器与记录写动作互斥。
 * 服务端保存时会 422 拒绝，但那是「配完才知道」——这里验证界面提前拦住。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(60_000);

test('「域名信息变更」触发器的动作列表里没有记录写动作', async ({ page }) => {
  const dialog = await openEditor(page, undefined, '域名信息变更');
  await dialog.getByRole('combobox', { name: '动作类型' }).click();
  await expect(page.getByRole('option', { name: '列出解析记录' })).toBeVisible();
  for (const name of ['新增解析记录', '更新解析记录', '更新源站组源站（整组替换）']) {
    await expect(page.getByRole('option', { name })).toHaveCount(0);
  }
});

test('「解析记录变更」触发器的动作列表里有记录写动作', async ({ page }) => {
  const dialog = await openEditor(page);
  await dialog.getByRole('combobox', { name: '动作类型' }).click();
  await expect(page.getByRole('option', { name: '新增解析记录' })).toBeVisible();
});

test('已选记录写动作时，「域名信息变更」触发器不可选', async ({ page }) => {
  const dialog = await openEditor(page);
  await chooseAction(page, '新增解析记录');
  await dialog.locator('#wf-trigger').click();
  await expect(page.getByRole('option', { name: '域名信息变更' })).toBeDisabled();
});
