import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { LandingPage } from '../landing-page';
import { setupApi } from '../../setup/setup-api';

vi.mock('../../setup/setup-api', () => ({ setupApi: { status: vi.fn() } }));
vi.mock('../../setup/setup-page', () => ({ SetupPage: () => <div>创建管理员</div> }));
vi.mock('../../auth/login-page', () => ({ LoginPage: () => <div>登录表单</div> }));
vi.mock('../../session/use-session', () => ({ useSession: () => ({ user: null, isLoading: false }) }));

function openHome() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><LandingPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('首页入口', () => {
  it('新实例直接创建管理员', async () => {
    vi.mocked(setupApi.status).mockResolvedValueOnce({ initialized: false, hasUsers: false, dbReachable: true });
    openHome();
    expect(await screen.findByText('创建管理员')).toBeTruthy();
    expect(screen.queryByText('登录表单')).toBeNull();
  });

  it.each([[true, true], [false, true], [true, false]])('已安装或有用户时只展示登录页 %s %s', async (initialized, hasUsers) => {
    vi.mocked(setupApi.status).mockResolvedValueOnce({ initialized, hasUsers, dbReachable: true });
    openHome();
    expect(await screen.findByText('登录表单')).toBeTruthy();
    expect(screen.queryByText('创建管理员')).toBeNull();
  });

  it('数据库不可达时不会误入安装，重试后恢复登录', async () => {
    vi.mocked(setupApi.status)
      .mockResolvedValueOnce({ initialized: false, hasUsers: false, dbReachable: false })
      .mockResolvedValueOnce({ initialized: true, hasUsers: true, dbReachable: true });
    openHome();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('创建管理员')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('登录表单')).toBeTruthy();
  });
});
