'use client';

import type { ChallengeDto, FixturesResponse, LeaderboardRowDto, Paginated, PostDto } from '@rivalry/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowRight, Sparkles, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ChallengeCard } from '@/components/challenge-card';
import { ClubCrest } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { MegaphoneArt } from '@/components/illustrations';
import { PostCard } from '@/components/post-card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Avatar, Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/states';
import { api } from '@/lib/api';
import { countdown, kickoff } from '@/lib/format';
import { useMe } from '@/lib/hooks';

type Tab = 'for_you' | 'following' | 'latest';

function MatchdayHero() {
  const me = useMe();
  const club = me.data?.favoriteClub;
  const q = useQuery({
    queryKey: ['fixtures', 'mine', club?.id],
    queryFn: () => api<FixturesResponse>(`/football/fixtures?window=upcoming&limit=3${club ? `&clubId=${club.id}` : ''}`),
    enabled: !!me.data,
  });
  const next = q.data?.fixtures[0];
  if (q.isLoading) return <Skeleton className="h-44 rounded-[28px]" />;
  const opponent = next ? (next.homeClub?.id === club?.id ? next.awayClub : next.homeClub) : null;
  return (
    <div className="relative overflow-hidden rounded-[28px] bg-ink text-chalk shadow-[var(--shadow-lift)]">
      <div className="pitch-lines absolute inset-0 opacity-60" aria-hidden />
      {club && <div className="absolute -right-10 -top-16 size-64 rounded-full opacity-30 blur-2xl" style={{ background: club.primaryColor }} aria-hidden />}
      <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-7">
        <div className="flex-1">
          <div className="eyebrow text-lime">{next ? (next.status === 'LIVE' ? 'Live now' : `Next up · ${countdown(next.kickoffAt)}`) : 'Matchday'}</div>
          {next ? (
            <>
              <h1 className="display mt-2 text-[34px] sm:text-[44px]">
                {next.homeName} <span className="text-lime">v</span> {next.awayName}
              </h1>
              <p className="mt-1 text-[14px] text-chalk/70">
                {next.leagueName} · {kickoff(next.kickoffAt, { withDay: true })} Addis time{next.source.isSample ? ' · sample data' : ''}
              </p>
            </>
          ) : (
            <>
              <h1 className="display mt-2 text-[34px] sm:text-[44px]">No fixture on the board.</h1>
              <p className="mt-1 text-[14px] text-chalk/70">{q.data?.message ?? 'Match data will appear here when it’s available.'} Banter doesn’t need a fixture though.</p>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          {club && <ClubCrest club={club} size={56} />}
          {opponent && (
            <>
              <span className="display text-[20px] text-chalk/50">vs</span>
              <ClubCrest club={opponent} size={56} />
            </>
          )}
        </div>
      </div>
      <div className="relative flex flex-wrap gap-2 border-t border-white/10 px-6 py-4 sm:px-7">
        <ButtonLink href={next ? `/studio?fixture=${next.id}` : '/studio'} variant="accent" size="sm" icon={<Sparkles className="size-4" />}>
          {next ? 'Write matchday banter' : 'Open the Studio'}
        </ButtonLink>
        <ButtonLink href="/studio/video/new" variant="inverse" size="sm">
          Make a promo video
        </ButtonLink>
      </div>
    </div>
  );
}

function Feed({ tab }: { tab: Tab }) {
  const q = useInfiniteQuery({
    queryKey: ['feed', tab],
    queryFn: ({ pageParam }) => api<Paginated<PostDto>>(`/feed?tab=${tab}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  if (q.isLoading) return <ListSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const posts = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (!posts.length) {
    return tab === 'following' ? (
      <EmptyState art={<MegaphoneArt />} title="Your following feed is quiet" body="Follow fans whose banter makes you laugh — their posts land here first." action={<ButtonLink href="/explore">Find fans to follow</ButtonLink>} />
    ) : (
      <EmptyState art={<MegaphoneArt />} title="The terraces are empty" body="Be the first to post something today. Your rivals won’t roast themselves." action={<ButtonLink href="/studio" variant="accent">Create a post</ButtonLink>} />
    );
  }
  return (
    <div className="space-y-4">
      {posts.map((p) => (
        <PostCard key={p.id} post={p} onDeleted={() => q.refetch()} />
      ))}
      {q.hasNextPage && (
        <Button variant="secondary" className="w-full" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          Load more
        </Button>
      )}
      {!q.hasNextPage && <p className="py-6 text-center text-[13px] font-semibold text-ink-4">You’re all caught up. Go make something.</p>}
    </div>
  );
}

function RightRail() {
  const me = useMe();
  const fixtures = useQuery({ queryKey: ['fixtures', 'rail'], queryFn: () => api<FixturesResponse>('/football/fixtures?window=upcoming&limit=4') });
  const battles = useQuery({ queryKey: ['challenges', 'active'], queryFn: () => api<ChallengeDto[]>('/challenges?phase=active') });
  const board = useQuery({ queryKey: ['leaderboard', 'WEEK', 'global'], queryFn: () => api<{ rows: LeaderboardRowDto[]; me: { rank: number | null; points: number } | null }>('/leaderboards?period=week') });
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-ink">Upcoming</h2>
          <Link href="/explore#fixtures" className="text-[13px] font-semibold text-ink-3 hover:text-ink">All matches</Link>
        </div>
        {fixtures.isLoading ? (
          <Skeleton className="h-28 rounded-2xl" />
        ) : fixtures.data?.availability !== 'available' ? (
          <p className="rounded-2xl bg-paper p-4 text-[13px] text-ink-3 ring-1 ring-line">{fixtures.data?.message ?? 'Match data is unavailable right now.'}</p>
        ) : (
          <div className="space-y-2">
            {fixtures.data.fixtures.slice(0, 3).map((f) => (
              <Link key={f.id} href={`/studio?fixture=${f.id}`} className="block transition hover:-translate-y-0.5">
                <span className="sr-only">Create banter for {f.homeName} v {f.awayName}: </span>
                <FixtureCard f={f} compact />
              </Link>
            ))}
          </div>
        )}
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-ink">Live battles</h2>
          <Link href="/battles" className="text-[13px] font-semibold text-ink-3 hover:text-ink">See all</Link>
        </div>
        {battles.isLoading ? <Skeleton className="h-52 rounded-2xl" /> : battles.data?.[0] ? <ChallengeCard c={battles.data[0]} /> : <p className="text-[13px] text-ink-3">No live battles right now.</p>}
      </section>
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-ink">
            <Trophy className="size-4 text-gold" /> This week
          </h2>
          <Link href="/battles#leaderboard" className="text-[13px] font-semibold text-ink-3 hover:text-ink">Table</Link>
        </div>
        {board.isLoading ? (
          <Skeleton className="h-40" />
        ) : (
          <ol className="space-y-2.5">
            {(board.data?.rows ?? []).slice(0, 5).map((r) => (
              <li key={r.user.id} className="flex items-center gap-2.5">
                <span className="w-5 text-center text-[13px] font-bold text-ink-4 tabular">{r.rank}</span>
                <Avatar src={r.user.avatarUrl} name={r.user.displayName} size={28} />
                <Link href={`/u/${r.user.username}`} className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink hover:underline">
                  {r.user.displayName}
                </Link>
                <span className="text-[12.5px] font-bold text-ink-2 tabular">{r.points}</span>
              </li>
            ))}
            {!board.data?.rows.length && <li className="text-[13px] text-ink-3">No points yet this week. Post something!</li>}
          </ol>
        )}
        {board.data?.me && (
          <p className="mt-3 border-t border-line pt-3 text-[12.5px] text-ink-3">
            You: {board.data.me.rank ? `#${board.data.me.rank}` : 'unranked'} · {board.data.me.points} pts{me.data ? '' : ''}
          </p>
        )}
      </Card>
    </div>
  );
}

export default function HomePage() {
  const [tab, setTab] = useState<Tab>('for_you');
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        <MatchdayHero />
        <div className="flex items-center justify-between gap-3">
          <Segmented
            ariaLabel="Feed"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'for_you', label: 'For you' },
              { value: 'following', label: 'Following' },
              { value: 'latest', label: 'Latest' },
            ]}
          />
          <ButtonLink href="/studio" variant="secondary" size="sm" iconRight={<ArrowRight className="size-4" />} className="hidden sm:inline-flex">
            New post
          </ButtonLink>
        </div>
        <Feed tab={tab} />
      </div>
      <aside className="hidden lg:block">
        <div className="sticky top-20">
          <RightRail />
        </div>
      </aside>
    </div>
  );
}
