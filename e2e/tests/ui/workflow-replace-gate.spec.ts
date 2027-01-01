import { test, expect } from '@playwright/test';
import { openEditor, chooseAction } from './workflow-helpers';

/**
 * 前端展示验证 + 生产流程验证（审核要求）。
 *
 * 1. 展示：勾上「确认整组替换」后，DSL 预览里的 collapse 必须是真布尔 true；
 *    只做界面勾选、不依赖填满所有参数，避免被控件交互干扰。
 * 2. 流程：带真布尔保存后手动运行，不能再被 collapse 闸门拒绝。
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test.setTimeout(90_000);

test('勾选确认后 DSL 里是真布尔', async ({ page }) => {
  const dialog = await openEditor(page);
  await chooseAction(page, '更新源站组源站（整组替换）');
  const confirm = dialog.getByRole('switch', { name: /确认整组替换/ });
  await expect(confirm).toHaveCount(1);
  await confirm.click();
  await dialog.getByRole('button', { name: /直接编辑动作 DSL/ }).click();
  const [action] = JSON.parse(await dialog.locator('#wf-actions').inputValue());
  expect(action.args.collapse).toEqual({ kind: 'literal', value: true });
});

test('带真布尔保存后运行不再被 collapse 闸门拒绝', async ({ page }) => {
  const name = `replace-${Date.now()}`;
  const created = await page.request.post('/api/workflows', {
    data: {
      name,
      enabled: true,
      triggerType: 'record.changed',
      triggerConfig: { recordTypes: ['A'] },
      actions: [
        {
          kind: 'call',
          action: 'ext.tencenteo.originGroup.replace',
          args: {
            accountId: { kind: 'literal', value: 1 },
            scopeId: { kind: 'literal', value: 'zone-x' },
            groupId: { kind: 'literal', value: 'og-x' },
            target: { kind: 'literal', value: '1.2.3.4' },
            diffDigest: { kind: 'literal', value: 'digest-x' },
            collapse: { kind: 'literal', value: true },
          },
        },
      ],
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const id = (await created.json()).data.id as number;
  try {
    const run = await page.request.post(`/api/workflows/${id}/run`, {
      data: { domainId: 1, domainName: 'test-example.com', record: { name: 'www', type: 'A', value: '9.9.9.9' } },
    });
    const body = (await run.json()).data as { status: string; error?: string };
    console.log('RUN_RESULT=' + JSON.stringify(body));
    expect(body.error ?? '').not.toContain('collapse');
  } finally {
    await page.request.delete(`/api/workflows/${id}`);
  }
});
