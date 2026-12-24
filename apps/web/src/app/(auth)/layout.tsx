import type { ReactNode } from 'react';
import { Logo, LogoMark } from '@/components/brand';
import { MemePreview } from '@/components/meme-preview';
import { DEFAULT_MEME_SPEC } from '@sceneai/shared';
import { LanguageSwitch } from '@/components/language-switch';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { requestLocale } from '@/i18n/server';

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const { locale } = await requestLocale();
  const t = pick(dict, locale);
  const other = pick(dict, locale === 'am' ? 'en' : 'am');
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(480px,0.9fr)]">
      <aside className="relative hidden overflow-hidden bg-pitch p-10 text-chalk lg:flex lg:flex-col">
        <div className="pitch-lines absolute inset-0" aria-hidden />
        <div className="relative">
          <Logo inverse />
        </div>
        <div className="relative my-auto">
          <div className="mx-auto w-[min(420px,80%)] -rotate-3 rounded-[28px] bg-ink p-3 shadow-[var(--shadow-pop)]">
            <MemePreview
              className="aspect-square overflow-hidden rounded-[20px]"
              spec={{ ...DEFAULT_MEME_SPEC, template: 'split_derby', topText: t.auth.demoTop, bottomText: t.auth.demoBottom, primaryColor: '#F2B705', secondaryColor: '#6B3E26', homeLabel: 'SGE', awayLabel: 'BUN', font: locale === 'am' ? 'noto_ethiopic' : DEFAULT_MEME_SPEC.font }}
            />
          </div>
          <blockquote className="mx-auto mt-10 max-w-md text-center">
            <p className="display text-[40px] leading-[0.95]">{t.auth.sideQuote}</p>
            <p className="mt-3 text-[17px] text-chalk/80" lang={locale === 'am' ? 'en' : 'am'}>
              {other.auth.sideQuote}
            </p>
          </blockquote>
        </div>
        <p className="relative text-[12px] text-chalk/60">{t.common.independent}</p>
      </aside>
      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between gap-3">
          <span className="lg:hidden">
            <Logo />
          </span>
          <LanguageSwitch className="ml-auto" />
        </div>
        <div className="mx-auto my-auto w-full max-w-[420px] py-10">{children}</div>
        <div className="flex items-center justify-center gap-2 text-[12px] text-ink-4">
          <LogoMark size={16} /> {t.common.heatNotHate}
        </div>
      </main>
    </div>
  );
}
