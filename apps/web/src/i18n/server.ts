import { cookies, headers } from 'next/headers';
import { fromAcceptLanguage, isLocale, type Locale, LOCALE_COOKIE } from './core';

/** The interface language for this request: the person's choice, else their browser's. */
export async function requestLocale(): Promise<{ locale: Locale; chosen: boolean }> {
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(c)) return { locale: c, chosen: true };
  return { locale: fromAcceptLanguage((await headers()).get('accept-language')), chosen: false };
}
