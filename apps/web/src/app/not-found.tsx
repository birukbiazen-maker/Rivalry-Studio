import { PitchArt } from '@/components/illustrations';
import { Logo } from '@/components/brand';
import { ButtonLink } from '@/components/ui/button';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { requestLocale } from '@/i18n/server';

export default async function NotFound() {
  const t = pick(dict, (await requestLocale()).locale);
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <div className="max-w-md text-center">
        <Logo className="justify-center" />
        <PitchArt className="mx-auto mt-8 w-56" />
        <h1 className="display mt-6 text-[52px] text-ink">{t.errorPage.notFoundTitle}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{t.errorPage.notFoundBody}</p>
        <div className="mt-6 flex justify-center gap-2">
          <ButtonLink href="/home">{t.errorPage.toFeed}</ButtonLink>
          <ButtonLink href="/" variant="secondary">
            {t.errorPage.homePage}
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
