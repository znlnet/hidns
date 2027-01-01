import { test, expect } from '@playwright/test';
import { openEditor } from './workflow-helpers';

/**
 * 工作流编辑器可读性回归：
 * 这些控件是人工核验后逐个补上的，用真实浏览器确认它们真的渲染出来，
 * 而不是只在被 mock 的组件测试里存在。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.describe('工作流编辑器可读性', () => {
  test('条件区块暴露多条件与取反入口', async ({ page }) => {
    const dialog = await openEditor(page);
    await dialog.getByRole('button', { name: '添加条件' }).click();
    await expect(dialog.getByLabel('条件 2 字段')).toBeVisible();
    await expect(dialog.getByRole('switch', { name: /整体取反/ })).toBeVisible();
  });

  test('每个动作步骤都能把结果存进变量', async ({ page }) => {
    const dialog = await openEditor(page);
    await expect(dialog.getByLabel('结果存入变量（可选）')).toBeVisible();
    await dialog.getByRole('button', { name: '添加动作' }).click();
    await expect(dialog.getByLabel('结果存入变量（可选）')).toBeVisible();
  });

  test('编辑器提供 DSL 预览入口且默认收起', async ({ page }) => {
    const dialog = await openEditor(page);
    const dsl = dialog.locator('#wf-actions');
    await expect(dsl).toBeHidden();
    await dialog.getByRole('button', { name: /直接编辑动作 DSL/ }).click();
    await expect(dsl).toBeVisible();
    await dialog.getByRole('button', { name: '收起高级编辑' }).click();
    await expect(dsl).toBeHidden();
  });

  test('列表页展示可读的动作链路而不是数量', async ({ page }) => {
    // 用例自给自足：自己造一条工作流，跑完删掉，不依赖库里已有数据
    const name = `e2e-chain-${Date.now()}`;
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
      await expect(page.getByText(name)).toBeVisible();
      // 动作列应渲染成可读名称，而不是 dns.domain.list
      await expect(page.getByText('列出域名').first()).toBeVisible();
      await expect(page.getByText('dns.domain.list')).toHaveCount(0);
    } finally {
      await page.request.delete(`/api/workflows/${id}`);
    }
  });
});
