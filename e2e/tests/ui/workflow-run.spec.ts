import { test, expect } from '@playwright/test';
import { openRun } from './workflow-helpers';

/**
 * 手动运行 → 运行记录 的完整链路。
 * 运行详情那几列（状态标签、耗时、触发事件摘要）此前只在单测里验证过，
 * 这里跑真实浏览器确认它们真的渲染。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test('手动运行后，运行记录显示可读的状态、耗时与触发事件', async ({ page }) => {
  const name = `e2e-run-${Date.now()}`;
  const created = await page.request.post('/api/workflows', {
    data: {
      name,
      enabled: true,
      triggerType: 'record.changed',
      triggerConfig: { recordTypes: ['A'] },
      actions: [{ kind: 'call', action: 'dns.domain.list', args: {} }],
    },
  });
  expect(created.ok()).toBeTruthy();
  const id = (await created.json()).data.id as number;

  try {
    await page.goto('/dash/workflows');
    const row = page.locator('tr', { hasText: name });
    await expect(row).toBeVisible();

    const dialog = await openRun(page, name);
    await dialog.getByRole('button', { name: '运行', exact: true }).click();
    await expect(dialog).toBeHidden();
    await row.getByRole('button', { name: '记录', exact: true }).click();
    const runsDialog = page.getByRole('dialog');
    // 状态是可读标签而不是 success/failed 原文
    await expect(runsDialog.getByText('成功').first()).toBeVisible();
    await expect(runsDialog.getByText(/耗时 \d+ ms/)).toBeVisible();
    await expect(runsDialog.getByText('触发事件')).toBeVisible();
    // 触发事件被解析成摘要，不是原始 JSON
    await expect(runsDialog.getByText(/解析记录变更/).first()).toBeVisible();
    await expect(runsDialog.getByText('success')).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/workflows/${id}`);
  }
});
