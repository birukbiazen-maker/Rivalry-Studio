'use client';

import type { MeDto } from '@rivalry/shared';
import { useMutation } from '@tanstack/react-query';
import { MailCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

export function useResendVerification() {
  const toast = useToast();
  return useMutation({
    mutationFn: () => api('/auth/verify-email/resend', { method: 'POST' }),
    onSuccess: () => toast({ tone: 'success', title: 'Link sent', description: 'Check your inbox (and spam folder).' }),
    onError: (err) => toast({ tone: 'error', title: 'Couldn’t send the link', description: (err as Error).message }),
  });
}

/** Inline action to resend the confirmation email; used in the banner, Settings and Billing. */
export function ResendVerificationButton({ className }: { className?: string }) {
  const resend = useResendVerification();
  return (
    <button type="button" onClick={() => resend.mutate()} disabled={resend.isPending || resend.isSuccess} className={cn('font-bold text-ink underline underline-offset-2 disabled:no-underline disabled:opacity-60', className)}>
      {resend.isSuccess ? 'Sent' : resend.isPending ? 'Sending…' : 'Resend link'}
    </button>
  );
}

const DISMISS_KEY = 'rv-verify-banner-dismissed';

/** Slim reminder shown until the account's email is confirmed. Dismissal lasts for the browser session. */
export function VerifyEmailBanner({ me }: { me: MeDto }) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(sessionStorage.getItem(DISMISS_KEY) === '1'), []);
  if (me.emailVerified || hidden) return null;
  return (
    <div role="status" className="mx-auto mt-3 flex w-full max-w-[1180px] items-start gap-3 px-4 sm:px-6 lg:mt-0 lg:px-8">
      <div className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl bg-lime/25 px-4 py-3 ring-1 ring-lime-600/30">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-ink" />
        <p className="min-w-0 flex-1 text-[14px] text-ink-2">
          <span className="font-bold text-ink">Confirm your email.</span> We sent a link to <span className="break-words font-semibold text-ink">{me.email}</span>. You need it to buy credits and get email updates.{' '}
          <ResendVerificationButton />
        </p>
        <button
          type="button"
          aria-label="Dismiss"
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
