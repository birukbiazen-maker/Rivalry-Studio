'use client';

import { useCallback, useMemo } from 'react';
import { useLocale } from './provider';

/** Country names in the interface language (Intl.DisplayNames), with the English name as fallback. */
export function useRegionName() {
  const { locale } = useLocale();
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale === 'am' ? 'am' : 'en'], { type: 'region' });
    } catch {
      return null;
    }
  }, [locale]);
  return useCallback(
    (code: string, fallback: string) => {
      if (locale === 'en' || !names) return fallback;
      if (code === 'OTHER') return 'ሌላ ቦታ';
      try {
        return names.of(code) ?? fallback;
      } catch {
        return fallback; // not a region code (e.g. "Other")
      }
    },
    [names, locale],
  );
}
