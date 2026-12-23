'use client';

import type { FixtureDto } from '@sceneai/shared';
import { Database } from 'lucide-react';
import { cn } from '@/lib/cn';
import { clubName, leagueName, serverText } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { ClubCrest } from './club';
import { Badge } from './ui/primitives';

function Team({ name: fallback, club, align, compact }: { name: string; club: FixtureDto['homeClub']; align: 'left' | 'right'; compact?: boolean }) {
  const { locale } = useFormat();
  const name = clubName(club, fallback, locale);
  return (
    <div className={cn('flex min-w-0 flex-1 items-center gap-2.5', align === 'right' && 'flex-row-reverse text-right')} title={name}>
      {club ? <ClubCrest club={club} size={compact ? 30 : 34} /> : <span className="size-[34px] shrink-0 rounded-full bg-chalk-2" />}
      <span className="truncate text-[14px] font-bold text-ink">{compact && club ? club.shortName : name}</span>
    </div>
  );
}

export function FixtureCard({ f, compact, className, action }: { f: FixtureDto; compact?: boolean; className?: string; action?: React.ReactNode }) {
  const live = f.status === 'LIVE' || f.status === 'HALFTIME';
  const done = f.status === 'FINISHED';
  const t = useT();
  const fmt = useFormat();
  const league = leagueName(f.leagueName, fmt.locale);
  return (
    <div className={cn('rounded-2xl bg-paper p-3.5 ring-1 ring-line', className)}>
      <div className="mb-2.5 flex items-center justify-between gap-2 text-[11.5px] font-semibold text-ink-3">
        <span className="truncate">{compact && fmt.locale === 'en' ? league.replace('Ethiopian Premier League', 'Ethiopian PL') : league}</span>
        <span className="flex items-center gap-1.5">
          {f.source.isSample &&
            (compact ? (
              <span title={t.common.sampleDataDev} aria-label={t.common.sampleData}>
                <Database className="size-3.5 text-gold" />
              </span>
            ) : (
              <Badge tone="gold" icon={<Database className="size-3" />}>
                {t.common.sampleData}
              </Badge>
            ))}
          {live ? (
            <Badge tone="flare" icon={<span aria-hidden className="size-1.5 animate-pulse-soft rounded-full bg-current" />}>
              {f.status === 'HALFTIME' ? t.fixture.ht : t.fixture.live(f.minute != null ? `${f.minute}'` : '')}
            </Badge>
          ) : done ? (
            <Badge>{t.fixture.ft}</Badge>
          ) : f.status === 'POSTPONED' || f.status === 'CANCELLED' ? (
            <Badge tone="danger">{f.status === 'POSTPONED' ? t.fixture.postponed : t.fixture.cancelled}</Badge>
          ) : (
            <span>{fmt.dayLabel(f.kickoffAt)}</span>
          )}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Team name={f.homeName} club={f.homeClub} align="left" compact={compact} />
        <div className="shrink-0 rounded-xl bg-chalk px-3 py-1.5 text-center">
          {live || done ? (
            <span className="display tabular text-[22px] text-ink">
              {f.homeScore ?? 0}–{f.awayScore ?? 0}
            </span>
          ) : (
            <span className="tabular text-[14px] font-bold text-ink">{fmt.kickoff(f.kickoffAt)}</span>
          )}
        </div>
        <Team name={f.awayName} club={f.awayClub} align="right" compact={compact} />
      </div>
      {!compact && (
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-ink-4">
          <span>
            {f.venue ? `${f.venue} · ` : ''}
            {t.fixture.source(serverText(f.source.label, fmt.locale)!)}
            {f.source.stale ? ` · ${t.fixture.stale}` : ''}
          </span>
          {action}
        </div>
      )}
    </div>
  );
}
