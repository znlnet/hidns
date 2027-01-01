import { useEffect, useRef, useState } from 'react';
import { alertVariants } from '../../ui/alert';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Fingerprint, LockKeyhole, Loader2, LogIn, Mail, Network, Smartphone, UserRound } from 'lucide-react';
import { AuthFrame } from './auth-frame';
import { startAuthentication } from '@simplewebauthn/browser';
import { describeWebAuthnError } from '../../lib/webauthn-error';
import { unwrapWebAuthnOptions } from '../../lib/webauthn-options';
import { Button, Input, Label } from '../../ui';
import { copy } from '../../copy/zh-CN';
import { ApiError } from '../../lib/http';
import { encryptPassword, PasswordEncryptionUnavailableError } from '../../utils/rsaEncrypt';
import { authApi, type AuthUser, type OAuthStatus } from './api';
import { resolveReturnTo } from './return-to';

/** 兼容既有引用：实现已抽到 ./return-to.ts（路由守卫复用同一份落点规则） */
export { resolveReturnTo };

const credentialsSchema = z.object({
  username: z.string().trim().min(1, copy.auth.usernameRequired),
  password: z.string().min(1, copy.auth.passwordRequired),
});
type Credentials = z.infer<typeof credentialsSchema>;

const twoFactorSchema = z.object({
  code: z.string().trim().min(1, copy.auth.totpRequired),
});
type TwoFactorForm = z.infer<typeof twoFactorSchema>;

const resetRequestSchema = z.object({
  email: z.string().trim().min(1, copy.auth.emailRequired).email(copy.auth.emailInvalid),
});
type ResetRequestForm = z.infer<typeof resetRequestSchema>;

const resetConfirmSchema = z.object({
  code: z.string().trim().min(1, copy.auth.codeRequired),
  newPassword: z.string().min(6, copy.auth.newPasswordTooShort),
});
type ResetConfirmForm = z.infer<typeof resetConfirmSchema>;

