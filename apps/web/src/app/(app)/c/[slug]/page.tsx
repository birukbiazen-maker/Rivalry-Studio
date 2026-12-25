'use client';

import type { ChallengeDto, CommunityDto, Paginated, PostDto, UserSummaryDto } from '@sceneai/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ChallengeCard } from '@/components/challenge-card';
import { ClubCrest } from '@/components/club';
import { JoinButton } from '@/components/community-card';
import { CreateBattleDialog } from '@/components/create-battle-dialog';
import { CrowdArt, MegaphoneArt } from '@/components/illustrations';
import { PostCard } from '@/components/post-card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Segmented, Textarea } from '@/components/ui/form';
import { Avatar, Badge, Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useMe, useStaffOpen } from '@/lib/hooks';
import { useFormat, useT } from '@/i18n/provider';
import { clubName } from '@/i18n/data';

function Composer({ c }: { c: CommunityDto }) {
  const [body, setBody] = useState('');
  const me = useMe();
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api<PostDto>('/posts', { method: 'POST', body: { body, communityId: c.id, language: me.data?.language ?? 'en', projectId: null, fixtureId: null } }),
    onSuccess: () => {
      setBody('');
      qc.invalidateQueries({ queryKey: ['community-posts', c.slug] });
      toast({ tone: 'success', title: t.communities.postedTo });
    },
    onError: (e) => toast({ tone: 'error', title: t.communities.notPosted, description: errorMessage(e) }),
  });
  return (
    <Card className="p-4">
      <div className="flex gap-3">
        <Avatar src={me.data?.avatarUrl} name={me.data?.displayName ?? t.communities.you} size={40} />
        <div className="flex-1">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder={t.communities.saySomething(c.name)} aria-label={t.communities.writePost} className="min-h-20" />
          <div className="mt-2 flex items-center justify-between gap-2">
            <ButtonLink href="/studio" variant="ghost" size="sm">
              {t.communities.memeInstead}
            </ButtonLink>
            <Button size="sm" disabled={!body.trim()} loading={m.isPending} onClick={() => m.mutate()}>
              {t.communities.post}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function CommunityPage() {
  const t = useT();
  const fmt = useFormat();
  const { slug } = useParams<{ slug: string }>();
  const staffOpen = useStaffOpen();
  const [tab, setTab] = useState<'posts' | 'battles' | 'members'>('posts');
  const [creating, setCreating] = useState(false);
  const c = useQuery({ queryKey: ['community', slug], queryFn: () => api<CommunityDto>(`/communities/${slug}`) });
  const posts = useInfiniteQuery({
    queryKey: ['community-posts', slug],
    queryFn: ({ pageParam }) => api<Paginated<PostDto>>(`/communities/${slug}/posts${pageParam ? `?cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => l.nextCursor ?? undefined,
    enabled: tab === 'posts' && !!c.data,
  });
  const battles = useQuery({ queryKey: ['challenges', 'community', c.data?.id], queryFn: () => api<ChallengeDto[]>(`/challenges?communityId=${c.data!.id}`), enabled: tab === 'battles' && !!c.data });
  const members = useQuery({ queryKey: ['members', slug], queryFn: () => api<(UserSummaryDto & { role: string })[]>(`/communities/${slug}/members`), enabled: tab === 'members' });

  if (c.isLoading) return <Skeleton className="h-64 rounded-[28px]" />;
  if (c.error) return <ErrorState title={t.communities.notFound} error={c.error} />;
  const com = c.data!;
  const isAdmin = com.myRole === 'OWNER' || com.myRole === 'ADMIN' || staffOpen;
  const all = posts.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-[28px] bg-paper ring-1 ring-line">
        <div className="relative h-36 sm:h-44" style={{ background: com.club ? `linear-gradient(120deg, ${com.club.primaryColor}, ${com.club.secondaryColor})` : com.coverColor }}>
          <div className="pitch-lines absolute inset-0 opacity-60" />
        </div>
        <div className="relative px-5 pb-5 sm:px-7">
          <div className="-mt-10 flex flex-wrap items-end justify-between gap-4">
            {com.club ? <ClubCrest club={com.club} size={84} className="drop-shadow-xl" /> : <span className="grid size-20 place-items-center rounded-full bg-ink text-lime ring-4 ring-paper"><Users className="size-8" /></span>}
            <JoinButton c={com} size="md" />
          </div>
          <h1 className="display mt-3 text-[36px] text-ink sm:text-[44px]">{com.name}</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-2">{com.description}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-[13px] font-semibold text-ink-3">
            <span>{t.community.members(com.memberCount)}</span>
            <span>·</span>
            <span>{t.community.posts(com.postCount)}</span>
            {com.club && <Badge tone="pitch">{clubName(com.club, com.club.name, fmt.locale)}</Badge>}
            {com.visibility === 'private' && <Badge>{t.communities.visibilityPrivate}</Badge>}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel={t.communities.sections}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'posts', label: t.communities.posts },
            { value: 'battles', label: t.communities.battles },
            { value: 'members', label: t.communities.members },
          ]}
        />
        {tab === 'battles' && isAdmin && (
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
            {t.communities.newBattle}
          </Button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        {tab === 'posts' && (
          <div className="space-y-4">
            {com.isMember && <Composer c={com} />}
            {posts.isLoading ? (
              <ListSkeleton rows={2} />
            ) : all.length === 0 ? (
              <EmptyState art={<MegaphoneArt />} title={t.communities.quiet} body={com.isMember ? t.communities.kickOff : t.communities.joinToPost} />
            ) : (
              all.map((p) => <PostCard key={p.id} post={p} />)
            )}
            {posts.hasNextPage && (
              <Button variant="secondary" className="w-full" loading={posts.isFetchingNextPage} onClick={() => posts.fetchNextPage()}>
                {t.common.loadMore}
              </Button>
            )}
          </div>
        )}
        {tab === 'battles' &&
          (battles.isLoading ? (
            <Skeleton className="h-52" />
          ) : !battles.data?.length ? (
            <EmptyState title={t.communities.noBattles} body={isAdmin ? t.communities.noBattlesAdmin : t.communities.noBattlesMember} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {battles.data.map((b) => (
                <ChallengeCard key={b.id} c={b} />
              ))}
            </div>
          ))}
        {tab === 'members' &&
          (members.isLoading ? (
            <Skeleton className="h-52" />
          ) : !members.data?.length ? (
            <EmptyState art={<CrowdArt />} title={t.communities.noMembers} body={t.communities.beFirst} />
          ) : (
            <Card className="divide-y divide-line">
              {members.data.map((m) => (
                <Link key={m.id} href={`/u/${m.username}`} className="flex items-center gap-3 px-4 py-3 hover:bg-chalk">
                  <Avatar src={m.avatarUrl} name={m.displayName} size={36} ring={m.favoriteClub?.primaryColor} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold text-ink">{m.displayName}</span>
                    <span className="block text-[12px] text-ink-3">@{m.username}</span>
                  </span>
                  {m.role !== 'MEMBER' && <Badge tone={m.role === 'OWNER' ? 'ink' : 'pitch'}>{(t.communities.role as Record<string, string>)[m.role.toLowerCase()] ?? m.role.toLowerCase()}</Badge>}
                </Link>
              ))}
            </Card>
          ))}
      </div>
      <aside className="hidden space-y-4 lg:block">
        <Card className="p-5">
          <h2 className="text-[15px] font-bold text-ink">{t.communities.about}</h2>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{com.description || t.communities.defaultDescription}</p>
          <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-[13px]">
            <div className="flex justify-between"><dt className="text-ink-3">{t.communities.founded}</dt><dd className="font-semibold text-ink">{fmt.monthYear(com.createdAt)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-3">{t.communities.members}</dt><dd className="font-semibold text-ink">{com.memberCount.toLocaleString()}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-3">{t.communities.visibility}</dt><dd className="font-semibold capitalize text-ink">{com.visibility === 'private' ? t.communities.visibilityPrivate : t.communities.visibilityPublic}</dd></div>
          </dl>
        </Card>
        <Card className="p-5">
          <h2 className="text-[15px] font-bold text-ink">{t.communities.houseRules}</h2>
          <ul className="mt-2 space-y-1.5 text-[13px] text-ink-2">
            <li>{t.communities.rule1}</li>
            <li>{t.communities.rule2}</li>
            <li>{t.communities.rule3}</li>
          </ul>
          <ButtonLink href="/community-rules" variant="ghost" size="sm" className="mt-2 px-0">
            {t.communities.fullRules}
          </ButtonLink>
        </Card>
      </aside>
      </div>
      <CreateBattleDialog open={creating} onOpenChange={setCreating} communityId={com.id} />
    </div>
  );
}
