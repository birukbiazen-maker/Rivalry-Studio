import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { LanguageSwitch } from '@/components/language-switch';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { requestLocale } from '@/i18n/server';

export default async function LegalLayout({ children }: { children: ReactNode }) {
  const { locale } = await requestLocale();
  const t = pick(dict, locale);
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-5 py-4">
          <Logo />
          <LanguageSwitch />
        </div>
      </header>
      {locale === 'am' && (
        <p role="note" className="mx-auto mt-6 max-w-3xl rounded-2xl bg-gold-50 px-5 py-3 text-[14px] text-ink-2 ring-1 ring-gold/30">
          {t.legal.englishOnly}
        </p>
      )}
      {/* The legal text is English only until a reviewed Amharic version exists. */}
      <main lang="en" className="mx-auto max-w-3xl px-5 py-12 [&_h1]:display [&_h1]:text-[48px] [&_h1]:text-ink [&_h2]:mt-10 [&_h2]:text-[20px] [&_h2]:font-bold [&_li]:mt-2 [&_p]:mt-4 [&_p]:leading-relaxed [&_p]:text-ink-2 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:text-ink-2 [&_a]:font-semibold [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-2">
        {children}
        <p lang={locale} className="!mt-14 border-t border-line pt-6 text-[13px] !text-ink-4">
          {t.common.disclaimer}
        </p>
      </main>
    </div>
  );
}
