'use client';

import { type MeDto, safeNextPath } from '@sceneai/shared';
import { useMutation } from '@tanstack/react-query';
import { MailCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';

export function useResendVerification() {
  const toast = useToast();
  const t = useT();
  return useMutation({
    mutationFn: () => api('/auth/verify-email/resend', { method: 'POST' }),
    onSuccess: () => toast({ tone: 'success', title: t.auth.resend.toastSent, description: t.auth.resend.toastSentBody }),
    onError: (err) => toast({ tone: 'error', title: t.auth.resend.toastFailed, description: (err as Error).message }),
  });
}

/** Inline action to resend the confirmation email; used in the banner, Settings and Billing. */
export function ResendVerificationButton({ className }: { className?: string }) {
  const resend = useResendVerification();
  const t = useT();
  return (
    <button type="button" onClick={() => resend.mutate()} disabled={resend.isPending || resend.isSuccess} className={cn('font-bold text-ink underline underline-offset-2 disabled:no-underline disabled:opacity-60', className)}>
      {resend.isSuccess ? t.auth.resend.resent : resend.isPending ? t.auth.resend.sending : t.auth.resend.resendLink}
    </button>
  );
}

const DISMISS_KEY = 'rv-verify-banner-dismissed';

/** Slim reminder shown until the account's email is confirmed. Dismissal lasts for the browser session. */
export function VerifyEmailBanner({ me }: { me: MeDto }) {
  const [hidden, setHidden] = useState(true);
  const t = useT();
  useEffect(() => setHidden(sessionStorage.getItem(DISMISS_KEY) === '1'), []);
  // Someone who signs in with Telegram may have no address to confirm.
  if (!me.email || me.emailVerified || hidden) return null;
  return (
    <div role="status" className="mx-auto mt-3 flex w-full max-w-[1180px] items-start gap-3 px-4 sm:px-6 lg:mt-0 lg:px-8">
      <div className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl bg-lime/25 px-4 py-3 ring-1 ring-lime-600/30">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-ink" />
        <p className="min-w-0 flex-1 text-[14px] text-ink-2">
          <span className="font-bold text-ink">{t.auth.banner.title}</span> {t.auth.banner.body(me.email)}{' '}
          <ResendVerificationButton />
        </p>
        <button
          type="button"
          aria-label={t.auth.banner.dismiss}
          className="-m-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-ink/5 hover:text-ink"
          onClick={() => {
            sessionStorage.setItem(DISMISS_KEY, '1');
            setHidden(true);
          }}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/**
 * Resend for people who aren't signed in (sign-up, sign-in, expired links).
 * The API answers the same for every address, so the message never says
 * whether an account exists.
 */
export function RequestVerificationLink({ email, next, className }: { email?: string; next?: string | null; className?: string }) {
  const [value, setValue] = useState(email ?? '');
  const t = useT();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const send = async () => {
    setState('sending');
    try {
      await api('/auth/verify-email/request', { method: 'POST', body: { email: value.trim(), next: safeNextPath(next) ?? undefined }, noRefresh: true });
      setState('sent');
    } catch {
      setState('error');
    }
  };
  if (state === 'sent') {
    return (
      <p role="status" className={cn('text-[14px] text-ink-2', className)}>
        {t.auth.resend.sent(value.trim())}
      </p>
    );
  }
  return (
    <form
      className={cn('flex flex-wrap items-end gap-2', className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void send();
      }}
    >
      {email === undefined && (
        <label className="min-w-0 flex-1 basis-56">
          <span className="mb-1.5 block text-[13px] font-semibold text-ink-2">{t.auth.email}</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-11 w-full rounded-xl bg-white px-3.5 text-[15px] text-ink ring-1 ring-line-2 focus:outline-none focus:ring-2 focus:ring-ink"
          />
        </label>
      )}
      <button type="submit" disabled={state === 'sending'} className="h-11 rounded-full bg-ink px-5 text-[14px] font-bold text-chalk disabled:opacity-60">
        {state === 'sending' ? t.auth.resend.sending : t.auth.resend.send}
      </button>
      {state === 'error' && (
        <p role="alert" className="basis-full text-[13px] font-medium text-danger">
          {t.auth.resend.failed}
        </p>
      )}
    </form>
  );
}
