'use client';

import type { BanterDto, PostDto } from '@sceneai/shared';
import { useQuery } from '@tanstack/react-query';
import { Reply } from 'lucide-react';
import Link from 'next/link';
import { Logo } from '@/components/brand';
import { BanterStrip, OtherAnswers } from '@/components/banter';
import { Comments } from '@/components/comments';
import { PostCard } from '@/components/post-card';
import { ButtonLink } from '@/components/ui/button';
import { ListSkeleton, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { fanOf, useMe } from '@/lib/hooks';
import { withNext } from '@/lib/next-path';
import { replyPath } from '@/lib/use-reply';
import { useT } from '@/i18n/provider';

/** Public post page — shared links work for signed-out visitors too. */
export function PostView({ id }: { id: string }) {
  const me = useMe();
  const t = useT();
  const signedIn = !!fanOf(me.data);
  const q = useQuery({ queryKey: ['post', id], queryFn: () => api<PostDto>(`/posts/${id}`) });
  const banter = useQuery({ queryKey: ['banter', id], queryFn: () => api<BanterDto>(`/posts/${id}/banter`), enabled: !!q.data }).data;
  // Their turn, until they have answered it.
  const forYou = !!q.data?.forYou && !!banter && !banter.line[banter.at + 1]?.isMine && !banter.others.some((p) => p.isMine);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-chalk/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Logo href={signedIn ? '/home' : '/'} />
          {signedIn ? (
            <ButtonLink href="/home" variant="secondary" size="sm">
              {t.postPage.backToFeed}
            </ButtonLink>
          ) : (
            <ButtonLink href="/signup" variant="accent" size="sm">
              {t.postPage.joinFree}
            </ButtonLink>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-8 px-4 py-6">
        {q.isLoading ? <ListSkeleton rows={1} /> : q.error ? <ErrorState title={t.postPage.unavailable} error={q.error} /> : <PostCard post={q.data!} linkToDetail={false} />}
        {banter && <BanterStrip banter={banter} />}
        {q.data && !q.data.isMine && (
          <div className="rounded-[24px] bg-ink p-6 text-center text-chalk">
            <p className="display text-[30px]">{forYou ? (q.data.replyTo ? t.banter.answeredYou : t.banter.madeForYou)(q.data.author.displayName) : t.postPage.comeback}</p>
            <p className="mt-1 text-[14px] text-chalk/70">{forYou ? t.banter.yourTurnBody : t.postPage.comebackBody}</p>
            <ButtonLink href={signedIn || q.data.project?.kind === 'VIDEO' ? replyPath(q.data) : withNext('/signup', replyPath(q.data))} variant="accent" className="mt-4" icon={<Reply className="size-5" />}>
              {forYou ? t.banter.makeAnswer : t.postPage.reply}
            </ButtonLink>
          </div>
        )}
        {banter && <OtherAnswers posts={banter.others} />}
        {q.data && <Comments postId={id} signedIn={signedIn} />}
        <p className="text-center text-[11.5px] text-ink-4">
          {t.common.disclaimer} <Link href="/community-rules" className="underline">{t.postPage.rules}</Link>
        </p>
      </main>
    </div>
  );
}
