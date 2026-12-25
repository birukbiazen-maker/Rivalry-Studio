'use client';

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { type Locale, LOCALE_COOKIE, pick } from './core';
import { setClientLocale } from './client-locale';
import { type AppMessages, dict } from './dict';
import * as f from './format';
import { localizeValidation } from './errors';

interface I18n {
  locale: Locale;
  t: AppMessages;
  /** True once the person chose a language (cookie set), so the profile default no longer applies. */
  chosen: boolean;
  setLocale: (l: Locale) => void;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ initialLocale, chosen: initiallyChosen, children }: { initialLocale: Locale; chosen: boolean; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [chosen, setChosen] = useState(initiallyChosen);
  setClientLocale(locale);
  useEffect(() => {
    setClientLocale(locale);
    document.documentElement.lang = locale;
  }, [locale]);
  const setLocale = useCallback((l: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${l}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setChosen(true);
    setLocaleState(l);
  }, []);
  const t = useMemo(() => pick(dict, locale), [locale]);
  const value = useMemo(() => ({ locale, t, chosen, setLocale }), [locale, t, chosen, setLocale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}

export const useT = () => useI18n().t;
export const useLocale = () => {
  const { locale, setLocale, chosen } = useI18n();
  return { locale, setLocale, chosen };
};

/** Locale-bound formatting helpers. */
export function useFormat() {
  const { locale } = useI18n();
  return useMemo(
    () => ({
      locale,
      kickoff: (iso: string, o?: { withDay?: boolean }) => f.kickoff(iso, locale, o),
      dayLabel: (iso: string) => f.dayLabel(iso, locale),
      dayRange: (from: string, to: string) => f.dayRange(from, to, locale),
      fullDay: (iso: string) => f.fullDay(iso, locale),
      dayAndTime: (iso: string) => f.dayAndTime(iso, locale),
      shortDate: (iso: string | Date) => f.shortDate(iso, locale),
      longDate: (iso: string | Date) => f.longDate(iso, locale),
      monthYear: (iso: string | Date) => f.monthYear(iso, locale),
      dateTime: (iso: string | Date) => f.dateTime(iso, locale),
      countdown: (iso: string, now?: number) => f.countdown(iso, locale, now),
      timeAgo: (d: string | Date) => f.timeAgo(d, locale),
      money: (cents: number, currency: 'ETB' | 'USD') => f.money(cents, currency, locale),
      validation: (msg: string | undefined) => localizeValidation(msg, locale),
    }),
    [locale],
  );
}
