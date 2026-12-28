'use client';

import { type ChallengeDto, type FixturesResponse, type LeaderboardRowDto, matchResult, type Paginated, type PostDto } from '@sceneai/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowRight, Clapperboard, Sparkles, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ChallengeCard } from '@/components/challenge-card';
import { ClubCrest } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { MegaphoneArt } from '@/components/illustrations';
import { PostCard } from '@/components/post-card';
import { PredictionsCard } from '@/components/predictions';
import { YourTurn } from '@/components/your-turn';
import { Button, ButtonLink } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Avatar, Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fixtureSides, leagueName, serverText } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { useMe } from '@/lib/hooks';
import { heroMatch, sideOf } from '@/lib/matchday';

type Tab = 'for_you' | 'following' | 'latest';

function MatchdayHero() {
  const me = useMe();
  const t = useT();
  const fmt = useFormat();
  const club = me.data?.favoriteClub;
  const q = useQuery({
    queryKey: ['fixtures', 'mine', club?.id],
    queryFn: () => api<FixturesResponse>(`/football/fixtures?window=upcoming&limit=3${club ? `&clubId=${club.id}` : ''}`),
    enabled: !!me.data,
  });
  // The match their club has just played, for a day.
  const recent = useQuery({ queryKey: ['fixtures', 'last', club?.id], queryFn: () => api<FixturesResponse>(`/football/fixtures?window=recent&limit=1&clubId=${club!.id}`), enabled: !!club });
  if (q.isLoading || recent.isLoading) return <Skeleton className="h-44 rounded-[28px]" />;
  const next = heroMatch(q.data?.fixtures[0], recent.data?.fixtures[0]);
  const side = next ? sideOf(next, club?.id) : null;
  const over = next && side ? matchResult(next, side) : null;
  const opponent = next ? (next.homeClub?.id === club?.id ? next.awayClub : next.homeClub) : null;
  const sides = next ? fixtureSides(next, fmt.locale) : null;
  return (
    <div className="relative overflow-hidden rounded-[28px] bg-ink text-chalk shadow-[var(--shadow-lift)]">
      <div className="pitch-lines absolute inset-0 opacity-60" aria-hidden />
      {club && <div className="absolute -right-10 -top-16 size-64 rounded-full opacity-30 blur-2xl" style={{ background: club.primaryColor }} aria-hidden />}
      <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-7">
        <div className="flex-1">
          <div className="eyebrow text-lime">{over ? t.home.fullTime : next ? (next.status !== 'SCHEDULED' ? t.home.liveNow : t.home.nextUp(fmt.countdown(next.kickoffAt))) : t.home.matchday}</div>
          {next ? (
            <>
              <h1 className="display mt-2 text-[34px] sm:text-[44px]">
                {sides!.home} <span className="whitespace-nowrap text-lime">{over ? `${next.homeScore}–${next.awayScore}` : 'v'}</span> {sides!.away}
              </h1>
              {over && <p className="mt-1.5 text-[15px] font-semibold text-chalk">{t.home.result[over.outcome]}</p>}
              <p className="mt-1 text-[14px] text-chalk/70">
                {leagueName(next.leagueName, fmt.locale)} · {fmt.kickoff(next.kickoffAt, { withDay: true })} {t.home.addisTime}{next.source.isSample ? ` · ${t.home.sampleData}` : ''}
              </p>
            </>
          ) : (
            <>
              <h1 className="display mt-2 text-[34px] sm:text-[44px]">{t.home.noFixture}</h1>
              <p className="mt-1 text-[14px] text-chalk/70">{serverText(q.data?.message, fmt.locale) ?? t.home.noFixtureFallback} {t.home.noFixtureBanter}</p>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          {club && <ClubCrest club={club} size={56} />}
          {opponent && (
            <>
              <span className="display text-[20px] text-chalk/50">{t.common.vs}</span>
              <ClubCrest club={opponent} size={56} />
            </>
          )}
        </div>
      </div>
      <div className="relative flex flex-wrap gap-2 border-t border-white/10 px-6 py-4 sm:px-7">
        {over && (
          <ButtonLink href={`/studio/video/new?fixture=${next!.id}`} variant="accent" size="sm" icon={<Clapperboard className="size-4" />}>
            {t.home.makeVideo}
          </ButtonLink>
        )}
        <ButtonLink href={next ? `/studio?fixture=${next.id}` : '/studio'} variant={over ? 'inverse' : 'accent'} size="sm" icon={<Sparkles className="size-4" />}>
          {next ? t.home.writeBanter : t.home.openStudio}
        </ButtonLink>
        {!over && (
          <ButtonLink href={`/studio/video/new${next ? `?fixture=${next.id}` : ''}`} variant="inverse" size="sm">
            {t.home.promoVideo}
          </ButtonLink>
        )}
      </div>
    </div>
  );
}

function Feed({ tab }: { tab: Tab }) {
  const t = useT();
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
      <EmptyState art={<MegaphoneArt />} title={t.home.followingEmptyTitle} body={t.home.followingEmptyBody} action={<ButtonLink href="/explore">{t.home.findFans}</ButtonLink>} />
    ) : (
      <EmptyState art={<MegaphoneArt />} title={t.home.emptyTitle} body={t.home.emptyBody} action={<ButtonLink href="/studio" variant="accent">{t.home.createPost}</ButtonLink>} />
    );
  }
  return (
    <div className="space-y-4">
      {posts.map((p) => (
        <PostCard key={p.id} post={p} onDeleted={() => q.refetch()} />
      ))}
      {q.hasNextPage && (
        <Button variant="secondary" className="w-full" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          {t.common.loadMore}
        </Button>
      )}
      {!q.hasNextPage && <p className="py-6 text-center text-[13px] font-semibold text-ink-4">{t.home.caughtUp}</p>}
    </div>
  );
}

