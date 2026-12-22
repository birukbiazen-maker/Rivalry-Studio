'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { TokenAction } from '@/components/token-action';
import { ButtonLink } from '@/components/ui/button';
import { useT } from '@/i18n/provider';

export default function ConfirmEmailChange() {
  const t = useT();
  return (
    <>
      <h1 className="display text-[52px] text-ink">{t.auth.emailChange.confirmTitle}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{t.auth.emailChange.confirmSubtitle}</p>
      <Suspense>
        <TokenAction
          endpoint="/auth/email-change/confirm"
          working={t.auth.emailChange.confirming}
          done={
            <>
              <p className="font-semibold">{t.auth.emailChange.changed}</p>
              <p className="mt-1 text-[14px] text-ink-2">{t.auth.emailChange.changedBody}</p>
              <ButtonLink href="/settings#email" size="lg" className="mt-4 w-full">
                {t.auth.emailChange.backToSettings}
              </ButtonLink>
            </>
          }
          failed={() => (
            <p className="mt-4 text-[14px] text-ink-3">
              {t.auth.emailChange.notChanged} <Link href="/settings#email" className="font-semibold text-ink underline">{t.auth.emailChange.requestAgain}</Link> {t.auth.emailChange.fromSettings}
            </p>
          )}
        />
      </Suspense>
    </>
  );
}
