'use client';

import type { Paginated, PostDto, ProfileDto, UserSummaryDto } from '@sceneai/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clapperboard, Flag, Flame, Handshake, Heart, Languages, type LucideIcon, Megaphone, MoreHorizontal, Settings, Sparkles, Swords, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ClubChip, ClubCrest } from '@/components/club';
import { MegaphoneArt } from '@/components/illustrations';
import { PostCard } from '@/components/post-card';
import { ReportDialog } from '@/components/report-dialog';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Dialog, Menu } from '@/components/ui/overlay';
import { Avatar, Card, Skeleton, Stat } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { COUNTRIES } from '@sceneai/shared';
import { useFormat, useT } from '@/i18n/provider';
import { useRegionName } from '@/i18n/regions';
import { badgeText } from '@sceneai/shared';

const BADGE_ICONS: Record<string, LucideIcon> = { heart: Heart, megaphone: Megaphone, clapperboard: Clapperboard, swords: Swords, handshake: Handshake, languages: Languages, flame: Flame, users: Users, sparkles: Sparkles, trophy: Trophy };
const TIER: Record<string, string> = { bronze: 'from-[#c98a52] to-[#8a5a33]', silver: 'from-[#d9dde3] to-[#8e959f]', gold: 'from-[#f6d365] to-[#d4a017]' };

