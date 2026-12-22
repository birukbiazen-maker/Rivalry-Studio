'use client';

import { type ClubDto, crestSvg } from '@rivalry/shared';
import { Check, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from '@/lib/cn';
import { useLocale, useT } from '@/i18n/provider';
import { leagueName } from '@/i18n/data';

type CrestClub = Pick<ClubDto, 'shortName' | 'primaryColor' | 'secondaryColor' | 'crestPattern'>;

/** Original generated crest (never an official club logo). */
export function ClubCrest({ club, size = 40, className }: { club: CrestClub; size?: number; className?: string }) {
  const svg = useMemo(() => crestSvg({ shortName: club.shortName, primaryColor: club.primaryColor, secondaryColor: club.secondaryColor, pattern: club.crestPattern }, size), [club, size]);
  return <span className={cn('inline-block shrink-0', className)} style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function ClubChip({ club, className }: { club: CrestClub & { name: string }; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full bg-paper py-0.5 pl-0.5 pr-2.5 text-[12px] font-semibold text-ink ring-1 ring-line', className)}>
      <ClubCrest club={club} size={20} />
      {club.name}
    </span>
  );
}

export function ClubPicker({
  clubs,
  selected,
  onToggle,
  exclude = [],
  max = 1,
  language: languageProp,
}: {
  clubs: ClubDto[];
  selected: string[];
  onToggle: (id: string) => void;
  exclude?: string[];
  max?: number;
  language?: 'en' | 'am';
}) {
  const [q, setQ] = useState('');
  const t = useT();
  const { locale } = useLocale();
  const language = languageProp ?? locale;
  const leagues = useMemo(() => {
    const term = q.trim().toLowerCase();
    const filtered = clubs.filter((c) => !term || [c.name, c.nameAm, c.nickname, c.city, c.shortName].some((v) => v?.toLowerCase().includes(term)));
    const map = new Map<string, ClubDto[]>();
    for (const c of filtered) map.set(c.leagueName, [...(map.get(c.leagueName) ?? []), c]);
    return [...map.entries()];
  }, [clubs, q]);
  const full = selected.length >= max;
  return (
    <div>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.clubs.search}
          aria-label={t.clubs.searchLabel}
          className="h-12 w-full rounded-xl bg-white pl-10 pr-4 text-[15px] ring-1 ring-line-2 placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-ink"
        />
      </div>
      {leagues.length === 0 && <p className="py-8 text-center text-[14px] text-ink-3">{t.clubs.noMatch(q)}</p>}
      <div className="space-y-6">
        {leagues.map(([league, list]) => (
          <section key={league}>
            <h3 className="eyebrow mb-2.5 text-ink-3">{leagueName(league, language)}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((c) => {
                const on = selected.includes(c.id);
                const blocked = exclude.includes(c.id);
                const disabled = blocked || (!on && full && max > 1);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    disabled={disabled}
                    onClick={() => onToggle(c.id)}
                    className={cn(
                      'group relative flex items-center gap-2.5 rounded-2xl bg-paper p-2.5 pr-3 text-left ring-1 transition',
                      on ? 'ring-2 ring-ink shadow-[var(--shadow-lift)]' : 'ring-line hover:ring-ink-3',
                      disabled && 'opacity-40',
                    )}
                    style={on ? { boxShadow: `inset 4px 0 0 ${c.primaryColor}` } : undefined}
                  >
                    <ClubCrest club={c} size={36} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-bold text-ink">{language === 'am' && c.nameAm ? c.nameAm : c.name}</span>
                      <span className="block truncate text-[11.5px] text-ink-3">{blocked ? t.clubs.yourClub : (language === 'am' ? c.nicknameAm : c.nickname) ?? c.city}</span>
                    </span>
                    {on && (
                      <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-lime text-ink">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
