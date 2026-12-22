'use client';

import { useRouter } from 'next/navigation';
import { cn } from '@/lib/cn';
import { useLocale, useT } from '@/i18n/provider';
import type { Locale } from '@/i18n/core';

/** EN | አማ toggle. Remembered per browser. */
export function LanguageSwitch({ className, inverse }: { className?: string; inverse?: boolean }) {
  const { locale, setLocale } = useLocale();
  const router = useRouter();
  const t = useT();
  const options: { value: Locale; short: string; name: string }[] = [
    { value: 'en', short: 'EN', name: t.common.language.en },
    { value: 'am', short: 'አማ', name: t.common.language.am },
  ];
  return (
    <div role="group" aria-label={t.lang.label} className={cn('inline-flex rounded-full p-0.5 text-[12.5px] font-bold', inverse ? 'bg-chalk/10 ring-1 ring-chalk/20' : 'bg-ink/[0.06]', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.value}
          aria-pressed={locale === o.value}
          aria-label={`${o.short} — ${t.lang.switchTo(o.name)}`}
          onClick={() => {
            setLocale(o.value);
            // Server-rendered parts (page title, layouts) pick the new cookie up on refresh.
            router.refresh();
          }}
          className={cn(
            'min-w-10 rounded-full px-2.5 py-1 transition',
            locale === o.value ? (inverse ? 'bg-chalk text-ink' : 'bg-ink text-chalk') : inverse ? 'text-chalk/80 hover:text-chalk' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.short}
        </button>
      ))}
    </div>
  );
}
