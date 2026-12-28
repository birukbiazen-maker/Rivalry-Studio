'use client';

import type { NotificationDto, Paginated } from '@sceneai/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, Clapperboard, CreditCard, Flame, MessageCircle, Reply, Shield, Swords, Timer, Trophy, UserPlus, UserRoundPen } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { BellArt } from '@/components/illustrations';
import { Button, ButtonLink } from '@/components/ui/button';
import { Avatar, Card } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/states';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useRefreshMe } from '@/lib/hooks';
import { useFormat, useT } from '@/i18n/provider';

const ICONS: Record<string, typeof Bell> = { comment: MessageCircle, reaction: Flame, follow: UserPlus, challenge: Swords, badge: Trophy, render: Clapperboard, billing: CreditCard, moderation: Shield, match: Timer, fan: UserRoundPen, reply: Reply };

export default function Notifications() {
  const router = useRouter();
  const qc = useQueryClient();
  const refreshMe = useRefreshMe();
  const t = useT();
  const fmt = useFormat();
  const q = useInfiniteQuery({
    queryKey: ['notifications'],
    queryFn: ({ pageParam }) => api<Paginated<NotificationDto>>(`/notifications${pageParam ? `?cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => l.nextCursor ?? undefined,
  });
  const mark = useMutation({
    mutationFn: (ids: string[] | 'all') => api('/notifications/read', { method: 'POST', body: { ids } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      refreshMe();
    },
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = items.filter((n) => !n.readAt).length;
  const today = items.filter((n) => Date.now() - new Date(n.createdAt).getTime() < 86400000);
  const earlier = items.filter((n) => Date.now() - new Date(n.createdAt).getTime() >= 86400000);

  const Row = ({ n }: { n: NotificationDto }) => {
    const I = ICONS[n.type] ?? Bell;
    return (
      <li>
        <button
          type="button"
          onClick={() => {
            if (!n.readAt) mark.mutate([n.id]);
            if (n.href) router.push(n.href);
          }}
          className={cn('flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-chalk', !n.readAt && 'bg-lime-50/60')}
        >
          <span className="relative">
            {n.actor ? <Avatar src={n.actor.avatarUrl} name={n.actor.displayName} size={40} /> : <span className="grid size-10 place-items-center rounded-full bg-ink text-lime"><I className="size-5" /></span>}
            {n.actor && <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-ink text-lime ring-2 ring-paper"><I className="size-3" /></span>}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-semibold text-ink">{n.title}</span>
            {n.body && <span className="mt-0.5 line-clamp-2 block text-[13px] text-ink-3">{n.body}</span>}
            <span className="mt-1 block text-[12px] text-ink-4">{fmt.timeAgo(n.createdAt)}</span>
          </span>
          {!n.readAt && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-flare" aria-label={t.inbox.unread} />}
        </button>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow text-pitch">{t.inbox.eyebrow}</div>
          <h1 className="display mt-1 text-[44px] text-ink">{t.inbox.title}</h1>
        </div>
        <div className="flex gap-2">
          <ButtonLink href="/settings#notifications" variant="ghost" size="sm">
            {t.inbox.settings}
          </ButtonLink>
          <Button variant="secondary" size="sm" disabled={!unread} loading={mark.isPending} onClick={() => mark.mutate('all')}>
            {t.inbox.markAll}
          </Button>
        </div>
      </div>
      {q.isLoading ? (
        <ListSkeleton rows={2} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState art={<BellArt />} title={t.inbox.emptyTitle} body={t.inbox.emptyBody} action={<ButtonLink href="/studio" variant="accent">{t.inbox.makeSomething}</ButtonLink>} />
      ) : (
        <>
          {[[t.inbox.today, today] as const, [t.inbox.earlier, earlier] as const].map(([label, list]) =>
            list.length ? (
              <section key={label}>
                <h2 className="mb-2 text-[13px] font-bold uppercase tracking-wider text-ink-3">{label}</h2>
                <Card className="overflow-hidden">
                  <ul className="divide-y divide-line">
                    {list.map((n) => (
                      <Row key={n.id} n={n} />
                    ))}
                  </ul>
                </Card>
              </section>
            ) : null,
          )}
          {q.hasNextPage && (
            <Button variant="secondary" className="w-full" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
              {t.common.loadMore}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
