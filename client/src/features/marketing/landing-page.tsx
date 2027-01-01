import { lazy } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router-dom';
import { RedirectIfAuthed } from '../../app/redirect-if-authed';
import { Button } from '../../ui';
import { AuthFrame } from '../auth/auth-frame';
import { LoginPage } from '../auth/login-page';
import { setupApi } from '../setup/setup-api';

const SetupPage = lazy(() => import('../setup/setup-page').then((m) => ({ default: m.SetupPage })));

// 首页、登录和旧安装地址共用一次状态判断。探测失败不开放安装入口。
export function LandingPage() {
  const location = useLocation();
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ['install-status'],
    queryFn: setupApi.status,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (isPending) return <AuthFrame><p role="status" className="text-center text-sm">正在连接…</p></AuthFrame>;

  const ready = data?.initialized === true || data?.hasUsers === true;
  const fresh = data?.initialized === false && data.hasUsers === false;
  if (isError || data?.dbReachable !== true || (!ready && !fresh)) {
    return (
      <AuthFrame>
        <p role="alert" className="mb-4 text-center text-sm">
          {data?.dbReachable === false ? '数据库暂时不可用，请检查连接后重试。' : '暂时无法读取安装状态，请重试。'}
        </p>
        <Button className="w-full" disabled={isFetching} onClick={() => void refetch()}>重试</Button>
      </AuthFrame>
    );
  }

  if (fresh) return <SetupPage />;
  if (location.pathname === '/setup') return <Navigate to={'/login' + location.search} replace />;
  return <RedirectIfAuthed><LoginPage /></RedirectIfAuthed>;
}
