'use client';

import type { PostDto, ShootoutListItemDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Reply, X } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { replyPath } from '@/lib/use-reply';
import { useT } from '@/i18n/provider';
import { postTitle, PostThumb } from './banter';
import { isMyMove, ShootoutRow } from './shootout-list';
import { ButtonLink, IconButton } from './ui/button';
import { errorMessage, useToast } from './ui/toast';

/** Shootouts waiting for the fan, and what friends made for them, or answered them with. Nothing there: nothing shown. */
export function YourTurn() {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['turns'], queryFn: () => api<PostDto[]>('/posts/turns') });
  const shootouts = useQuery({ queryKey: ['shootouts'], queryFn: () => api<ShootoutListItemDto[]>('/shootouts') }).data?.filter(isMyMove).slice(0, 3) ?? [];
  const posts = q.data ?? [];
  const pass = useMutation({
    mutationFn: (id: string) => api(`/posts/${id}/pass`, { method: 'POST' }),
    onSuccess: (_r, id) => qc.setQueryData<PostDto[]>(['turns'], (v) => v?.filter((p) => p.id !== id)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['turns'] }),
    onError: (e) => toast({ tone: 'error', title: t.banter.notHidden, description: errorMessage(e) }),
  });
  if (!posts.length && !shootouts.length) return null;
  return (
    <section aria-label={t.banter.yourTurn} className="rounded-[24px] bg-paper p-4 shadow-[var(--shadow-card)] ring-1 ring-line/70">
      <h2 className="text-[16px] font-bold text-ink">{t.banter.yourTurn}</h2>
      <ul className="mt-3 space-y-3">
        {shootouts.map((s) => (
          <li key={s.token}>
            <ShootoutRow s={s} />
          </li>
        ))}
        {posts.map((p) => {
          const name = p.author.displayName;
          return (
            <li key={p.id} className="flex items-start gap-3">
              <Link href={`/p/${p.id}`} tabIndex={-1} aria-hidden>
                <PostThumb post={p} className="h-[92px] w-[70px]" />
              </Link>
              <div className="min-w-0 flex-1">
                <Link href={`/p/${p.id}`} className="block">
                  <span className="block text-[14.5px] font-semibold leading-snug text-ink">{p.replyTo ? t.banter.answeredYou(name) : t.banter.madeForYou(name)}</span>
                  <span className="mt-0.5 block truncate text-[13px] text-ink-3">{postTitle(p)}</span>
                </Link>
                <ButtonLink href={replyPath(p)} variant="accent" size="sm" icon={<Reply className="size-4" />} className="mt-2">
                  {t.banter.answer}
                </ButtonLink>
              </div>
              <IconButton label={t.banter.notNow(postTitle(p))} size="sm" disabled={pass.isPending} onClick={() => pass.mutate(p.id)}>
                <X className="size-4" />
              </IconButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
