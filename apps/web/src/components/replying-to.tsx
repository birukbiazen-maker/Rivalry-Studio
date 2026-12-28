'use client';

import type { PostRefDto } from '@sceneai/shared';
import { Reply } from 'lucide-react';
import Link from 'next/link';
import { useT } from '@/i18n/provider';

/** Says which shared post is being answered, with a way back to it. */
export function ReplyingTo({ post }: { post: PostRefDto }) {
  const t = useT();
  return (
    <Link href={`/p/${post.id}`} className="mt-2 inline-flex items-start gap-1.5 text-[14px] font-semibold text-ink-2 underline decoration-lime decoration-2 underline-offset-4">
      <Reply className="mt-0.5 size-4 shrink-0" aria-hidden /> {t.common.replyingTo(post.title, post.author.displayName)}
    </Link>
  );
}
