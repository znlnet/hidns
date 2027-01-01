import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupPage } from '../setup-page';
import { setupApi, DEFAULT_DB_CONFIG } from '../setup-api';

vi.mock('../setup-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../setup-api')>();
  return { ...actual, setupApi: { status: vi.fn(), dbConfig: vi.fn(), testDb: vi.fn(), initDb: vi.fn(), createAdmin: vi.fn() } };
});

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SetupPage />
    </QueryClientProvider>,
  );
}

describe('SetupPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(setupApi.dbConfig).mockResolvedValue(DEFAULT_DB_CONFIG);
  });

  it('默认先填账号，不提前写库，失败后重试只创建账号', async () => {
    const user = userEvent.setup();
    vi.mocked(setupApi.initDb).mockResolvedValue({ success: true });
    vi.mocked(setupApi.createAdmin).mockRejectedValue(new Error('写入失败'));
    renderPage();
    const submit = await screen.findByRole('button', { name: '创建管理员账号' });
    await user.type(screen.getByLabelText('用户名'), 'admin');
    await user.type(screen.getByLabelText('邮箱'), 'admin@example.com');
    await user.type(screen.getByLabelText('密码'), 'test123');
    await user.type(screen.getByLabelText('确认密码'), 'test12');
    await user.click(submit);
    expect((await screen.findByRole('alert')).textContent).toContain('两次输入的密码不一致');
    expect(setupApi.initDb).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('确认密码'), '3');
    await user.click(submit);
    expect(await screen.findByText('写入失败')).toBeTruthy();
    await user.click(submit);
    await waitFor(() => expect(setupApi.createAdmin).toHaveBeenCalledTimes(2));
    expect(setupApi.initDb).toHaveBeenCalledExactlyOnceWith(DEFAULT_DB_CONFIG);
    expect(setupApi.createAdmin).toHaveBeenCalledWith({ username: 'admin', email: 'admin@example.com', password: 'test123' });
  });

  it('先测试连接才能进入下一步', async () => {
    const user = userEvent.setup();
    vi.mocked(setupApi.testDb).mockResolvedValue({ success: true });
    renderPage();
    await user.click(await screen.findByRole('button', { name: '高级设置' }));

    const next = await screen.findByRole('button', { name: '下一步' });
    expect((next as HTMLButtonElement).disabled).toBe(true);

    await user.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(setupApi.testDb).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('连接成功')).toBeTruthy();
    expect((screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('连接失败展示错误且不可继续', async () => {
    const user = userEvent.setup();
    vi.mocked(setupApi.testDb).mockRejectedValue(new Error('ECONNREFUSED'));
    renderPage();
    await user.click(await screen.findByRole('button', { name: '高级设置' }));

    await user.click(await screen.findByRole('button', { name: '测试连接' }));
    expect(await screen.findByText('ECONNREFUSED')).toBeTruthy();
    expect((screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('初始化后进入管理员步骤并校验表单', async () => {
    const user = userEvent.setup();
    vi.mocked(setupApi.testDb).mockResolvedValue({ success: true });
    vi.mocked(setupApi.initDb).mockResolvedValue({ success: true });
    renderPage();
    await user.click(await screen.findByRole('button', { name: '高级设置' }));

    await user.click(await screen.findByRole('button', { name: '测试连接' }));
    await waitFor(() => expect((screen.getByRole('button', { name: '下一步' }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: '下一步' }));

    expect(await screen.findByText('创建管理员')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '创建管理员账号' }));
    expect(await screen.findByText('请填写全部字段')).toBeTruthy();
    expect(setupApi.createAdmin).not.toHaveBeenCalled();
  });

  it('检测到已有数据时保留原账号且不提供重置入口', async () => {
    const user = userEvent.setup();
    vi.mocked(setupApi.testDb).mockResolvedValue({ success: true, hasExistingData: true });
    renderPage();
    await user.click(await screen.findByRole('button', { name: '高级设置' }));

    await user.click(await screen.findByRole('button', { name: '测试连接' }));
    expect(await screen.findByText(/该数据库已有 HiDNS 数据/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '重置并初始化' })).toBeNull();
    expect(setupApi.initDb).not.toHaveBeenCalled();
  });
});