export interface LoginPageProps {
  /** 登录成功后的动作；默认跳回 return_to（站内路径）或 /dash */
  onSuccess?: (user: AuthUser | undefined) => void;
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [showPassword, setShowPassword] = useState(false);
  // 直接读 window.location：登录页可能在 Router 之外被渲染（测试、嵌入式），
  // 用 useSearchParams 会强制要求 Router 上下文。
  const handleSuccess = onSuccess ?? (() => window.location.assign(resolveReturnTo(window.location.search)));
  const [step, setStep] = useState<'credentials' | '2fa' | 'verify-email' | 'reset-request' | 'reset-confirm'>('credentials');
  const [pendingCredentials, setPendingCredentials] = useState<Credentials | null>(null);
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const credentialsForm = useForm<Credentials>({
    resolver: zodResolver(credentialsSchema),
    defaultValues: { username: '', password: '' },
  });
  const [pendingEmail, setPendingEmail] = useState('');
  const [pendingToken, setPendingToken] = useState('');
  const [oauth2faToken, setOauth2faToken] = useState('');
  const [oauth2faUsername, setOauth2faUsername] = useState('');
  const [verifyCodeSent, setVerifyCodeSent] = useState(false);
  const [verifyPending, setVerifyPending] = useState(false);
  const [twoFactorTypes, setTwoFactorTypes] = useState<string[]>([]);
  const [useEmailCode, setUseEmailCode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const hasEmailFactor = twoFactorTypes.includes('email');
  const hasWebauthnFactor = twoFactorTypes.includes('webauthn');

  const twoFactorForm = useForm<TwoFactorForm>({
    resolver: zodResolver(twoFactorSchema),
    defaultValues: { code: '' },
  });
  const resetRequestForm = useForm<ResetRequestForm>({
    resolver: zodResolver(resetRequestSchema),
    defaultValues: { email: '' },
  });
  const resetConfirmForm = useForm<ResetConfirmForm>({
    resolver: zodResolver(resetConfirmSchema),
    defaultValues: { code: '', newPassword: '' },
  });
  const [resetEmail, setResetEmail] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [oauth, setOauth] = useState<OAuthStatus | null>(null);
  const [passkeyPending, setPasskeyPending] = useState(false);
  /** 浏览器不提供 Web Crypto（HTTP 非安全上下文）时，是否已由用户确认降级为明文提交
   *  ref 供「确认后立即重试」使用：setState 是异步的，同步重试会读到旧闭包 */
  const [plaintext, setPlaintext] = useState(false);
  const plaintextRef = useRef(false);
  /** 加密失败过一次，展示「知悉风险，改用明文继续」入口 */
  const [needsPlaintext, setNeedsPlaintext] = useState(false);

  // 单点登录入口：只有服务端启用时才展示
  // OAuth 回调把「需要 2FA」的一次性凭证放进 sessionStorage，这里接过来直接进 2FA 步骤
  useEffect(() => {
    const raw = sessionStorage.getItem('hidns.oauth2fa');
    if (!raw) return;
    sessionStorage.removeItem('hidns.oauth2fa');
    try {
      const parsed = JSON.parse(raw) as { pendingToken?: string; email?: string };
      if (parsed.pendingToken) {
        setOauth2faToken(parsed.pendingToken);
        setOauth2faUsername((parsed as { username?: string }).username ?? '');
        setTwoFactorTypes((parsed as { types?: string[] }).types ?? []);
        setStep('2fa');
      }
    } catch { /* 忽略损坏的缓存 */ }
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi.oauthStatus()
      .then((envelope) => { if (!cancelled && envelope.code === 0) setOauth(envelope.data); })
      .catch(() => { if (!cancelled) setOauth(null); });
    return () => { cancelled = true; };
  }, []);

  /**
   * 取用于提交的密码：能加密就加密；浏览器不给 Web Crypto（HTTP 非安全上下文）时
   * 不直接终止登录，而是把「是否接受明文传输」交给用户决定（服务端 encrypted=false 走明文校验）。
   */
  const preparePassword = async (raw: string): Promise<{ password: string; encrypted: boolean } | null> => {
    if (plaintextRef.current) return { password: raw, encrypted: false };
    try {
      return { password: await encryptPassword(raw), encrypted: true };
    } catch {
      setNeedsPlaintext(true);
      setError(copy.auth.encryptionUnavailable);
      return null;
    }
  };

  /** 通行密钥登录：服务端仍要求密码，因此复用当前表单里的凭据 */
  const handlePasskeyLogin = async () => {
    const values = credentialsForm.getValues();
    if (!values.username || !values.password) {
      setError(copy.auth.passkeyNeedsCredentials);
      return;
    }
    setError(null);
    setPasskeyPending(true);
    try {
      const optionsEnvelope = await authApi.webauthnLoginOptions(values.username);
      if (optionsEnvelope.code !== 0) {
        setError(optionsEnvelope.msg || copy.auth.loginFailed);
        return;
      }
      const assertion = await startAuthentication({ optionsJSON: unwrapWebAuthnOptions(optionsEnvelope.data) as never });
      // 免密登录：不需要密码，凭据本身即登录凭证（凭据页的密码框对这条路不生效）
      const envelope = await authApi.passkeyLogin({ username: values.username, webauthnResponse: assertion });
      // 通行密钥登录也要能落到「验证邮箱」步骤，否则只用 Passkey 的账号会被硬锁死
      handleAuthEnvelope(envelope as { code: number; msg?: string; data?: { user?: unknown; types?: string[]; email?: string } }, values);
    } catch (err) {
      setError(describeWebAuthnError(err));
    } finally {
      setPasskeyPending(false);
    }
  };

  const handleOauthLogin = async (provider?: string) => {
    setError(null);
    try {
      const envelope = await authApi.oauthStart(provider);
      if (envelope.code !== 0 || !envelope.data?.authUrl) {
        setError(envelope.msg || copy.auth.oauthFailed);
        return;
      }
      window.location.assign(envelope.data.authUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.auth.oauthFailed);
    }
  };

  const describeError = (err: unknown): string => {
    if (err instanceof ApiError) return err.message || copy.auth.loginFailed;
    if (err instanceof Error) return err.message;
    return copy.auth.loginFailed;
  };

  const submitCredentials = credentialsForm.handleSubmit(async (values) => {
    setError(null);
    const prepared = await preparePassword(values.password);
    if (!prepared) return;

    try {
      const envelope = await authApi.login({ username: values.username, password: prepared.password, encrypted: prepared.encrypted });
      if (envelope.code === -4) {
        // 未验证邮箱：先补验证，再重新登录（后端在 2FA 之后拦截）
        const data = envelope.data as { email?: string } | undefined;
        setPendingCredentials(values);
        setPendingEmail(data?.email ?? '');
        setPendingToken((data as { pendingToken?: string }).pendingToken ?? '');
        setVerifyCodeSent(false);
        twoFactorForm.reset();
        setStep('verify-email');
        return;
      }
      if (envelope.code === -2) {
        setPendingCredentials(values);
        setTwoFactorTypes((envelope.data as { types?: string[] } | undefined)?.types ?? []);
        setStep('2fa');
        twoFactorForm.reset();
        return;
      }
      if (envelope.code !== 0) {
        setError(envelope.msg || copy.auth.loginFailed);
        return;
      }
      handleSuccess(envelope.data?.user);
    } catch (err) {
      setError(describeError(err));
    }
  });

  const submitVerifyEmail = twoFactorForm.handleSubmit(async ({ code }) => {
    // OAuth 用户没有 pendingCredentials，只要有邮箱验证凭证就能提交
    if (!pendingCredentials && !pendingToken) {
      setStep('credentials');
      return;
    }
    setError(null);
    setVerifyPending(true);
    try {
      // 后端在验证通过后直接签发会话（无 2FA 时）；开了 2FA 会返回 require2FA，由前端接着走第二步
      const envelope = await authApi.verifyEmail(pendingToken, code);
      const data = envelope.data as { verified: boolean; require2FA?: boolean; user?: unknown } | undefined;
      if (data?.require2FA) {
        setTwoFactorTypes((data as { types?: string[] }).types ?? []);
        twoFactorForm.reset();
        setStep('2fa');
        return;
      }
      if (!data?.user) {
        // 服务端判定「已经不需要验证」或策略在窗口内被关闭：不给会话，回登录页重新走一次
        setStep('credentials');
        setNotice('邮箱已验证，请重新登录');
        return;
      }
      handleSuccess(data.user as Parameters<typeof handleSuccess>[0]);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setVerifyPending(false);
    }
  });


  /**
   * 统一处理登录返回的信封：-4（需验证邮箱）/ -2（需 2FA）/ 0（成功）。
   * 三个入口（密码、2FA、通行密钥）都走这里，避免各写一遍导致某条路径卡死。
   */
  const handleAuthEnvelope = (
    envelope: { code: number; msg?: string; data?: { user?: unknown; types?: string[]; email?: string } },
    credentials: { username: string; password: string } | null,
  ): boolean => {
    if (envelope.code === -4) {
      if (credentials) setPendingCredentials(credentials);
      setPendingEmail(envelope.data?.email ?? '');
      setPendingToken((envelope.data as { pendingToken?: string } | undefined)?.pendingToken ?? '');
      setVerifyCodeSent(false);
      // 同一个 form 复用于 2FA 与邮箱验证：不清空会把上一轮的 TOTP 当成邮箱码提交
      twoFactorForm.reset();
      setStep('verify-email');
      return true;
    }
    if (envelope.code === -2) {
      if (credentials) setPendingCredentials(credentials);
      setTwoFactorTypes(envelope.data?.types ?? []);
      setStep('2fa');
      return true;
    }
    if (envelope.code !== 0) {
      setError(envelope.msg || copy.auth.loginFailed);
      return true;
    }
    handleSuccess(envelope.data?.user as Parameters<typeof handleSuccess>[0]);
    return true;
  };
  /** 2FA 步骤用通行密钥完成第二因子（只配了 Passkey 的用户不能没有出路） */
  const submitPasskeyTwoFactor = async () => {
    // OAuth 模式没有密码：用 pendingToken + 通行密钥直接完成第二因子
    if (oauth2faToken && !pendingCredentials) {
      setError(null);
      setPasskeyPending(true);
      try {
        const optionsEnvelope = await authApi.webauthnLoginOptions(oauth2faUsername);
        if (optionsEnvelope.code !== 0) {
          setError(optionsEnvelope.msg || copy.auth.loginFailed);
          return;
        }
        const assertion = await startAuthentication({ optionsJSON: unwrapWebAuthnOptions(optionsEnvelope.data) as never });
        const envelope = await authApi.oauth2fa({ pendingToken: oauth2faToken, webauthnResponse: assertion });
        setOauth2faToken('');
        setOauth2faUsername('');
        // 同样要处理 -4（邮箱未验证），不能把 code 0 以外的响应当成功
        handleAuthEnvelope(envelope as { code: number; msg?: string; data?: { user?: unknown; types?: string[]; email?: string } }, null);
      } catch (err) {
        setError(describeWebAuthnError(err));
      } finally {
        setPasskeyPending(false);
      }
      return;
    }
    if (!pendingCredentials) {
      setStep('credentials');
      return;
    }
    setError(null);
    setPasskeyPending(true);
    try {
      const optionsEnvelope = await authApi.webauthnLoginOptions(pendingCredentials.username);
      if (optionsEnvelope.code !== 0) {
        setError(optionsEnvelope.msg || copy.auth.loginFailed);
        return;
      }
      const assertion = await startAuthentication({ optionsJSON: unwrapWebAuthnOptions(optionsEnvelope.data) as never });
      const prepared = await preparePassword(pendingCredentials.password);
      if (!prepared) return;
      const envelope = await authApi.login({
        username: pendingCredentials.username,
        password: prepared.password,
        encrypted: prepared.encrypted,
        webauthnResponse: assertion,
      });
      handleAuthEnvelope(envelope as { code: number; msg?: string; data?: { user?: unknown; types?: string[]; email?: string } }, pendingCredentials);
    } catch (err) {
      setError(describeWebAuthnError(err));
    } finally {
      setPasskeyPending(false);
    }
  };

  const submitTwoFactor = twoFactorForm.handleSubmit(async ({ code }) => {
    // OAuth 登录没有密码，用一次性凭证完成第二因子
    if (oauth2faToken && !pendingCredentials) {
      setError(null);
      try {
        const envelope = await authApi.oauth2fa({
          pendingToken: oauth2faToken,
          totpCode: useBackupCode || useEmailCode ? undefined : code,
          backupCode: useBackupCode ? code : undefined,
          emailCode: useEmailCode ? code : undefined,
        });
        setOauth2faToken('');
        setOauth2faUsername('');
        // -4（邮箱未验证）与 0（成功）统一交给 handleAuthEnvelope 处理
        handleAuthEnvelope(envelope as { code: number; msg?: string; data?: { user?: unknown; types?: string[]; email?: string } }, null);
      } catch (err) {
        setError(describeError(err));
      }
      return;
    }
    if (!pendingCredentials) {
      setStep('credentials');
      return;
    }
    setError(null);
    try {
      const prepared = await preparePassword(pendingCredentials.password);
      if (!prepared) return;
      const envelope = await authApi.login({
        username: pendingCredentials.username,
        password: prepared.password,
        encrypted: prepared.encrypted,
        totpCode: useBackupCode || useEmailCode ? undefined : code,
        backupCode: useBackupCode ? code : undefined,
        emailCode: useEmailCode ? code : undefined,
      });
      // 多步流程统一处理：2FA 通过后可能还需要验证邮箱（-4）
      handleAuthEnvelope(envelope as { code: number; msg?: string; data?: { user?: unknown; types?: string[]; email?: string } }, pendingCredentials);
    } catch (err) {
      setError(describeError(err));
    }
  });

  const submitResetRequest = resetRequestForm.handleSubmit(async ({ email }) => {
    setError(null);
    setNotice(null);
    try {
      const envelope = await authApi.requestPasswordReset(email);
      if (envelope.code !== 0) {
        setError(envelope.msg || copy.auth.loginFailed);
        return;
      }
      setResetEmail(email);
      resetConfirmForm.reset();
      setNotice(copy.auth.resetSent);
      setStep('reset-confirm');
    } catch (err) {
      setError(describeError(err));
    }
  });

  const submitResetConfirm = resetConfirmForm.handleSubmit(async ({ code, newPassword }) => {
    setError(null);
    try {
      const encrypted = await encryptPassword(newPassword);
      const envelope = await authApi.confirmPasswordReset(resetEmail, code, encrypted);
      if (envelope.code !== 0) {
        setError(envelope.msg || copy.auth.loginFailed);
        return;
      }
      setNotice(copy.auth.resetSuccess);
      setStep('credentials');
    } catch (err) {
      // 重置密码刻意不提供明文回退（密码替换必须走安全通道），但提示必须是人能看懂的
      setError(err instanceof PasswordEncryptionUnavailableError ? copy.auth.encryptionUnavailable : describeError(err));
    }
  });

  /** 用户明确接受风险：此后本页一律明文提交，并立刻重试当前步骤（凭据 / 两步验证） */
  const continueWithPlaintext = () => {
    plaintextRef.current = true;
    setPlaintext(true);
    setNeedsPlaintext(false);
    setError(null);
    if (step === '2fa') void submitTwoFactor();
    else void submitCredentials();
  };

  const submitting = credentialsForm.formState.isSubmitting
    || twoFactorForm.formState.isSubmitting
    || resetRequestForm.formState.isSubmitting
    || resetConfirmForm.formState.isSubmitting;

  const title = step === 'credentials' ? undefined : step === '2fa' ? copy.auth.twoFactorTitle
    : step === 'verify-email' ? '验证邮箱' : copy.auth.resetTitle;
  return (
    <AuthFrame title={title}>
      {step !== 'credentials' && (
        <p className="mb-5 text-sm text-muted-foreground">
          {step === '2fa' ? copy.auth.twoFactorSubtitle : step === 'verify-email' ? '验证通过后将继续登录。' : copy.auth.resetSubtitle}
        </p>
      )}
      {plaintext && (
        <div role="status" className="mb-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          {copy.auth.plaintextInUse}
        </div>
      )}

      {notice && (
        <div role="status" className={alertVariants('success', 'mb-4')}>
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className={alertVariants('error', 'mb-4')}>
          {error}
        </div>
      )}

      {/* HTTP 非安全上下文：浏览器不提供 Web Crypto。是否接受明文，交给用户明确确认 */}
      {needsPlaintext && (
        <div className="mb-4 space-y-2 rounded-lg border border-border bg-muted/40 p-3">
          <p className="text-xs text-muted-foreground">{copy.auth.plaintextFallbackHint}</p>
          <Button type="button" variant="outline" size="sm" className="w-full" onClick={continueWithPlaintext} disabled={submitting}>
            {copy.auth.plaintextFallback}
          </Button>
        </div>
      )}

      {step === 'credentials' ? (
        <form className="space-y-5" onSubmit={submitCredentials} noValidate>
          <div className="space-y-2">
            <Label htmlFor="username">{copy.auth.username}</Label>
            <div className="relative">
              <UserRound aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
              <Input
                id="username"
                className="h-11 rounded-[10px] pl-11 text-base sm:text-sm"
                autoComplete="username"
                placeholder={copy.auth.usernamePlaceholder}
                aria-invalid={credentialsForm.formState.errors.username ? true : undefined}
                {...credentialsForm.register('username')}
              />
            </div>
            {credentialsForm.formState.errors.username && (
              <p className="text-xs text-destructive">{credentialsForm.formState.errors.username.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="password">{copy.auth.password}</Label>
              <button
                type="button"
                className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => { setShowPassword(false); setStep('reset-request'); setError(null); setNotice(null); resetRequestForm.reset(); }}
              >
                {copy.auth.forgotPassword}
              </button>
            </div>
            <div className="relative">
              <LockKeyhole aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
              <Input
                id="password"
                className="h-11 rounded-[10px] px-11 text-base sm:text-sm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder={copy.auth.passwordPlaceholder}
                aria-invalid={credentialsForm.formState.errors.password ? true : undefined}
                {...credentialsForm.register('password')}
              />
              <button
                type="button"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
              </button>
            </div>
            {credentialsForm.formState.errors.password && (
              <p className="text-xs text-destructive">{credentialsForm.formState.errors.password.message}</p>
            )}
          </div>

          <Button type="submit" className="h-11 w-full rounded-[10px] text-[15px] font-semibold" disabled={submitting || passkeyPending}>
            {submitting && <Loader2 className="animate-spin" aria-hidden />}
            {submitting ? copy.auth.submitting : copy.auth.submit}
          </Button>

          <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            或
            <span className="h-px flex-1 bg-border" />
          </div>

          <Button
            type="button"
            variant="outline"
            className="h-11 w-full rounded-[10px]"
            onClick={() => void handlePasskeyLogin()}
            disabled={passkeyPending || submitting}
          >
            {passkeyPending ? <Loader2 className="animate-spin" aria-hidden /> : <Fingerprint strokeWidth={1.75} aria-hidden />}
            {copy.auth.passkeyLogin}
          </Button>

          {/* 外部 IdP：Logto 用 LogIn、其它 OIDC 用 Network；各入口统一 outline + 前景色图标，
              不做品牌色块，否则登录页会变成「应用商店」 */}
          {(oauth?.providers?.length
            ? oauth.providers
            : oauth?.enabled ? [{ providerName: oauth.providerName }] : []
          ).map((provider) => (
            <Button
              key={provider.key ?? provider.providerName ?? 'oidc'}
              type="button"
              variant="outline"
              className="h-11 w-full rounded-[10px]"
              onClick={() => void handleOauthLogin(provider.key)}
            >
              {/logto/i.test(provider.providerName ?? '') ? <LogIn strokeWidth={1.75} aria-hidden /> : <Network strokeWidth={1.75} aria-hidden />}
              <span className="truncate">
                {copy.auth.oauthLogin}
                {provider.providerName ? ` · ${provider.providerName}` : ''}
              </span>
            </Button>
          ))}

        </form>
      ) : step === '2fa' ? (
        <form className="space-y-phi-6" onSubmit={submitTwoFactor} noValidate>
          <div className="space-y-2">
            <Label htmlFor="code">
              {useEmailCode ? '邮箱验证码' : useBackupCode ? copy.auth.backupCode : copy.auth.totpCode}
            </Label>
            <Input
              id="code"
              inputMode={useBackupCode ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              autoFocus
              placeholder={useBackupCode ? '' : copy.auth.totpPlaceholder}
              aria-invalid={twoFactorForm.formState.errors.code ? true : undefined}
              {...twoFactorForm.register('code')}
            />
            {twoFactorForm.formState.errors.code && (
              <p className="text-xs text-destructive">{twoFactorForm.formState.errors.code.message}</p>
            )}
            {hasEmailFactor && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  onClick={() => { setUseEmailCode((prev) => !prev); setCodeSent(false); }}
                >
                  {useEmailCode ? '改用身份验证器' : '改用邮箱验证码'}
                </button>
                {useEmailCode && (
                  <button
                    type="button"
                    className="text-primary underline-offset-4 hover:underline disabled:opacity-60"
                    disabled={sendingCode}
                    onClick={async () => {
                      // OAuth 模式没有密码：用回调带回的 username 发 login 用途的验证码
                      const target = oauth2faToken ? oauth2faUsername : pendingCredentials?.username;
                      if (!target) {
                        setError('登录信息不完整，请重新登录');
                        setStep('credentials');
                        return;
                      }
                      setSendingCode(true);
                      try {
                        await authApi.loginEmailCode(target);
                        setCodeSent(true);
                      } catch (err) {
                        setError(describeError(err));
                      } finally {
                        setSendingCode(false);
                      }
                    }}
                  >
                    {sendingCode ? '发送中…' : codeSent ? '重新发送' : '发送验证码'}
                  </button>
                )}
              </div>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="animate-spin" aria-hidden /> : <Smartphone strokeWidth={1.75} aria-hidden />}
            {submitting ? copy.auth.verifying : copy.auth.verify}
          </Button>

          {hasWebauthnFactor && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={passkeyPending || submitting}
              onClick={() => void submitPasskeyTwoFactor()}
            >
              {passkeyPending ? <Loader2 className="animate-spin" aria-hidden /> : <Fingerprint strokeWidth={1.75} aria-hidden />}
              使用通行密钥
            </Button>
          )}

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => { setUseBackupCode((v) => !v); setError(null); twoFactorForm.reset(); }}
            >
              {useBackupCode ? copy.auth.useTotp : copy.auth.useBackupCode}
            </button>
            <button
              type="button"
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => { setStep('credentials'); setError(null); setPendingCredentials(null); setOauth2faToken(''); setOauth2faUsername(''); }}
            >
              {copy.common.back}
            </button>
          </div>
        </form>
      ) : step === 'verify-email' ? (
        <form className="space-y-phi-6" onSubmit={submitVerifyEmail} noValidate>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              需要先验证邮箱 <span className="font-medium text-foreground">{pendingEmail || '（未填写）'}</span>，
              验证码将发送到这个地址。验证码与本次登录凭证 10 分钟内有效。
            </p>
            <Label htmlFor="verify-code">邮箱验证码</Label>
            <Input
              id="verify-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              aria-invalid={twoFactorForm.formState.errors.code ? true : undefined}
              {...twoFactorForm.register('code')}
            />
            {twoFactorForm.formState.errors.code && (
              <p className="text-xs text-destructive">{twoFactorForm.formState.errors.code.message}</p>
            )}
            <button
              type="button"
              className="text-xs text-primary underline-offset-4 hover:underline disabled:opacity-60"
              disabled={sendingCode || !pendingCredentials || !pendingToken}
              onClick={async () => {
                if (!pendingCredentials) return;
                setSendingCode(true);
                try {
                  await authApi.requestEmailVerificationCode(pendingToken);
                  setVerifyCodeSent(true);
                } catch (err) {
                  setError(describeError(err));
                } finally {
                  setSendingCode(false);
                }
              }}
            >
              {sendingCode ? '发送中…' : verifyCodeSent ? '重新发送验证码' : '发送验证码'}
            </button>
          </div>

          <Button type="submit" className="w-full" disabled={verifyPending}>
            {verifyPending ? <Loader2 className="animate-spin" aria-hidden /> : <Mail strokeWidth={1.75} aria-hidden />}
            {verifyPending ? '验证中…' : '验证并继续'}
          </Button>

          <button
            type="button"
            className="w-full text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => { setStep('credentials'); setError(null); setPendingCredentials(null); setPendingToken(''); setPendingEmail(''); }}
          >
            {copy.common.back}
          </button>
        </form>
      ) : step === 'reset-request' ? (
        <form className="space-y-phi-6" onSubmit={submitResetRequest} noValidate>
          <div className="space-y-2">
            <Label htmlFor="reset-email">{copy.auth.email}</Label>
            <Input
              id="reset-email"
              type="email"
              autoComplete="email"
              placeholder={copy.auth.emailPlaceholder}
              aria-invalid={resetRequestForm.formState.errors.email ? true : undefined}
              {...resetRequestForm.register('email')}
            />
            {resetRequestForm.formState.errors.email && (
              <p className="text-xs text-destructive">{resetRequestForm.formState.errors.email.message}</p>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="animate-spin" aria-hidden /> : <Mail strokeWidth={1.75} aria-hidden />}
            {submitting ? copy.auth.sendingCode : copy.auth.sendCode}
          </Button>

          <button
            type="button"
            className="w-full text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => { setStep('credentials'); setError(null); setNotice(null); }}
          >
            {copy.auth.backToLogin}
          </button>
        </form>
      ) : (
        <form className="space-y-phi-6" onSubmit={submitResetConfirm} noValidate>
          <div className="space-y-2">
            <Label htmlFor="reset-code">{copy.auth.code}</Label>
            <Input
              id="reset-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={copy.auth.codePlaceholder}
              aria-invalid={resetConfirmForm.formState.errors.code ? true : undefined}
              {...resetConfirmForm.register('code')}
            />
            {resetConfirmForm.formState.errors.code && (
              <p className="text-xs text-destructive">{resetConfirmForm.formState.errors.code.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="reset-password">{copy.auth.newPassword}</Label>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              placeholder={copy.auth.newPasswordPlaceholder}
              aria-invalid={resetConfirmForm.formState.errors.newPassword ? true : undefined}
              {...resetConfirmForm.register('newPassword')}
            />
            {resetConfirmForm.formState.errors.newPassword && (
              <p className="text-xs text-destructive">{resetConfirmForm.formState.errors.newPassword.message}</p>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting && <Loader2 className="animate-spin" aria-hidden />}
            {submitting ? copy.auth.resetting : copy.auth.resetSubmit}
          </Button>

          <button
            type="button"
            className="w-full text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => { setStep('reset-request'); setError(null); setNotice(null); }}
          >
            {copy.common.back}
          </button>
        </form>
      )}
    </AuthFrame>
  );
}
