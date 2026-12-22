'use client';

import { useEffect } from 'react';
import { OfflineArt } from '@/components/illustrations';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n/provider';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    // Surface to the console for diagnostics; users see a friendly message only.
    console.error(error);
  }, [error]);
  return (
    <div className="grid min-h-[70dvh] place-items-center px-5">
      <div className="max-w-md text-center">
        <OfflineArt className="mx-auto w-40" />
        <h1 className="display mt-4 text-[44px] text-ink">{t.errorPage.errorTitle}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{t.errorPage.errorBody}</p>
        <Button className="mt-6" onClick={reset}>
          {t.common.tryAgain}
        </Button>
      </div>
    </div>
  );
}
