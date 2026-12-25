'use client';

import type { PredictionMatchesDto } from '@sceneai/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { TrophyArt } from '@/components/illustrations';
import { MatchList, StartLeagueDialog, usePredictions, WeekNav } from '@/components/predictions';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { leagueName } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { api } from '@/lib/api';

export default function PredictionsPage() {
  return (
    <Suspense>
      <Predictions />
    </Suspense>
  );
}

function Predictions() {
  const t = useT().predictions;
  const { locale } = useFormat();
  const router = useRouter();
  const week = useSearchParams().get('week');
  const [starting, setStarting] = useState(false);
  const q = usePredictions();
  const inOne = !!q.data?.leagues.length;
  const matches = useQuery({ queryKey: ['predictions', 'matches', week], queryFn: () => api<PredictionMatchesDto>(`/predictions/matches${week ? `?week=${encodeURIComponent(week)}` : ''}`), enabled: inOne, placeholderData: (before) => before });
  const canStart = !!q.data?.competitions.length;
  const start = (
    <Button variant="accent" icon={<Plus className="size-4" aria-hidden />} disabled={!canStart} onClick={() => setStarting(true)}>
      {t.start}
    </Button>
  );
  return (
    <div className="space-y-8">
      <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-chalk sm:p-8">
        <div className="pitch-lines absolute inset-0 opacity-50" aria-hidden />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="flex-1">
            <div className="eyebrow text-lime">{t.eyebrow}</div>
            <h1 className="display mt-1 text-[40px] sm:text-[56px]">{t.title}</h1>
            <p className="mt-2 max-w-lg text-[15px] text-chalk/75">{t.intro}</p>
            {q.data && <div className="mt-5">{start}</div>}
            {q.data && !canStart && <p className="mt-3 text-[13.5px] text-chalk/75">{t.noMatches}</p>}
          </div>
          <TrophyArt className="hidden w-44 shrink-0 sm:block" />
        </div>
      </div>

      {q.isPending ? (
        <Skeleton className="h-48 rounded-3xl" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !inOne ? (
        <ol className="grid gap-3 sm:grid-cols-3">
          {(['start', 'invite', 'guess'] as const).map((s, i) => (
            <li key={s} className="rounded-2xl bg-paper p-5 ring-1 ring-line">
              <span className="display text-[34px] leading-none text-pitch">{i + 1}</span>
              <h2 className="mt-2 text-[16px] font-bold text-ink">{t.steps[s].title}</h2>
              <p className="mt-1 text-[14px] text-ink-3">{t.steps[s].body}</p>
            </li>
          ))}
        </ol>
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-[18px] font-bold text-ink">{t.mine}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {q.data.leagues.map((l) => (
                <li key={l.id}>
                  <Link href={`/predictions/${l.id}`} className="flex h-full items-center gap-3 rounded-2xl bg-paper p-4 ring-1 ring-line transition hover:ring-ink">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-bold text-ink">{l.name}</span>
                      <span className="block text-[13px] text-ink-3">
                        {leagueName(l.competition.name, locale)} · {t.members(l.members)}
                      </span>
                      <span className="mt-1.5 block text-[14px] font-semibold text-ink-2">{l.me ? t.place(l.me.rank, l.me.points) : t.noPlace}</span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-ink-4" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[18px] font-bold text-ink">{t.matches}</h2>
              {matches.data && <WeekNav week={matches.data.week} onChange={(w) => router.replace(`/predictions?week=${w}`, { scroll: false })} />}
            </div>
            <p className="mb-4 text-[13.5px] text-ink-3">
              {t.points} {t.everywhere}
            </p>
            {matches.data ? <MatchList matches={matches.data.matches} /> : matches.error ? <ErrorState error={matches.error} onRetry={() => void matches.refetch()} /> : <Skeleton className="h-72 rounded-3xl" />}
          </section>
        </>
      )}
      <p className="text-[12.5px] text-ink-3">{t.forFun}</p>
      <StartLeagueDialog open={starting} onOpenChange={setStarting} competitions={q.data?.competitions ?? []} />
    </div>
  );
}
