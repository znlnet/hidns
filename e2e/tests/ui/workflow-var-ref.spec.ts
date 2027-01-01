import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * plan → replace 链路的关键一环：前一步「保存结果到变量」后，
 * 后面步骤的「使用事件字段」下拉里必须能选到这个变量。
 * 这条链路此前只在映射层面有单测，没在浏览器里验证过。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(90_000);

test('前一步存的变量会出现在后续步骤的引用下拉里', async ({ page }) => {
  const name = `e2e-var-${Date.now()}`;
  const dialog = await openEditor(page, name);
  await chooseAction(page, '列出域名');
  await dialog.getByLabel('结果存入变量（可选）').fill('domains');
  await dialog.getByRole('button', { name: '添加动作' }).click();
  await chooseAction(page, '发送通知');
  const reference = dialog.getByLabel('消息内容引用');
  await expect(reference.locator('option', { hasText: '变量 domains' })).toHaveCount(1);
  await reference.selectOption('vars.domains');
  await expect(dialog.getByText('引用 vars.domains')).toBeVisible();
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.locator('tr', { hasText: name })).toBeVisible();

  try {
    // 落库的 DSL 应该是一条 assign 引用一条 vars.* 的 ref
    const list = await page.request.get('/api/workflows');
    const items = (await list.json()).data.items as Array<{ id: number; name: string; actions: Array<{ kind: string; key?: string; value?: { kind: string; action?: string }; args?: Record<string, { kind: string; path?: string }> }> }>;
    const created = items.find((item) => item.name === name)!;
    expect(created).toBeTruthy();
    expect(created.actions[0].kind).toBe('assign');
    expect(created.actions[0].key).toBe('domains');
    expect(created.actions[0].value?.kind).toBe('call');
    expect(created.actions[1].args?.message).toEqual({ kind: 'ref', path: 'vars.domains' });
  } finally {
    const list = await page.request.get('/api/workflows');
    const items = (await list.json()).data.items as Array<{ id: number; name: string }>;
    const created = items.find((item) => item.name === name);
    if (created) await page.request.delete(`/api/workflows/${created.id}`);
  }
});
