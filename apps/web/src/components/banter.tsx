'use client';

import type { BanterDto, PostDto } from '@sceneai/shared';
import * as RDialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Pause, Play, Reply, RotateCcw, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { replyPath } from '@/lib/use-reply';
import { useT } from '@/i18n/provider';
import { MemePreview } from './meme-preview';
import { Button, ButtonLink } from './ui/button';
import { Avatar } from './ui/primitives';

/** How long a picture stays up when the back-and-forth plays through. */
const PICTURE_MS = 6000;

export const postTitle = (p: PostDto) => p.project?.title ?? p.body.replace(/\s+/g, ' ').trim().slice(0, 80);
const isVideo = (p: PostDto) => p.project?.kind === 'VIDEO' && !!p.project.output;
/** What can be shown on the big screen; written banter is read on its own page. */
const canPlay = (p: PostDto) => isVideo(p) || !!p.project?.meme || (p.project?.kind !== 'VIDEO' && !!p.project?.output);

function Picture({ post, className }: { post: PostDto; className?: string }) {
  const p = post.project;
  // eslint-disable-next-line @next/next/no-img-element
  if (p?.output && p.kind !== 'VIDEO') return <img src={p.output.url} alt={p.meme ? `${p.meme.topText} ${p.meme.bottomText}` : p.title} className={cn('object-contain', className)} />;
  return p?.meme ? <MemePreview spec={p.meme} className={cn('aspect-square', className)} /> : null;
}

/** A small picture of a post; of written banter, its first words. */
export function PostThumb({ post, className }: { post: PostDto; className?: string }) {
  const p = post.project;
  const src = p?.thumbnail?.url ?? (p?.kind === 'VIDEO' ? undefined : p?.output?.url);
  return (
    <span className={cn('relative block shrink-0 overflow-hidden rounded-xl bg-ink', className)} aria-hidden>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" loading="lazy" />
      ) : p?.meme ? (
        <MemePreview spec={p.meme} className="size-full" />
      ) : (
        <span className="line-clamp-4 p-1.5 text-[10px] leading-snug text-chalk/80">{postTitle(post)}</span>
      )}
      {p?.kind === 'VIDEO' && (
        <span className="absolute inset-0 grid place-items-center bg-ink/15">
          <Play className="size-4 fill-chalk text-chalk" />
        </span>
      )}
    </span>
  );
}

