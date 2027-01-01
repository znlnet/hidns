import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * 双栈 DDNS 的语义陷阱：整组覆盖只保留一条源站，A 与 AAAA 各自触发会把对方覆盖掉。
 * 这里验证编辑器在「记录类型含 A+AAAA」且「目标源站引用 event.record.value」时给出提示。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(90_000);

test('双栈记录类型 + 覆盖源站组 → 提示互相覆盖；改成单栈后消失', async ({ page }) => {
  const dialog = await openEditor(page);
  const a = dialog.getByRole('checkbox', { name: 'A', exact: true });
  const aaaa = dialog.getByRole('checkbox', { name: 'AAAA', exact: true });
  await expect(a).toBeChecked();
  await expect(aaaa).toBeChecked();
  await chooseAction(page, '更新源站组源站（整组替换）');
  const warning = dialog.getByText(/双栈 DDNS 会互相覆盖/);
  await expect(warning).toHaveCount(0);
  await dialog.getByLabel('目标源站引用').selectOption('event.record.value');
  await expect(warning).toBeVisible();
  await a.uncheck();
  await expect(a).not.toBeChecked();
  await expect(aaaa).toBeChecked();
  await expect(warning).toHaveCount(0);

  // 换成只读动作后保存，核对真实落库的记录类型。
  await chooseAction(page, '列出域名');
  const name = 'e2e-dual-' + Date.now();
  await dialog.locator('#wf-name').fill(name);
  const created = page.waitForResponse((res) => res.url().endsWith('/api/workflows') && res.request().method() === 'POST');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  const id = (await (await created).json()).data.id;
  try {
    const saved = await page.request.get('/api/workflows/' + id);
    expect((await saved.json()).data.triggerConfig.recordTypes).toEqual(['AAAA']);
  } finally {
    await page.request.delete('/api/workflows/' + id);
  }
});
