'use client';

import type { CommunityDto, FixturesResponse, LeaderboardRowDto, LeagueDto, Paginated, PostDto, StandingRowDto, UserSummaryDto, DataSource } from '@sceneai/shared';
import { useQuery } from '@tanstack/react-query';
import { Database, Search, Users, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ClubCrest } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { PostCard } from '@/components/post-card';
import { ButtonLink, IconButton } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Avatar, Badge, Card, SectionTitle, Skeleton, Spinner } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { cn } from '@/lib/cn';
import { useFormat, useT } from '@/i18n/provider';
import { clubName, leagueName, serverText } from '@/i18n/data';

function SearchResults({ q, debouncing }: { q: string; debouncing?: boolean }) {
  const t = useT();
  const users = useQuery({ queryKey: ['search-users', q], queryFn: () => api<UserSummaryDto[]>(`/users/search?q=${encodeURIComponent(q)}`) });
  const posts = useQuery({ queryKey: ['search-posts', q], queryFn: () => api<PostDto[]>(`/posts/search?q=${encodeURIComponent(q)}`) });
  const busy = !!debouncing || users.isFetching || posts.isFetching;
  return (
    <div className={cn('space-y-8 transition-opacity', busy && 'opacity-75')}>
      <section>
        <h2 className="mb-3 text-[15px] font-bold text-ink">{t.explore.fans}</h2>
        {users.isLoading ? (
          <Skeleton className="h-16" />
        ) : users.data?.length ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {users.data.map((u) => (
              <Link key={u.id} href={`/u/${u.username}`} className="flex items-center gap-3 rounded-2xl bg-paper p-3 ring-1 ring-line hover:ring-ink-3">
                <Avatar src={u.avatarUrl} name={u.displayName} size={40} ring={u.favoriteClub?.primaryColor} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-bold text-ink">{u.displayName}</span>
                  <span className="block truncate text-[12.5px] text-ink-3">@{u.username}</span>
                </span>
                {u.favoriteClub && <ClubCrest club={u.favoriteClub} size={24} />}
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-[14px] text-ink-3">{t.explore.noFans(q)}</p>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-[15px] font-bold text-ink">{t.explore.posts}</h2>
        {posts.isLoading ? (
          <Skeleton className="h-40" />
        ) : posts.data?.length ? (
          <div className="space-y-4">
            {posts.data.map((p) => (
              <PostCard key={p.id} post={p} />
            ))}
          </div>
        ) : (
          <p className="text-[14px] text-ink-3">{t.explore.noPosts(q)}</p>
        )}
      </section>
    </div>
  );
}

function SourceLine({ source }: { source: DataSource | null }) {
  const t = useT();
  const fmt = useFormat();
  if (!source) return null;
  return (
    <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-ink-4">
      {source.isSample && <Database className="size-3 text-gold" />}
      {t.fixture.source(serverText(source.label, fmt.locale)!)}
      {source.retrievedAt ? ` · ${t.explore.updated(fmt.dateTime(source.retrievedAt))}` : ''}
      {source.stale ? ` · ${t.fixture.stale}` : ''}
    </p>
  );
}

function Matches() {
  const t = useT();
  const fmt = useFormat();
  const leagues = useQuery({ queryKey: ['leagues'], queryFn: () => api<(LeagueDto & { clubCount: number })[]>('/football/leagues') });
  const [leagueId, setLeagueId] = useState<string | null>(null);
  const [view, setView] = useState<'upcoming' | 'recent' | 'table'>('upcoming');
  useEffect(() => {
    if (!leagueId && leagues.data?.[0]) setLeagueId(leagues.data[0].id);
  }, [leagues.data, leagueId]);
  const fixtures = useQuery({
    queryKey: ['fixtures', 'explore', leagueId, view],
    queryFn: () => api<FixturesResponse>(`/football/fixtures?leagueId=${leagueId}&window=${view}&limit=12`),
    enabled: !!leagueId && view !== 'table',
  });
  const table = useQuery({
    queryKey: ['standings', leagueId],
    queryFn: () => api<{ rows: StandingRowDto[]; source: DataSource; availability: string }>(`/football/leagues/${leagueId}/standings`),
    enabled: !!leagueId && view === 'table',
  });
  return (
    <section id="fixtures" className="scroll-mt-24">
      <SectionTitle eyebrow={t.explore.footballContext} title={t.explore.matchesTables} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {leagues.data?.map((l) => (
          <button key={l.id} type="button" aria-pressed={leagueId === l.id} onClick={() => setLeagueId(l.id)} className={cn('rounded-full px-4 py-2 text-[13px] font-bold ring-1 transition', leagueId === l.id ? 'bg-ink text-chalk ring-ink' : 'bg-paper text-ink-2 ring-line hover:ring-ink-3')}>
            {leagueName(l.name, fmt.locale)}
          </button>
        ))}
        <Segmented
          className="ml-auto"
          ariaLabel={t.explore.view}
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'upcoming', label: t.explore.upcoming },
            { value: 'recent', label: t.explore.results },
            { value: 'table', label: t.explore.table },
          ]}
        />
      </div>
      {view === 'table' ? (
        table.isLoading ? (
          <Skeleton className="h-80" />
        ) : table.error ? (
          <ErrorState error={table.error} onRetry={() => table.refetch()} />
        ) : table.data?.availability !== 'available' ? (
          <Card className="p-6 text-center text-[14px] text-ink-3">{t.explore.tableUnavailable}</Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.explore.table}>
              <table className="w-full min-w-[480px] text-[13.5px]">
                <thead className="bg-chalk text-left text-[11.5px] font-bold uppercase tracking-wider text-ink-3">
                  <tr>
                    <th className="px-4 py-2.5">#</th>
                    <th className="px-2 py-2.5">{t.explore.club}</th>
                    {(['P', 'W', 'D', 'L', 'GD', 'Pts'] as const).map((h) => (
                      <th key={h} className="px-2 py-2.5 text-right">
                        <abbr title={t.explore.colsLong[h]} className="no-underline">
                          {t.explore.cols[h]}
                        </abbr>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.data.rows.map((r) => (
                    <tr key={r.teamName} className="border-t border-line">
                      <td className="px-4 py-2.5 font-bold tabular text-ink-3">{r.position}</td>
                      <td className="px-2 py-2.5">
                        <span className="flex items-center gap-2 font-semibold text-ink">
                          {r.club && <ClubCrest club={r.club} size={22} />}
                          {r.club ? clubName(r.club, r.teamName, fmt.locale) : r.teamName}
                        </span>
                      </td>
                      {[r.played, r.won, r.drawn, r.lost, r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference].map((v, i) => (
                        <td key={i} className="px-2 py-2.5 text-right tabular text-ink-2">
                          {v}
                        </td>
                      ))}
                      <td className="px-2 py-2.5 pr-4 text-right font-bold tabular text-ink">{r.points}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line px-4 pb-3">
              <SourceLine source={table.data.source} />
            </div>
          </Card>
        )
      ) : fixtures.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : fixtures.data?.availability !== 'available' ? (
        <Card className="p-6 text-center text-[14px] text-ink-3">{serverText(fixtures.data?.message, fmt.locale) ?? t.home.matchDataUnavailable}</Card>
      ) : fixtures.data.fixtures.length === 0 ? (
        <Card className="p-6 text-center text-[14px] text-ink-3">{view === 'recent' ? t.explore.noResults : t.explore.noMatches}</Card>
      ) : (
        <>
          {fixtures.data.message && <p className="mb-3 rounded-xl bg-gold-50 px-3 py-2 text-[13px] text-ink-2">{serverText(fixtures.data.message, fmt.locale)}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {fixtures.data.fixtures.map((f) => (
              <FixtureCard
                key={f.id}
                f={f}
                action={
                  <Link href={`/studio?fixture=${f.id}`} className="font-bold text-pitch hover:underline">
                    {t.explore.makeBanter}
                  </Link>
                }
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export default function Explore() {
  const t = useT();
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const trending = useQuery({ queryKey: ['feed', 'trending'], queryFn: () => api<Paginated<PostDto>>('/feed?tab=trending'), enabled: term.length < 2 });
  const creators = useQuery({ queryKey: ['leaderboard', 'MONTH', 'global'], queryFn: () => api<{ rows: LeaderboardRowDto[] }>('/leaderboards?period=month') });
  const communities = useQuery({ queryKey: ['communities', 'all'], queryFn: () => api<CommunityDto[]>('/communities') });

  return (
    <div className="space-y-10">
      <div>
        <div className="eyebrow text-pitch">{t.explore.eyebrow}</div>
        <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{t.explore.title}</h1>
        <form role="search" onSubmit={(e) => e.preventDefault()} className="relative mt-5 max-w-2xl">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-4" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.explore.search}
            aria-label={t.explore.searchLabel}
            enterKeyHint="search"
            className="h-14 w-full rounded-2xl bg-paper pl-12 pr-20 text-[16px] ring-1 ring-line-2 placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-ink"
          />
          {q.trim() !== term && q.trim().length >= 2 && <Spinner className="pointer-events-none absolute right-12 top-1/2 size-4 -translate-y-1/2 text-ink-3" />}
          {q && (
            <IconButton label={t.find.clear} size="sm" className="absolute right-3 top-1/2 -translate-y-1/2" onClick={() => setQ('')}>
              <X className="size-4" />
            </IconButton>
          )}
        </form>
      </div>

      {term.length >= 2 ? (
        <SearchResults q={term} debouncing={q.trim() !== term} />
      ) : (
        <>
          <section>
            <SectionTitle eyebrow={t.explore.thisMonth} title={t.explore.topCreators} />
            {creators.isLoading ? (
              <Skeleton className="h-28" />
            ) : creators.data?.rows.length ? (
              <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
                {creators.data.rows.slice(0, 10).map((r) => (
                  <Link key={r.user.id} href={`/u/${r.user.username}`} className="flex w-40 shrink-0 flex-col items-center rounded-[var(--radius-card)] bg-paper p-4 text-center ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]">
                    <div className="relative">
                      <Avatar src={r.user.avatarUrl} name={r.user.displayName} size={56} ring={r.user.favoriteClub?.primaryColor} />
                      <span className="absolute -right-1 -top-1 grid size-6 place-items-center rounded-full bg-ink text-[11px] font-bold text-lime">{r.rank}</span>
                    </div>
                    <div className="mt-2 w-full truncate text-[14px] font-bold text-ink">{r.user.displayName}</div>
                    <div className="text-[12px] font-semibold text-ink-3 tabular">{t.common.points(r.points)}</div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[14px] text-ink-3">{t.explore.noPointsMonth}</p>
            )}
          </section>

          <Matches />

          <section>
            <SectionTitle
              eyebrow={t.explore.communities}
              title={t.explore.findStand}
              action={
                <ButtonLink href="/communities" variant="ghost" size="sm">
                  {t.explore.allCommunities}
                </ButtonLink>
              }
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(communities.data ?? []).slice(0, 6).map((c) => (
                <Link key={c.id} href={`/c/${c.slug}`} className="flex items-center gap-3 rounded-2xl bg-paper p-3.5 ring-1 ring-line transition hover:ring-ink-3">
                  {c.club ? <ClubCrest club={c.club} size={40} /> : <span className="grid size-10 place-items-center rounded-full bg-pitch text-chalk"><Users className="size-5" /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-bold text-ink">{c.name}</span>
                    <span className="block text-[12.5px] text-ink-3">{t.community.members(c.memberCount)} · {t.community.posts(c.postCount)}</span>
                  </span>
                  {c.isMember && <Badge tone="lime">{t.explore.joined}</Badge>}
                </Link>
              ))}
            </div>
          </section>

          <section>
            <SectionTitle eyebrow={t.explore.trending} title={t.explore.laughing} />
            {trending.isLoading ? (
              <Skeleton className="h-64" />
            ) : trending.data?.items.length ? (
              <div className="grid gap-4 lg:grid-cols-2">
                {trending.data.items.slice(0, 6).map((p) => (
                  <PostCard key={p.id} post={p} />
                ))}
              </div>
            ) : (
              <p className="text-[14px] text-ink-3">{t.explore.nothingTrending}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
