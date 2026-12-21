'use client';

import type { ChallengeDto, LeaderboardRowDto } from '@rivalry/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ChallengeCard } from '@/components/challenge-card';
import { ClubCrest } from '@/components/club';
import { CreateBattleDialog } from '@/components/create-battle-dialog';
import { TrophyArt, VersusArt } from '@/components/illustrations';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Avatar, Card, SectionTitle, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';

function Leaderboard() {
  const me = useMe();
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('week');
  const [scope, setScope] = useState<'global' | 'club'>('global');
  const clubId = scope === 'club' ? me.data?.favoriteClub?.id : undefined;
  const q = useQuery({
    queryKey: ['leaderboard', period, scope, clubId],
    queryFn: () => api<{ rows: LeaderboardRowDto[]; me: { rank: number | null; points: number } | null; periodKey: string }>(`/leaderboards?period=${period}${clubId ? `&clubId=${clubId}` : ''}`),
  });
  return (
    <section id="leaderboard" className="scroll-mt-24">
      <SectionTitle eyebrow="Fan rankings" title="Leaderboard" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Segmented
          ariaLabel="Period"
          size="sm"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'week', label: 'This week' },
            { value: 'month', label: 'This month' },
            { value: 'all', label: 'All-time' },
          ]}
        />
        <Segmented
          ariaLabel="Scope"
          size="sm"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'global', label: 'Everyone' },
            { value: 'club', label: me.data?.favoriteClub ? `${me.data.favoriteClub.shortName} fans` : 'My club' },
          ]}
        />
      </div>
      <Card className="overflow-hidden">
        {q.isLoading ? (
          <Skeleton className="m-4 h-64" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data?.rows.length ? (
          <div className="p-8 text-center text-[14px] text-ink-3">No points yet for this period. Post, enter battles and vote to get on the board.</div>
        ) : (
          <ol>
            {q.data.rows.map((r) => (
              <li key={r.user.id} className={cn('flex items-center gap-3 border-b border-line px-4 py-3 last:border-0', r.user.id === me.data?.id && 'bg-lime-50')}>
                <span className={cn('display w-8 text-center text-[22px] tabular', r.rank <= 3 ? 'text-ink' : 'text-ink-4')}>{r.rank}</span>
                <Avatar src={r.user.avatarUrl} name={r.user.displayName} size={36} ring={r.user.favoriteClub?.primaryColor} />
                <Link href={`/u/${r.user.username}`} className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-bold text-ink hover:underline">{r.user.displayName}</span>
                  <span className="block text-[12px] text-ink-3">Level {r.user.level}</span>
                </Link>
                {r.user.favoriteClub && <ClubCrest club={r.user.favoriteClub} size={24} />}
                <span className="w-16 text-right text-[15px] font-bold tabular text-ink">{r.points}</span>
              </li>
            ))}
          </ol>
        )}
        {q.data?.me && (
          <div className="border-t border-line bg-chalk px-4 py-3 text-[13px] font-semibold text-ink-2">
            Your position: {q.data.me.rank ? `#${q.data.me.rank}` : 'not ranked yet'} · {q.data.me.points} pts
          </div>
        )}
      </Card>
    </section>
  );
}

export default function Battles() {
  const me = useMe();
  const [phase, setPhase] = useState<'active' | 'upcoming' | 'completed'>('active');
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['challenges', phase], queryFn: () => api<ChallengeDto[]>(`/challenges?phase=${phase}`) });
  const staff = me.data?.role === 'ADMIN' || me.data?.role === 'MODERATOR';
  return (
    <div className="space-y-12">
      <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-chalk sm:p-8">
        <div className="pitch-lines absolute inset-0 opacity-50" aria-hidden />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="flex-1">
            <div className="eyebrow text-lime">Derby battles</div>
            <h1 className="display mt-1 text-[44px] sm:text-[56px]">Settle it in public.</h1>
            <p className="mt-2 max-w-lg text-[15px] text-chalk/75">Predict scores, post the funniest content, vote for the best. Points and badges only — never money.</p>
          </div>
          <VersusArt className="w-44 shrink-0" />
        </div>
      </div>

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Segmented
            ariaLabel="Battles"
            value={phase}
            onChange={setPhase}
            options={[
              { value: 'active', label: 'Live' },
              { value: 'upcoming', label: 'Upcoming' },
              { value: 'completed', label: 'Results' },
            ]}
          />
          {staff && (
            <Button variant="primary" size="sm" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              New battle
            </Button>
          )}
        </div>
        {q.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-64 rounded-[var(--radius-card)]" />
            ))}
          </div>
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !q.data?.length ? (
          <EmptyState art={phase === 'completed' ? <TrophyArt /> : <VersusArt />} title={phase === 'completed' ? 'No results yet' : 'No battles here right now'} body={phase === 'active' ? 'New battles open around big matches. Community admins can run their own too.' : 'Check back soon — battles appear here before they open.'} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {q.data.map((c) => (
              <ChallengeCard key={c.id} c={c} />
            ))}
          </div>
        )}
      </section>

      <Leaderboard />
      <p className="flex items-center gap-2 text-[12.5px] text-ink-4">
        <Trophy className="size-4" /> Points: post +10 · reaction received +1 · battle entry +15 · vote +2 · exact score +50 · right result +20 · battle prizes split 100/60/30%.
      </p>
      <CreateBattleDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
