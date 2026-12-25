'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';

/**
 * Runs a one-shot POST with the `token` from the URL (emailed links), once,
 * and renders the result. Used by the email-change confirm and cancel pages.
 */
export function TokenAction({ endpoint, working, done, failed }: { endpoint: string; working: string; done: ReactNode | ((result: { undone?: boolean }) => ReactNode); failed: (message: string) => ReactNode }) {
  const token = useSearchParams().get('token') ?? '';
  const qc = useQueryClient();
  const t = useT();
  const started = useRef(false);
  const [state, setState] = useState<{ status: 'working' | 'done' | 'error'; message?: string; result?: { undone?: boolean } }>({ status: token ? 'working' : 'error', message: token ? undefined : t.auth.emailChange.missingToken });

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api<{ undone?: boolean }>(endpoint, { method: 'POST', body: { token }, noRefresh: true })
      .then((result) => {
        setState({ status: 'done', result });
        void qc.invalidateQueries({ queryKey: ['me'] });
      })
      .catch((err: Error) => setState({ status: 'error', message: err.message }));
  }, [token, endpoint, qc]);

  if (state.status === 'working') return <p className="mt-8 text-[15px] text-ink-3" aria-busy>{working}</p>;
  if (state.status === 'done') {
    return (
      <div className="mt-8">
        <div className="flex items-start gap-2 rounded-xl bg-lime/25 px-4 py-3 text-[15px] text-ink" role="status">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
          <div>{typeof done === 'function' ? done(state.result ?? {}) : done}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-8">
      <p role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
        {state.message}
      </p>
      {failed(state.message ?? '')}
    </div>
  );
}
