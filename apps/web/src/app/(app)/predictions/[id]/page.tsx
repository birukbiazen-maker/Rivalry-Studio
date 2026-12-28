'use client';

import { type PredictionLeagueDto, weekRange } from '@sceneai/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Settings2, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { LeagueSettings } from '@/components/league-settings';
import { LeagueTable, MatchList, WeekNav, WeekResult } from '@/components/predictions';
import { ShareLink } from '@/components/share-link';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { leagueName } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';

export default function LeaguePage() {
  return (
    <Suspense>
      <League />
    </Suspense>
  );
}

function League() {
  const t = useT().predictions;
  const fmt = useFormat();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const week = useSearchParams().get('week');
  const [part, setPart] = useState<'matches' | 'table'>('matches');
  const [span, setSpan] = useState<'week' | 'all'>('week');
  const [inviting, setInviting] = useState(false);
  const [managing, setManaging] = useState(false);
  const q = useQuery({
    queryKey: ['predictions', 'league', id, week],
    queryFn: () => api<PredictionLeagueDto>(`/predictions/leagues/${encodeURIComponent(id)}${week ? `?week=${encodeURIComponent(week)}` : ''}`),
    placeholderData: (before) => before,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500 && e.status > 0) && n < 2,
  });
  const l = q.data;
  if (q.error instanceof ApiError && q.error.status === 404) {
    return (
      <Card className="mx-auto max-w-md p-6 text-center">
        <h1 className="display text-[34px] text-ink">{t.gone}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{t.goneBody}</p>
        <ButtonLink href="/predictions" variant="secondary" className="mt-5">
          {t.allLeagues}
        </ButtonLink>
      </Card>
    );
  }
  if (!l) return q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton className="h-96 rounded-3xl" />;
  const link = <ShareLink path={`/league/${l.token}`} label={t.link} text={t.sendText(l.name)} />;
  const days = (w: string) => fmt.dayRange(weekRange(w).from.toISOString(), new Date(weekRange(w).to.getTime() - 1).toISOString());
  return (
    <div className="space-y-6">
      <div>
        <Link href="/predictions" className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-ink-3 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden /> {t.allLeagues}
        </Link>
        <div className="mt-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="display text-[36px] leading-[1.05] text-ink [overflow-wrap:anywhere] sm:text-[48px]">{l.name}</h1>
            <p className="mt-1.5 text-[14px] text-ink-3">
              {leagueName(l.competition.name, fmt.locale)} · {t.members(l.members)}
              {!l.owner && ` · ${t.runBy(l.ownerName)}`}
            </p>
          </div>
          <IconButton label={t.manage} variant="secondary" onClick={() => setManaging(true)}>
            <Settings2 className="size-5" />
          </IconButton>
        </div>
        {l.members > 1 && (
          <Button variant="secondary" size="sm" className="mt-3" icon={<UserPlus className="size-4" aria-hidden />} onClick={() => setInviting(true)}>
            {t.invite}
          </Button>
        )}
      </div>

      {l.members === 1 && (
        <section className="rounded-[24px] bg-lime-50 p-5 ring-1 ring-lime">
          <h2 className="text-[18px] font-bold text-ink">{t.inviteTitle}</h2>
          <p className="mb-3 mt-1 text-[14px] text-ink-2">{t.inviteBody}</p>
          {link}
        </section>
      )}
      {l.result && <WeekResult league={l} result={l.result} days={days(l.result.week)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel={l.name}
          className="lg:hidden"
          value={part}
          onChange={setPart}
          options={[
            { value: 'matches', label: t.matches },
            { value: 'table', label: t.table },
          ]}
        />
        <WeekNav week={l.week} onChange={(w) => router.replace(`/predictions/${id}?week=${w}`, { scroll: false })} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label={t.matches} className={cn(part !== 'matches' && 'max-lg:hidden')}>
          <MatchList matches={l.matches} />
        </section>
        <section aria-label={t.table} className={cn('space-y-3', part !== 'table' && 'max-lg:hidden')}>
          <Segmented
            ariaLabel={t.table}
            size="sm"
            value={span}
            onChange={setSpan}
            options={[
              { value: 'week', label: days(l.week.week) },
              { value: 'all', label: t.allWeeks },
            ]}
          />
          <LeagueTable rows={span === 'week' ? l.weekTable : l.table} label={span === 'week' ? days(l.week.week) : t.allWeeks} />
          <p className="text-[12.5px] text-ink-3">
            {t.points} {t.forFun}
          </p>
        </section>
      </div>

      <Dialog open={inviting} onOpenChange={setInviting} size="sm" title={t.invite} description={t.inviteBody}>
        <div className="pb-5 pt-2">{link}</div>
      </Dialog>
      <LeagueSettings league={l} open={managing} onOpenChange={setManaging} />
    </div>
  );
}