function RightRail() {
  const t = useT();
  const fmt = useFormat();
  const fixtures = useQuery({ queryKey: ['fixtures', 'rail'], queryFn: () => api<FixturesResponse>('/football/fixtures?window=upcoming&limit=4') });
  const battles = useQuery({ queryKey: ['challenges', 'active'], queryFn: () => api<ChallengeDto[]>('/challenges?phase=active') });
  const board = useQuery({ queryKey: ['leaderboard', 'WEEK', 'global'], queryFn: () => api<{ rows: LeaderboardRowDto[]; me: { rank: number | null; points: number } | null }>('/leaderboards?period=week') });
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-ink">{t.home.upcoming}</h2>
          <Link href="/explore#fixtures" className="text-[13px] font-semibold text-ink-3 hover:text-ink">{t.home.allMatches}</Link>
        </div>
        {fixtures.isLoading ? (
          <Skeleton className="h-28 rounded-2xl" />
        ) : fixtures.data?.availability !== 'available' ? (
          <p className="rounded-2xl bg-paper p-4 text-[13px] text-ink-3 ring-1 ring-line">{serverText(fixtures.data?.message, fmt.locale) ?? t.home.matchDataUnavailable}</p>
        ) : (
          <div className="space-y-2">
            {fixtures.data.fixtures.slice(0, 3).map((f) => (
              <Link key={f.id} href={`/studio?fixture=${f.id}`} className="block transition hover:-translate-y-0.5">
                <span className="sr-only">{(({ home, away }) => t.home.createBanterFor(home, away))(fixtureSides(f, fmt.locale))}</span>
                <FixtureCard f={f} compact />
              </Link>
            ))}
          </div>
        )}
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-ink">{t.home.liveBattles}</h2>
          <Link href="/battles" className="text-[13px] font-semibold text-ink-3 hover:text-ink">{t.common.seeAll}</Link>
        </div>
        {battles.isLoading ? <Skeleton className="h-52 rounded-2xl" /> : battles.data?.[0] ? <ChallengeCard c={battles.data[0]} /> : <p className="text-[13px] text-ink-3">{t.home.noLiveBattles}</p>}
      </section>
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-ink">
            <Trophy className="size-4 text-gold" /> {t.home.thisWeek}
          </h2>
          <Link href="/battles#leaderboard" className="text-[13px] font-semibold text-ink-3 hover:text-ink">{t.home.table}</Link>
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
            {!board.data?.rows.length && <li className="text-[13px] text-ink-3">{t.home.noPointsYet}</li>}
          </ol>
        )}
        {board.data?.me && (
          <p className="mt-3 border-t border-line pt-3 text-[12.5px] text-ink-3">
            {t.home.you(board.data.me.rank ? `#${board.data.me.rank}` : t.home.unranked, board.data.me.points)}
          </p>
        )}
      </Card>
    </div>
  );
}

