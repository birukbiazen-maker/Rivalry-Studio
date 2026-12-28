'use client';

import { containsEthiopic, type PostDto, REACTION_KINDS, type ReactionKind } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Flag, Flame, Goal, Handshake, Laugh, type LucideIcon, MessageCircle, MoreHorizontal, Play, Reply, Share2, Snowflake, Sparkles, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ClubCrest } from './club';
import { MemePreview } from './meme-preview';
import { ReportDialog } from './report-dialog';
import { IconButton } from './ui/button';
import { Menu } from './ui/overlay';
import { Avatar, Badge } from './ui/primitives';
import { errorMessage, useToast } from './ui/toast';
import { feedReason } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';

export const REACTION_ICONS: Record<ReactionKind, { icon: LucideIcon; color: string }> = {
  laugh: { icon: Laugh, color: 'text-gold' },
  fire: { icon: Flame, color: 'text-flare' },
  goal: { icon: Goal, color: 'text-pitch' },
  cold: { icon: Snowflake, color: 'text-sky' },
  respect: { icon: Handshake, color: 'text-ink' },
};

function Media({ post }: { post: PostDto }) {
  const t = useT();
  const p = post.project;
  const [playing, setPlaying] = useState(false);
  if (!p) return null;
  if (p.kind === 'VIDEO' && p.output) {
    return (
      <div className="relative mx-auto aspect-[9/16] max-h-[640px] overflow-hidden rounded-2xl bg-ink">
        {playing ? (
          <video src={p.output.url} poster={p.thumbnail?.url} controls autoPlay playsInline className="size-full object-contain" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0" aria-label={`${t.post.playVideo(p.title)}${p.durationSec ? `, ${p.durationSec}s` : ''}`}>
            {p.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.thumbnail.url} alt="" className="size-full object-cover" loading="lazy" />
            )}
            <span className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
            <span className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-lime text-ink shadow-lg transition group-hover:scale-105">
              <Play className="ml-1 size-7 fill-ink" />
            </span>
            {p.durationSec && <span className="absolute bottom-3 right-3 rounded-full bg-ink/80 px-2 py-0.5 text-[12px] font-bold text-chalk">{p.durationSec}s</span>}
          </button>
        )}
      </div>
    );
  }
  if (p.output && (p.kind === 'MEME' || p.kind === 'IMAGE')) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.output.url} alt={p.meme ? `${p.meme.topText} ${p.meme.bottomText}` : p.title} className="w-full rounded-2xl bg-chalk-2 ring-1 ring-line" loading="lazy" />;
  }
  if (p.meme) return <MemePreview spec={p.meme} className="rounded-2xl ring-1 ring-line" />;
  return null;
}

