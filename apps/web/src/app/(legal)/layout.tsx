import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { DISCLAIMER } from '@rivalry/shared';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto max-w-3xl px-5 py-4">
          <Logo />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12 [&_h1]:display [&_h1]:text-[48px] [&_h1]:text-ink [&_h2]:mt-10 [&_h2]:text-[20px] [&_h2]:font-bold [&_li]:mt-2 [&_p]:mt-4 [&_p]:leading-relaxed [&_p]:text-ink-2 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:text-ink-2 [&_a]:font-semibold [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-2">
        {children}
        <p className="!mt-14 border-t border-line pt-6 text-[13px] !text-ink-4">{DISCLAIMER}</p>
      </main>
    </div>
  );
}