function MobileHighlights() {
  const t = useT();
  const fixtures = useQuery({ queryKey: ['fixtures', 'rail'], queryFn: () => api<FixturesResponse>('/football/fixtures?window=upcoming&limit=4') });
  const battles = useQuery({ queryKey: ['challenges', 'active'], queryFn: () => api<ChallengeDto[]>('/challenges?phase=active') });
  const board = useQuery({ queryKey: ['leaderboard', 'WEEK', 'global'], queryFn: () => api<{ rows: LeaderboardRowDto[]; me: { rank: number | null; points: number } | null }>('/leaderboards?period=week') });
  const firstMatch = fixtures.data?.availability === 'available' ? fixtures.data.fixtures[0] : undefined;
  const firstBattle = battles.data?.[0];
  const leader = board.data?.rows[0];
  if (!firstMatch && !firstBattle && !leader) return null;
  return (
    <section aria-label={t.home.upcoming} className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:hidden">
      {firstMatch && (
        <Link href={`/studio?fixture=${firstMatch.id}`} className="w-[272px] shrink-0">
          <FixtureCard f={firstMatch} compact />
        </Link>
      )}
      {firstBattle && (
        <Link href={`/battles/${firstBattle.slug}`} className="flex w-[240px] shrink-0 flex-col justify-between rounded-[var(--radius-card)] bg-paper p-4 ring-1 ring-line transition hover:ring-ink-3">
          <div className="eyebrow text-flare">{t.home.liveBattles}</div>
          <div className="mt-1 line-clamp-2 text-[14.5px] font-bold text-ink">{firstBattle.title}</div>
          <div className="mt-2 text-[12.5px] font-semibold text-pitch">{t.common.seeAll} →</div>
        </Link>
      )}
      {leader && (
        <Link href="/battles#leaderboard" className="flex w-[220px] shrink-0 items-center gap-3 rounded-[var(--radius-card)] bg-paper p-4 ring-1 ring-line transition hover:ring-ink-3">
          <Avatar src={leader.user.avatarUrl} name={leader.user.displayName} size={40} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-ink-3">
              <Trophy className="size-3.5 text-gold" aria-hidden /> {t.home.thisWeek}
            </span>
            <span className="block truncate text-[14px] font-bold text-ink">{leader.user.displayName}</span>
            <span className="text-[12px] font-semibold text-ink-3 tabular">{t.common.points(leader.points)}</span>
          </span>
        </Link>
      )}
    </section>
  );
}

export default function HomePage() {
  const [tab, setTab] = useState<Tab>('for_you');
  const t = useT();
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        <MatchdayHero />
        <MobileHighlights />
        <YourTurn />
        <PredictionsCard />
        <div className="flex items-center justify-between gap-3">
          <Segmented
            ariaLabel={t.home.feed}
            value={tab}
            onChange={setTab}
            options={[
              { value: 'for_you', label: t.home.forYou },
              { value: 'following', label: t.home.following },
              { value: 'latest', label: t.home.latest },
            ]}
          />
          <ButtonLink href="/studio" variant="secondary" size="sm" iconRight={<ArrowRight className="size-4" />} className="hidden sm:inline-flex">
            {t.home.newPost}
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