export function ReactionBar({ post, onChange }: { post: PostDto; onChange: (p: PostDto) => void }) {
  const toast = useToast();
  const t = useT();
  const m = useMutation({
    mutationFn: (kind: ReactionKind | null) =>
      kind ? api<PostDto>(`/posts/${post.id}/reactions`, { method: 'POST', body: { kind } }) : api<PostDto>(`/posts/${post.id}/reactions`, { method: 'DELETE' }),
    onSuccess: onChange,
    onError: (e) => toast({ tone: 'error', title: t.post.reactionNotSaved, description: errorMessage(e) }),
  });
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t.post.reactions}>
      {REACTION_KINDS.map((k) => {
        const { icon: I, color } = REACTION_ICONS[k];
        const mine = post.myReaction === k;
        const n = post.reactions[k];
        return (
          <button
            key={k}
            type="button"
            aria-pressed={mine}
            aria-label={`${t.meta.reaction[k]}${n ? `, ${n}` : ''}`}
            title={t.meta.reaction[k]}
            disabled={m.isPending}
            onClick={() => m.mutate(mine ? null : k)}
            className={cn(
              'inline-flex h-10 items-center gap-1 rounded-full px-3 text-[12.5px] font-bold transition active:scale-95 sm:h-8 sm:px-2.5',
              mine ? 'bg-ink text-chalk' : 'bg-chalk text-ink-2 hover:bg-chalk-2',
            )}
          >
            <I className={cn('size-4', mine ? 'text-lime' : color)} strokeWidth={2.2} />
            {n > 0 && <span className="tabular">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function PostCard({ post: initial, onDeleted, linkToDetail = true }: { post: PostDto; onDeleted?: () => void; linkToDetail?: boolean }) {
  const [post, setPost] = useState(initial);
  const [reporting, setReporting] = useState(false);
  useEffect(() => {
    setPost(initial);
  }, [initial]);
  const toast = useToast();
  const qc = useQueryClient();
  const am = containsEthiopic(post.body);
  const t = useT();
  const fmt = useFormat();

  async function share() {
    const url = `${window.location.origin}/p/${post.id}`;
    try {
      if (navigator.share) await navigator.share({ title: post.project?.title ?? 'SceneAi', text: post.body.slice(0, 120), url });
      else {
        await navigator.clipboard.writeText(url);
        toast({ tone: 'success', title: t.common.linkCopied, description: t.post.linkCopiedBody });
      }
      const r = await api<{ shareCount: number }>(`/posts/${post.id}/share`, { method: 'POST' });
      setPost((p) => ({ ...p, shareCount: r.shareCount }));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast({ tone: 'error', title: t.post.couldNotShare, description: errorMessage(e) });
    }
  }

  async function remove() {
    try {
      await api(`/posts/${post.id}`, { method: 'DELETE' });
      toast({ tone: 'success', title: t.post.deleted });
      qc.invalidateQueries({ queryKey: ['feed'] });
      onDeleted?.();
    } catch (e) {
      toast({ tone: 'error', title: t.post.couldNotDelete, description: errorMessage(e) });
    }
  }

  return (
    <article className="rounded-[var(--radius-card)] bg-paper p-4 shadow-[var(--shadow-card)] ring-1 ring-line/70 sm:p-5">
      <header className="flex items-start gap-3">
        <Link href={`/u/${post.author.username}`} className="shrink-0">
          <Avatar src={post.author.avatarUrl} name={post.author.displayName} size={42} ring={post.author.favoriteClub?.primaryColor} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Link href={`/u/${post.author.username}`} className="truncate text-[15px] font-bold text-ink hover:underline">
              {post.author.displayName}
            </Link>
            {post.author.favoriteClub && <ClubCrest club={post.author.favoriteClub} size={18} />}
            <span className="text-[12px] font-semibold text-ink-4">{t.common.level(post.author.level)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-ink-3">
            <span>@{post.author.username}</span>
            <span aria-hidden>·</span>
            <Link href={`/p/${post.id}`} className="hover:underline">
              <time dateTime={post.createdAt}>{fmt.timeAgo(post.createdAt)}</time>
            </Link>
            {post.community && (
              <>
                <span aria-hidden>·</span>
                <Link href={`/c/${post.community.slug}`} className="font-semibold text-pitch hover:underline">
                  {post.community.name}
                </Link>
              </>
            )}
          </div>
        </div>
        <Menu
          trigger={
            <IconButton label={t.post.options} size="sm">
              <MoreHorizontal className="size-5" />
            </IconButton>
          }
          items={[
            { label: t.common.copyLink, icon: <Share2 className="size-4" />, onSelect: share },
            ...(post.isMine
              ? [{ label: t.post.deletePost, icon: <Trash2 className="size-4" />, onSelect: remove, danger: true }]
              : [{ label: t.common.report, icon: <Flag className="size-4" />, onSelect: () => setReporting(true), danger: true }]),
          ]}
        />
      </header>

      {(post.reason || post.fixture) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {post.reason && <Badge tone="lime" icon={<Sparkles className="size-3" />}>{feedReason(post.reason, t)}</Badge>}
          {post.fixture && <Badge tone="sky">{`${post.fixture.homeName} v ${post.fixture.awayName}`}</Badge>}
        </div>
      )}

      {post.replyTo && (
        <Link href={`/p/${post.replyTo.id}`} className="mt-3 inline-flex max-w-full items-start gap-1.5 text-[13.5px] font-semibold text-ink-2 hover:underline">
          <Reply className="mt-0.5 size-4 shrink-0 text-pitch" aria-hidden />
          <span className="line-clamp-2">{t.banter.answering(post.replyTo.author.displayName, post.replyTo.title)}</span>
        </Link>
      )}
      {post.sentTo && <p className="mt-3 text-[13px] text-ink-3">{post.isMine ? t.banter.sentTo(post.sentTo.displayName) : t.banter.madeForYou(post.author.displayName)}</p>}

      {post.body && (
        <p lang={am ? 'am' : post.language} dir="auto" className={cn('mt-3 whitespace-pre-line text-[15.5px] leading-relaxed text-ink', am && 'am text-[16px]')}>
          {post.body}
        </p>
      )}

      {post.project && (
        <div className="mt-3">
          {linkToDetail && post.project.kind !== 'VIDEO' ? (
            <Link href={`/p/${post.id}`} aria-label={t.post.open}>
              <Media post={post} />
            </Link>
          ) : (
            <Media post={post} />
          )}
          {post.project.friend && (
            <p className="mt-2 text-[13px] text-ink-2">
              <Link href={`/u/${post.project.friend.username}`} className="font-semibold hover:underline">
                {t.friendFan.asRival(post.project.friend.displayName)}
              </Link>
            </p>
          )}
          {post.project.isFictional && <p className="mt-2 text-[11.5px] font-medium text-ink-4">{t.post.fiction}</p>}
        </div>
      )}

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <ReactionBar post={post} onChange={setPost} />
        <div className="flex items-center gap-1">
          {post.replyCount > 0 && (
            <Link href={`/p/${post.id}#banter`} className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-ink-3 hover:bg-chalk hover:text-ink sm:h-8 sm:px-2.5">
              <Reply className="size-4" aria-hidden />
              {t.banter.answers(post.replyCount)}
            </Link>
          )}
          <Link href={`/p/${post.id}#comments`} className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-ink-3 hover:bg-chalk hover:text-ink sm:h-8 sm:px-2.5">
            <MessageCircle className="size-4" />
            <span className="tabular">{post.commentCount}</span>
            <span className="sr-only">{t.post.comments}</span>
          </Link>
          <button type="button" onClick={share} className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-ink-3 hover:bg-chalk hover:text-ink sm:h-8 sm:px-2.5">
            <Share2 className="size-4" />
            <span className="tabular">{post.shareCount || ''}</span>
            <span className="sr-only">{t.common.share}</span>
          </button>
        </div>
      </footer>
      <ReportDialog open={reporting} onOpenChange={setReporting} targetType="post" targetId={post.id} />
    </article>
  );
}
