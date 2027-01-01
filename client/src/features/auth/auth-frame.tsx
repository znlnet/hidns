import type { ReactNode } from 'react';
import { LogoBadge } from '../../ui/logo';

export function AuthFrame({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#eff5fa] px-4 py-8 dark:bg-background">
      <section className="w-full max-w-[412px] rounded-[18px] border border-border bg-card px-6 py-8 text-card-foreground shadow-[0_8px_32px_-12px_rgba(22,55,84,0.16)] sm:px-8">
        <header className="mb-7 text-center">
          <div className="flex items-center justify-center gap-2.5">
            <LogoBadge size={40} />
            <span className="text-[28px] font-bold leading-none tracking-tight">HiDNS</span>
          </div>
          <h1 className={title ? 'mt-5 text-xl font-semibold' : 'sr-only'}>{title || '登录 HiDNS'}</h1>
        </header>
        {children}
      </section>
    </main>
  );
}
