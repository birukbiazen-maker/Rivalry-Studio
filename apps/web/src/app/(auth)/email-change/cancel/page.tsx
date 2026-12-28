'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { TokenAction } from '@/components/token-action';
import { useT } from '@/i18n/provider';

export default function CancelEmailChange() {
  const t = useT();
  return (
    <>
      <h1 className="display text-[52px] text-ink">{t.auth.emailChange.cancelTitle}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{t.auth.emailChange.cancelSubtitle}</p>
      <Suspense>
        <TokenAction
          endpoint="/auth/email-change/cancel"
          working={t.auth.emailChange.cancelling}
          done={({ undone }) => (
            <>
              <p className="font-semibold">{undone ? t.auth.emailChange.undone : t.auth.emailChange.cancelled}</p>
              <p className="mt-1 text-[14px] text-ink-2">
                {undone ? t.auth.emailChange.undoneBody : t.auth.emailChange.cancelledBody}{' '}
                <Link href="/forgot-password" className="font-semibold text-ink underline">{undone ? t.auth.emailChange.sendAgain : t.auth.emailChange.resetNow}</Link>.
              </p>
            </>
          )}
          failed={() => (
            <p className="mt-4 text-[14px] text-ink-3">
              {t.auth.emailChange.stolenHelp} <Link href="/forgot-password" className="font-semibold text-ink underline">{t.auth.emailChange.resetPassword}</Link> {t.auth.emailChange.contactSupport}
            </p>
          )}
        />
      </Suspense>
    </>
  );
}