function Connections({ username, kind, open, onOpenChange }: { username: string; kind: 'followers' | 'following'; open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useT();
  const q = useQuery({ queryKey: ['connections', username, kind], queryFn: () => api<UserSummaryDto[]>(`/users/${username}/${kind}`), enabled: open });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={kind === 'followers' ? t.profile.followers : t.profile.following}>
      <div className="pb-4">
        {q.isLoading ? (
          <Skeleton className="h-32" />
        ) : !q.data?.length ? (
          <p className="py-6 text-center text-[14px] text-ink-3">{kind === 'followers' ? t.profile.noFollowers : t.profile.notFollowing}</p>
        ) : (
          <ul className="divide-y divide-line">
            {q.data.map((u) => (
              <li key={u.id}>
                <Link href={`/u/${u.username}`} onClick={() => onOpenChange(false)} className="flex items-center gap-3 py-2.5">
                  <Avatar src={u.avatarUrl} name={u.displayName} size={36} ring={u.favoriteClub?.primaryColor} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold text-ink">{u.displayName}</span>
                    <span className="block text-[12px] text-ink-3">@{u.username}</span>
                  </span>
                  {u.favoriteClub && <ClubCrest club={u.favoriteClub} size={22} />}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

export default function Profile() {
  const { username } = useParams<{ username: string }>();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const regionName = useRegionName();
  const qc = useQueryClient();
  const [conn, setConn] = useState<'followers' | 'following' | null>(null);
  const [reporting, setReporting] = useState(false);
  const p = useQuery({ queryKey: ['profile', username], queryFn: () => api<ProfileDto>(`/users/${username}`) });
  const posts = useInfiniteQuery({
    queryKey: ['user-posts', username],
    queryFn: ({ pageParam }) => api<Paginated<PostDto>>(`/users/${username}/posts${pageParam ? `?cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => l.nextCursor ?? undefined,
  });
  const follow = useMutation({
    mutationFn: (on: boolean) => api(`/users/${username}/follow`, { method: on ? 'POST' : 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile', username] }),
    onError: (e) => toast({ tone: 'error', title: t.community.didntWork, description: errorMessage(e) }),
  });

  if (p.isLoading) return <Skeleton className="h-72 rounded-[28px]" />;
  if (p.error) return <ErrorState title={t.profile.notFound} error={p.error} />;
  const u = p.data!;
  const club = u.favoriteClub;
  const all = posts.data?.pages.flatMap((x) => x.items) ?? [];
  const countryEntry = COUNTRIES.find((c) => c.code === u.country);
  const country = countryEntry ? regionName(countryEntry.code, countryEntry.name) : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        <div className="overflow-hidden rounded-[28px] bg-paper ring-1 ring-line">
          <div className="relative h-32 sm:h-40" style={{ background: club ? `linear-gradient(120deg, ${club.primaryColor} 0 58%, ${club.secondaryColor} 58%)` : '#0E5C3A' }}>
            <div className="pitch-lines absolute inset-0 opacity-60" />
            {club && <ClubCrest club={club} size={64} className="absolute right-5 top-5 opacity-90" />}
          </div>
          <div className="px-5 pb-6 sm:px-7">
            <div className="-mt-12 flex flex-wrap items-end justify-between gap-3">
              <Avatar src={u.avatarUrl} name={u.displayName} size={96} className="ring-4 ring-paper" />
              <div className="flex gap-2">
                {u.isMe ? (
                  <ButtonLink href="/settings" variant="secondary" icon={<Settings className="size-4" />}>
                    {t.profile.edit}
                  </ButtonLink>
                ) : (
                  <>
                    <Button variant={u.isFollowing ? 'secondary' : 'primary'} loading={follow.isPending} onClick={() => follow.mutate(!u.isFollowing)}>
                      {u.isFollowing ? t.profile.following : t.profile.follow}
                    </Button>
                    <Menu trigger={<IconButton label={t.profile.more} variant="secondary"><MoreHorizontal className="size-5" /></IconButton>} items={[{ label: t.profile.reportFan, icon: <Flag className="size-4" />, onSelect: () => setReporting(true), danger: true }]} />
                  </>
                )}
              </div>
            </div>
            <h1 className="display mt-3 text-[38px] text-ink">{u.displayName}</h1>
            <p className="text-[14px] text-ink-3">
              @{u.username} · {t.profile.level(u.level)}
              {country ? ` · ${country}` : ''} · {t.profile.joined(fmt.monthYear(u.createdAt))}
            </p>
            {u.bio && <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-2">{u.bio}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {club && <ClubChip club={club} className="ring-2" />}
              {u.rivalClubs.length > 0 && <span className="text-[12px] font-bold uppercase tracking-wider text-ink-4">{t.profile.rivals}</span>}
              {u.rivalClubs.map((r) => (
                <ClubChip key={r.id} club={r} />
              ))}
            </div>
            <div className="mt-6 grid grid-cols-3 gap-4 border-t border-line pt-5 sm:grid-cols-5">
              <Stat label={t.profile.posts} value={u.stats.posts} />
              <button type="button" className="text-left" onClick={() => setConn('followers')}>
                <Stat label={t.profile.followers} value={u.stats.followers} />
              </button>
              <button type="button" className="text-left" onClick={() => setConn('following')}>
                <Stat label={t.profile.following} value={u.stats.following} />
              </button>
              <Stat label={t.profile.points} value={u.stats.points.toLocaleString()} />
              <Stat label={t.profile.wins} value={u.stats.wins} />
            </div>
          </div>
        </div>

        <section>
          <h2 className="mb-3 text-[17px] font-bold text-ink">{t.profile.posts}</h2>
          {posts.isLoading ? (
            <ListSkeleton rows={2} />
          ) : posts.error ? (
            <ErrorState error={posts.error} onRetry={() => posts.refetch()} />
          ) : all.length === 0 ? (
            <EmptyState art={<MegaphoneArt />} title={u.isMe ? t.profile.myEmptyTitle : t.profile.emptyTitle} body={u.isMe ? t.profile.myEmptyBody : t.profile.emptyBody(u.displayName)} action={u.isMe ? <ButtonLink href="/studio" variant="accent">{t.profile.createSomething}</ButtonLink> : undefined} />
          ) : (
            <div className="space-y-4">
              {all.map((x) => (
                <PostCard key={x.id} post={x} />
              ))}
              {posts.hasNextPage && (
                <Button variant="secondary" className="w-full" loading={posts.isFetchingNextPage} onClick={() => posts.fetchNextPage()}>
                  {t.common.loadMore}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      <aside className="space-y-4">
        <Card className="p-5">
          <h2 className="text-[15px] font-bold text-ink">{t.profile.badges(u.badges.length)}</h2>
          {u.badges.length === 0 ? (
            <p className="mt-2 text-[13.5px] text-ink-3">{u.isMe ? t.profile.myNoBadges : t.profile.noBadges}</p>
          ) : (
            <ul className="mt-4 grid grid-cols-3 gap-3">
              {u.badges.map((b) => {
                const I = BADGE_ICONS[b.icon] ?? Trophy;
                return (
                  <li key={b.code} className="flex flex-col items-center text-center" title={badgeText(b, fmt.locale).description}>
                    <span className={cn('grid size-14 place-items-center rounded-2xl bg-gradient-to-br text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]', TIER[b.tier])}>
                      <I className="size-6" strokeWidth={2.2} />
                    </span>
                    <span className="mt-1.5 text-[11.5px] font-bold leading-tight text-ink">{badgeText(b, fmt.locale).name}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </aside>
      {conn && <Connections username={username} kind={conn} open onOpenChange={(o) => !o && setConn(null)} />}
      <ReportDialog open={reporting} onOpenChange={setReporting} targetType="user" targetId={u.id} />
    </div>
  );
}