/** Everyone's part in order, full screen, one after the other. Pictures stay up for a few seconds. */
function BanterPlayer({ line, onClose }: { line: PostDto[]; onClose: () => void }) {
  const t = useT();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const [broken, setBroken] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const post = line[at];
  const last = line[line.length - 1]!;
  const moving = !!post && isVideo(post);

  const go = (to: number) => {
    setHeld(false);
    setBroken(false);
    setAt(Math.max(0, to));
  };
  // One player for every video: phones let it go on by itself because the first tap started it.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (!moving) return v.pause();
    v.load();
    void v.play().catch(() => undefined); // its own play button is there if the browser wants a tap
  }, [at, moving]);
  useEffect(() => {
    if (!post || moving || held) return;
    const timer = setTimeout(() => go(at + 1), PICTURE_MS);
    return () => clearTimeout(timer);
  }, [post, moving, held, at]);

  return (
    <RDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-ink" />
        <RDialog.Content aria-describedby={undefined} className="fixed inset-0 z-50 mx-auto flex max-w-[720px] flex-col p-4 text-chalk focus:outline-none">
          <div className="flex gap-1.5" aria-hidden>
            {line.map((p, i) => (
              <span key={p.id} className={cn('h-1 flex-1 rounded-full', i < at ? 'bg-chalk' : i === at ? 'bg-lime' : 'bg-chalk/25')} />
            ))}
          </div>
          <div className="mt-3 flex items-center gap-3">
            {post && <Avatar src={post.author.avatarUrl} name={post.author.displayName} size={36} />}
            <div className="min-w-0 flex-1" aria-live="polite">
              <RDialog.Title className="truncate text-[15px] font-bold">{post ? t.banter.now(at + 1, line.length, post.author.displayName) : t.banter.title}</RDialog.Title>
              {post && <p className="truncate text-[13px] text-chalk/70">{postTitle(post)}</p>}
            </div>
            <RDialog.Close className="grid size-10 shrink-0 place-items-center rounded-full text-chalk hover:bg-chalk/10" aria-label={t.common.close}>
              <X className="size-5" />
            </RDialog.Close>
          </div>
          <div className="relative my-3 grid min-h-0 flex-1 place-items-center">
            <video ref={video} src={moving ? post.project!.output!.url : undefined} poster={moving ? post.project!.thumbnail?.url : undefined} controls playsInline onEnded={() => go(at + 1)} onError={() => moving && setBroken(true)} className={cn('absolute inset-0 size-full rounded-2xl object-contain', (!moving || broken) && 'invisible')} />
            {broken && <p className="relative text-[15px] text-chalk/80">{t.banter.cantPlay}</p>}
            {post && !moving && <Picture post={post} className="absolute inset-0 m-auto max-h-full max-w-full rounded-2xl" />}
            {!post && (
              <div className="relative text-center">
                <p className="display text-[40px]">{t.banter.end}</p>
                <p className="mt-1 text-[15px] text-chalk/70">{t.banter.endBody}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {!last.isMine && (
                    <ButtonLink href={replyPath(last)} variant="accent" icon={<Reply className="size-5" />}>
                      {t.banter.makeAnswer}
                    </ButtonLink>
                  )}
                  <Button variant="inverse" icon={<RotateCcw className="size-4" />} onClick={() => go(0)}>
                    {t.banter.again}
                  </Button>
                </div>
              </div>
            )}
          </div>
          <div className="safe-bottom flex items-center justify-between">
            <Button variant="inverse" size="sm" disabled={at === 0} icon={<ChevronLeft className="size-4" />} onClick={() => go(at - 1)}>
              {t.banter.previous}
            </Button>
            {post && !moving && (
              <Button variant="inverse" size="sm" icon={held ? <Play className="size-4" /> : <Pause className="size-4" />} onClick={() => setHeld((v) => !v)}>
                {held ? t.banter.resume : t.banter.pause}
              </Button>
            )}
            <Button variant="inverse" size="sm" disabled={!post} iconRight={<ChevronRight className="size-4" />} onClick={() => go(at + 1)}>
              {t.banter.next}
            </Button>
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

/** The exchange a post is part of: every part in order, and a button that plays them through. */
export function BanterStrip({ banter }: { banter: BanterDto }) {
  const t = useT();
  const [playing, setPlaying] = useState(false);
  const playable = banter.line.filter(canPlay);
  const here = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    // Bring the part being read into view, sideways only.
    const el = here.current;
    const box = el?.closest('ol');
    if (el && box) box.scrollLeft = el.offsetLeft - box.offsetLeft - (box.clientWidth - el.clientWidth) / 2;
  }, [banter.at]);
  if (banter.line.length < 2 && !banter.cut) return null;
  return (
    <section id="banter" aria-label={t.banter.title} className="scroll-mt-20 rounded-[24px] bg-paper p-4 shadow-[var(--shadow-card)] ring-1 ring-line/70">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-bold text-ink">{t.banter.title}</h2>
        {playable.length > 1 && (
          <Button size="sm" variant="accent" icon={<Play className="size-4 fill-ink" />} onClick={() => setPlaying(true)}>
            {t.banter.playAll}
          </Button>
        )}
      </div>
      {banter.cut && <p className="mt-2 text-[13px] text-ink-3">{t.banter.cut}</p>}
      {banter.line.length > 1 && (
        <ol className="-mx-4 mt-3 flex gap-3 overflow-x-auto px-4 py-1.5">
          {banter.line.map((p, i) => (
            <li key={p.id} className="w-[84px] shrink-0">
              <Link ref={i === banter.at ? here : undefined} href={`/p/${p.id}`} aria-current={i === banter.at ? 'page' : undefined} className="block rounded-xl text-center">
                <PostThumb post={p} className={cn('h-[112px] w-[84px]', i === banter.at && 'ring-[3px] ring-lime ring-offset-2 ring-offset-paper')} />
                <span className="mt-1.5 flex items-center justify-center gap-1 text-[12px] font-semibold text-ink-2">
                  <span className="tabular text-ink-4">{i + 1}</span> <span className="truncate">{p.author.displayName}</span>
                </span>
                <span className="sr-only">{postTitle(p)}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      {playing && <BanterPlayer line={playable} onClose={() => setPlaying(false)} />}
    </section>
  );
}

/** Other fans' answers to the same post. */
export function OtherAnswers({ posts }: { posts: PostDto[] }) {
  const t = useT();
  if (!posts.length) return null;
  return (
    <section aria-label={t.banter.others}>
      <h2 className="text-[16px] font-bold text-ink">{t.banter.others}</h2>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[24px] bg-paper ring-1 ring-line/70">
        {posts.map((p) => (
          <li key={p.id}>
            <Link href={`/p/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-chalk">
              <PostThumb post={p} className="h-[60px] w-[46px]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-semibold text-ink">{postTitle(p)}</span>
                <span className="block truncate text-[13px] text-ink-3">{p.author.displayName}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-4" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
