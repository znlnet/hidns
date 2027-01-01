import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Settings2 } from 'lucide-react';
import { Button, Input, Label, Switch } from '../../ui';
import { cn } from '../../ui/cn';
import { AuthFrame } from '../auth/auth-frame';
import { mergeDbConfig, setupApi, validateAdminForm, type DbConfig, type DbType } from './setup-api';

const DB_TYPES: Array<{ value: DbType; label: string }> = [
  { value: 'sqlite', label: 'SQLite' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'postgresql', label: 'PostgreSQL' },
];

export function SetupPage() {
  const config = useQuery({
    queryKey: ['install-db-config'],
    queryFn: setupApi.dbConfig,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (config.isPending) return <AuthFrame><p role="status" className="text-center">正在读取配置…</p></AuthFrame>;
  if (!config.data?.type) {
    return (
      <AuthFrame>
        <p role="alert" className="mb-4 text-center text-sm">无法读取数据库配置，请重新检查安装状态。</p>
        <Button className="w-full" onClick={() => window.location.reload()}>重试</Button>
      </AuthFrame>
    );
  }
  return <AdminSetup initial={mergeDbConfig(config.data)} />;
}

function AdminSetup({ initial }: { initial: DbConfig }) {
  const [db, setDb] = useState(initial);
  const [advanced, setAdvanced] = useState(initial.type !== 'sqlite');
  const [tested, setTested] = useState(false);
  const [ready, setReady] = useState(false);
  const [admin, setAdmin] = useState({ username: '', email: '', password: '', confirmPassword: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const clearTest = () => {
    setTested(false);
    setError(null);
    setNotice(null);
  };

  const testConnection = async () => {
    clearTest();
    setPending(true);
    try {
      const result = await setupApi.testDb(db);
      if (!result.success) throw new Error(result.message || '连接失败');
      setTested(true);
      setNotice(result.hasExistingData ? '该数据库已有 HiDNS 数据，将保留原数据和账号。' : '连接成功');
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接失败');
    } finally {
      setPending(false);
    }
  };

  // 仅在用户确认后初始化。已有用户时直接登录，任何路径都不重置数据库。
  const initialize = async () => {
    const result = await setupApi.initDb(db);
    if (result.success === false) throw new Error(result.message || '数据库初始化失败');
    if (result.skipToComplete) {
      window.location.replace('/login' + window.location.search);
      return false;
    }
    setReady(true);
    return true;
  };

  const submit = async () => {
    if (pending) return;
    const account = { ...admin, username: admin.username.trim(), email: admin.email.trim() };
    if (!advanced) {
      const problem = validateAdminForm(account);
      if (problem) { setError(problem); return; }
    } else if (!tested) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      if (!ready && !(await initialize())) return;
      if (advanced) {
        setAdvanced(false);
        return;
      }
      const { username, email, password } = account;
      const result = await setupApi.createAdmin({ username, email, password });
      if (result.success === false) throw new Error('创建管理员失败');
      window.location.replace('/login' + window.location.search);
    } catch (err) {
      setError(err instanceof Error ? err.message : '安装失败，请重试');
    } finally {
      setPending(false);
    }
  };

  const setServer = (field: keyof DbConfig['mysql'], value: string | number | boolean) => {
    if (db.type === 'sqlite') return;
    setDb({ ...db, [db.type]: { ...db[db.type], [field]: value } });
  };

  return (
    <AuthFrame title={advanced ? '数据库设置' : '创建管理员'}>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }} noValidate>
        <fieldset className="min-w-0 space-y-4" disabled={pending}>
          {advanced ? (
            <>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
                {DB_TYPES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={item.value === db.type}
                    onClick={() => { setDb({ ...db, type: item.value }); clearTest(); }}
                    className={cn('rounded-lg py-2 text-xs font-medium', db.type === item.value && 'bg-card shadow-sm')}
                  >{item.label}</button>
                ))}
              </div>
              {db.type === 'sqlite' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="db-path">数据库文件路径</Label>
                  <Input id="db-path" value={db.sqlite.path} onChange={(event) => { setDb({ ...db, sqlite: { path: event.target.value } }); clearTest(); }} />
                </div>
              ) : (
                <div className="grid gap-phi-6 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="db-host">主机</Label>
                    <Input id="db-host" value={db[db.type].host} onChange={(event) => { setServer('host', event.target.value); clearTest(); }} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="db-port">端口</Label>
                    <Input id="db-port" inputMode="numeric" value={String(db[db.type].port)} onChange={(event) => { setServer('port', Number(event.target.value) || 0); clearTest(); }} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="db-name">数据库名</Label>
                    <Input id="db-name" value={db[db.type].database} onChange={(event) => { setServer('database', event.target.value); clearTest(); }} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="db-user">用户名</Label>
                    <Input id="db-user" value={db[db.type].user} onChange={(event) => { setServer('user', event.target.value); clearTest(); }} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="db-password">密码</Label>
                    <Input id="db-password" type="password" value={db[db.type].password} onChange={(event) => { setServer('password', event.target.value); clearTest(); }} />
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 sm:col-span-2">
                    <span className="text-sm">使用 SSL 连接</span>
                    <Switch checked={Boolean(db[db.type].ssl)} onCheckedChange={(checked) => { setServer('ssl', checked); clearTest(); }} aria-label="使用 SSL 连接" />
                  </div>
                </div>
              )}
      
                  </>
          ) : (
            <>
              {([
                ['username', '用户名', 'text', 'username', '3–20 位字母、数字或下划线'],
                ['email', '邮箱', 'email', 'email', '请输入邮箱地址'],
                ['password', '密码', 'password', 'new-password', '至少 6 位'],
                ['confirmPassword', '确认密码', 'password', 'new-password', '请再次输入密码'],
              ] as const).map(([key, label, type, autoComplete, placeholder]) => {
                const id = 'admin-' + (key === 'confirmPassword' ? 'confirm' : key);
                return (
                  <div className="space-y-2" key={key}>
                    <Label htmlFor={id}>{label}</Label>
                    <Input
                      id={id} type={type} autoComplete={autoComplete} placeholder={placeholder} required
                      className="h-11 rounded-[10px] text-base sm:text-sm"
                      value={admin[key]} onChange={(event) => setAdmin({ ...admin, [key]: event.target.value })}
                    />
                  </div>
                );
              })}
            </>
          )}
          {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
          {advanced ? (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void testConnection()} disabled={pending}>测试连接</Button>
              <Button type="submit" className="flex-1" disabled={!tested || pending}>下一步</Button>
            </div>
          ) : (
            <Button type="submit" className="h-11 w-full rounded-[10px] text-[15px] font-semibold" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}创建管理员账号
            </Button>
          )}
          {!ready && (!advanced || initial.type === 'sqlite') && (
            <Button
              variant="ghost" className="w-full text-xs text-muted-foreground"
              onClick={() => { setAdvanced(!advanced); setDb(initial); clearTest(); }}
            >
              {advanced ? <><ArrowLeft />返回创建管理员</> : <><Settings2 />高级设置</>}
            </Button>
          )}
        </fieldset>
      </form>
    </AuthFrame>
  );
}
