'use client';

import type { PostDto } from '@rivalry/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Logo } from '@/components/brand';
import { Comments } from '@/components/comments';
import { PostCard } from '@/components/post-card';
import { ButtonLink } from '@/components/ui/button';
import { ListSkeleton, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { useMe } from '@/lib/hooks';
import { DISCLAIMER } from '@rivalry/shared';

/** Public post page — shared links work for signed-out visitors too. */
export default function PostPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const signedIn = !!me.data;
  const q = useQuery({ queryKey: ['post', id], queryFn: () => api<PostDto>(`/posts/${id}`) });
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-chalk/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Logo href={signedIn ? '/home' : '/'} />
          {signedIn ? (
            <ButtonLink href="/home" variant="secondary" size="sm">
              Back to feed
            </ButtonLink>
          ) : (
            <ButtonLink href="/signup" variant="accent" size="sm">
              Join free
            </ButtonLink>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-8 px-4 py-6">
        {q.isLoading ? <ListSkeleton rows={1} /> : q.error ? <ErrorState title="This post isn’t available" error={q.error} /> : <PostCard post={q.data!} linkToDetail={false} />}
        {q.data && <Comments postId={id} signedIn={signedIn} />}
        {!signedIn && (
          <div className="rounded-[24px] bg-ink p-6 text-center text-chalk">
            <p className="display text-[30px]">Got a better comeback?</p>
            <p className="mt-1 text-[14px] text-chalk/70">Make memes and videos about your rivalry in Amharic or English.</p>
            <ButtonLink href="/signup" variant="accent" className="mt-4">
              Start creating
            </ButtonLink>
          </div>
        )}
        <p className="text-center text-[11.5px] text-ink-4">
          {DISCLAIMER} <Link href="/community-rules" className="underline">Community rules</Link>
        </p>
      </main>
    </div>
  );
}
