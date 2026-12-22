'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { TokenAction } from '@/components/token-action';
import { ButtonLink } from '@/components/ui/button';

export default function ConfirmEmailChange() {
  return (
    <>
      <h1 className="display text-[52px] text-ink">New email.</h1>
      <p className="mt-2 text-[15px] text-ink-3">Confirming this address for your Rivalry account.</p>
      <Suspense>
        <TokenAction
          endpoint="/auth/email-change/confirm"
          working="Confirming your new email…"
          done={
            <>
              <p className="font-semibold">Your email is changed.</p>
              <p className="mt-1 text-[14px] text-ink-2">You’re signed in here; other devices were signed out. Sign in with your new email from now on.</p>
              <ButtonLink href="/settings#email" size="lg" className="mt-4 w-full">
                Back to settings
              </ButtonLink>
            </>
          }
          failed={() => (
            <p className="mt-4 text-[14px] text-ink-3">
              Your email has not changed. <Link href="/settings#email" className="font-semibold text-ink underline">Request it again</Link> from Settings.
            </p>
          )}
        />
      </Suspense>
    </>
  );
}
