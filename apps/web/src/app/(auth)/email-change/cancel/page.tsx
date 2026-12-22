'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { TokenAction } from '@/components/token-action';

export default function CancelEmailChange() {
  return (
    <>
      <h1 className="display text-[52px] text-ink">Stop the change.</h1>
      <p className="mt-2 text-[15px] text-ink-3">Keeping your account on this email address.</p>
      <Suspense>
        <TokenAction
          endpoint="/auth/email-change/cancel"
          working="Cancelling…"
          done={
            <>
              <p className="font-semibold">Cancelled. Your email stays the same.</p>
              <p className="mt-1 text-[14px] text-ink-2">
                Every device was signed out. If you didn’t ask for the change, someone may know your password: <Link href="/forgot-password" className="font-semibold text-ink underline">reset it now</Link>.
              </p>
            </>
          }
          failed={() => (
            <p className="mt-4 text-[14px] text-ink-3">
              If someone changed your email without you, <Link href="/forgot-password" className="font-semibold text-ink underline">reset your password</Link> and contact support.
            </p>
          )}
        />
      </Suspense>
    </>
  );
}
