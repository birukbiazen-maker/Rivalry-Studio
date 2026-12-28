'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { RequestVerificationLink } from '@/components/verify-email';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { withNext } from '@/lib/next-path';
import { safeNextPath } from '@sceneai/shared';

function Verify() {
  const t = useT();
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const next = safeNextPath(params.get('next'));
  const qc = useQueryClient();
  const started = useRef(false);
  const [state, setState] = useState<{ status: 'working' | 'done' | 'error'; message?: string }>({ status: token ? 'working' : 'error', message: token ? undefined : t.auth.reset.missingToken });

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token }, noRefresh: true })
      .then(() => {
        setState({ status: 'done' });
        qc.removeQueries({ queryKey: ['me'] }); // whoever was here before, a guest say
      })
      .catch((err: Error) => setState({ status: 'error', message: err.message }));
  }, [token, qc]);

  if (state.status === 'working') return <p className="mt-8 text-[15px] text-ink-3" aria-busy>{t.auth.verify.working}</p>;
  if (state.status === 'done') {
    return (
      <div className="mt-8">
        <p className="flex items-center gap-2 rounded-xl bg-lime/25 px-4 py-3 text-[15px] font-semibold text-ink" role="status">
          <CheckCircle2 className="size-5" /> {t.auth.verify.done}
        </p>
        <p className="mt-3 text-[14px] text-ink-3">{t.auth.verify.signedIn}</p>
        <ButtonLink href={next ?? '/home'} size="lg" className="mt-6 w-full">
          {t.auth.verify.continue}
        </ButtonLink>
      </div>
    );
  }
  return (
    <div className="mt-8">
      <p role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
        {state.message}
      </p>
      <p className="mt-6 text-[14px] font-semibold text-ink">{t.auth.verify.newLink}</p>
      <RequestVerificationLink next={next} className="mt-2" />
      <p className="mt-6 text-[14px] text-ink-3">
        {t.auth.verify.alreadyConfirmed} <Link href={withNext('/login', next)} className="font-semibold text-ink underline">{t.auth.verify.signIn}</Link>.
      </p>
    </div>
  );
}

export default function VerifyEmailPage() {
  const t = useT();
  return (
    <>
      <h1 className="display text-[52px] text-ink">{t.auth.verify.title}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{t.auth.verify.subtitle}</p>
      <Suspense>
        <Verify />
      </Suspense>
    </>
  );
}
