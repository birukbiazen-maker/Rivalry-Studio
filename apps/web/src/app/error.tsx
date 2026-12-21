'use client';

import { useEffect } from 'react';
import { OfflineArt } from '@/components/illustrations';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Surface to the console for diagnostics; users see a friendly message only.
    console.error(error);
  }, [error]);
  return (
    <div className="grid min-h-[70dvh] place-items-center px-5">
      <div className="max-w-md text-center">
        <OfflineArt className="mx-auto w-40" />
        <h1 className="display mt-4 text-[44px] text-ink">VAR is checking…</h1>
        <p className="mt-2 text-[15px] text-ink-3">Something went wrong showing this page. Try again — if it keeps happening, we’re already on it.</p>
        <Button className="mt-6" onClick={reset}>
          Try again
        </Button>
      </div>
    </div>
  );
}
