'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { RequestVerificationLink } from '@/components/verify-email';
import { api } from '@/lib/api';

function Verify() {
  const token = useSearchParams().get('token') ?? '';
  const qc = useQueryClient();
  const started = useRef(false);
  const [state, setState] = useState<{ status: 'working' | 'done' | 'error'; message?: string }>({ status: token ? 'working' : 'error', message: token ? undefined : 'This link is missing its token.' });

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token }, noRefresh: true })
      .then(() => {
        setState({ status: 'done' });
        void qc.invalidateQueries({ queryKey: ['me'] });
      })
      .catch((err: Error) => setState({ status: 'error', message: err.message }));
  }, [token, qc]);

  if (state.status === 'working') return <p className="mt-8 text-[15px] text-ink-3" aria-busy>Confirming your email…</p>;
  if (state.status === 'done') {
    return (
      <div className="mt-8">
        <p className="flex items-center gap-2 rounded-xl bg-lime/25 px-4 py-3 text-[15px] font-semibold text-ink" role="status">
          <CheckCircle2 className="size-5" /> Your email is confirmed.
        </p>
        <p className="mt-3 text-[14px] text-ink-3">You’re signed in. Next: pick your club and your rivals.</p>
        <ButtonLink href="/home" size="lg" className="mt-6 w-full">
          Continue
        </ButtonLink>
      </div>
    );
  }
  return (
    <div className="mt-8">
      <p role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
        {state.message}
      </p>
      <p className="mt-6 text-[14px] font-semibold text-ink">Get a new link</p>
      <RequestVerificationLink className="mt-2" />
      <p className="mt-6 text-[14px] text-ink-3">
        Already confirmed? <Link href="/login" className="font-semibold text-ink underline">Sign in</Link>.
      </p>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <>
      <h1 className="display text-[52px] text-ink">Confirm email.</h1>
      <p className="mt-2 text-[15px] text-ink-3">One tap and you’re set for receipts and updates.</p>
      <Suspense>
        <Verify />
      </Suspense>
    </>
  );
}
