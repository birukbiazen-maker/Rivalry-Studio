'use client';

import { type CommentDto, containsArabic, containsEthiopic } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Reply, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ReportDialog } from './report-dialog';
import { Button } from './ui/button';
import { Textarea } from './ui/form';
import { Avatar, Skeleton } from './ui/primitives';
import { errorMessage, useToast } from './ui/toast';
import { useFormat, useT } from '@/i18n/provider';

export function Comments({ postId, signedIn }: { postId: string; signedIn: boolean }) {
  const t = useT();
  const fmt = useFormat();
  const toast = useToast();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<CommentDto | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['comments', postId], queryFn: () => api<CommentDto[]>(`/posts/${postId}/comments`) });
  const add = useMutation({
    mutationFn: () => api<CommentDto>(`/posts/${postId}/comments`, { method: 'POST', body: { body, parentId: replyTo?.id ?? null } }),
    onSuccess: () => {
      setBody('');
      setReplyTo(null);
      qc.invalidateQueries({ queryKey: ['comments', postId] });
    },
    onError: (e) => toast({ tone: 'error', title: t.comments.notPosted, description: errorMessage(e) }),
  });
  const del = useMutation({
    mutationFn: (id: string) => api(`/comments/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comments', postId] }),
    onError: (e) => toast({ tone: 'error', title: t.comments.couldNotDelete, description: errorMessage(e) }),
  });
  const roots = (q.data ?? []).filter((c) => !c.parentId);
  const replies = (id: string) => (q.data ?? []).filter((c) => c.parentId === id);

  const Item = ({ c, nested }: { c: CommentDto; nested?: boolean }) => (
    <div className={cn('flex gap-3', nested && 'ml-11')}>
      <Avatar src={c.author.avatarUrl} name={c.author.displayName} size={32} ring={c.author.favoriteClub?.primaryColor} />
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl bg-chalk px-3.5 py-2.5">
          <div className="flex items-baseline gap-2">
            <Link href={`/u/${c.author.username}`} className="text-[13.5px] font-bold text-ink hover:underline">
              {c.author.displayName}
            </Link>
            <span className="text-[11.5px] text-ink-4">{fmt.timeAgo(c.createdAt)}</span>
          </div>
          <p lang={containsEthiopic(c.body) ? 'am' : containsArabic(c.body) ? 'ar' : 'en'} dir="auto" className={cn('mt-0.5 whitespace-pre-line text-[14.5px] text-ink-2', containsEthiopic(c.body) && 'am')}>
            {c.body}
          </p>
        </div>
        {signedIn && (
          <div className="mt-1 flex gap-3 pl-2 text-[12px] font-semibold text-ink-3">
            {!nested && (
              <button type="button" onClick={() => setReplyTo(c)} className="flex items-center gap-1 hover:text-ink">
                <Reply className="size-3.5" /> {t.comments.reply}
              </button>
            )}
            {c.isMine ? (
              <button type="button" onClick={() => del.mutate(c.id)} className="flex items-center gap-1 hover:text-danger">
                <Trash2 className="size-3.5" /> {t.common.delete}
              </button>
            ) : (
              <button type="button" onClick={() => setReporting(c.id)} className="flex items-center gap-1 hover:text-danger">
                <Flag className="size-3.5" /> Report
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <section id="comments" className="scroll-mt-24">
      <h2 className="mb-4 text-[17px] font-bold text-ink">{t.comments.title} {q.data ? `· ${q.data.length}` : ''}</h2>
      {signedIn ? (
        <form
          className="mb-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) add.mutate();
          }}
        >
          {replyTo && (
            <div className="mb-2 flex items-center justify-between rounded-xl bg-sky-50 px-3 py-1.5 text-[12.5px] text-ink-2">
              {t.comments.replyingTo(replyTo.author.displayName)}
              <button type="button" className="font-semibold" onClick={() => setReplyTo(null)}>
                {t.common.cancel}
              </button>
            </div>
          )}
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} placeholder={t.comments.placeholder} aria-label={t.comments.write} className="min-h-20" />
          <div className="mt-2 flex justify-end">
            <Button type="submit" size="sm" disabled={!body.trim()} loading={add.isPending}>
              {t.comments.comment}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mb-6 rounded-2xl bg-chalk p-4 text-[14px] text-ink-2">
          <Link href="/signup" className="font-bold text-ink underline">
            {t.comments.join}
          </Link>{' '}
          {t.comments.toComment}
        </p>
      )}
      {q.isLoading ? (
        <Skeleton className="h-24" />
      ) : roots.length === 0 ? (
        <p className="text-[14px] text-ink-3">{t.comments.none}</p>
      ) : (
        <ul className="space-y-4">
          {roots.map((c) => (
            <li key={c.id} className="space-y-3">
              <Item c={c} />
              {replies(c.id).length > 0 && (
                <ul className="space-y-3" aria-label={t.comments.repliesTo(c.author.displayName)}>
                  {replies(c.id).map((r) => (
                    <li key={r.id}>
                      <Item c={r} nested />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {reporting && <ReportDialog open onOpenChange={(o) => !o && setReporting(null)} targetType="comment" targetId={reporting} />}
    </section>
  );
}
