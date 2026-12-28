'use client';

import { COVER_LOOKS, COVER_PLACES, type CoverLook, MAX_HEADLINE, type PostingDto } from '@sceneai/shared';
import { useMutation } from '@tanstack/react-query';
import { Download, ImageIcon, Trash2 } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Segmented } from '@/components/ui/form';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { inLanguage } from '@/lib/language';
import { useT } from '@/i18n/provider';

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;
const chip = (on: boolean) => cn('rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1', on ? 'bg-ink text-chalk ring-ink' : 'bg-chalk text-ink-2 ring-line hover:ring-ink-3');

/** A picture of the video with a few big words on it. The server makes it, from the creator's own footage where it can. */
export function CoverMaker({ data, video, onChange }: { data: PostingDto; video: RefObject<HTMLVideoElement | null>; onChange: (d: PostingDto) => void }) {
  const t = useT();
  const p = t.posting;
  const toast = useToast();
  const { cover, pictures, pack } = data;
  const renderId = data.video.renderId;
  const [atMs, setAtMs] = useState(pictures[0] ?? 0);
  const [now, setNow] = useState(0);
  const [headline, setHeadline] = useState(cover?.headline ?? pack.headlines[0] ?? '');
  const [look, setLook] = useState<CoverLook>(cover?.look ?? 'shout');
  const [place, setPlace] = useState<(typeof COVER_PLACES)[number]>(cover?.place ?? 'top');
  // Where the creator stopped the video above is a picture to pick, too.
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const read = () => setNow(Math.floor(el.currentTime * 1000));
    el.addEventListener('timeupdate', read);
    el.addEventListener('seeked', read);
    return () => {
      el.removeEventListener('timeupdate', read);
      el.removeEventListener('seeked', read);
    };
  }, [video]);

  const make = useMutation({
    mutationFn: () => api<PostingDto>(`/posting/${data.projectId}/cover`, { method: 'POST', body: { renderId, atMs, headline, look, place } }),
    onSuccess: (d) => {
      onChange(d);
      toast({ tone: 'success', title: p.coverMade });
    },
    onError: (e) => toast({ tone: 'error', title: p.couldNotCover, description: errorMessage(e) }),
  });
  const remove = useMutation({
    mutationFn: () => api<PostingDto>(`/posting/${data.projectId}/cover`, { method: 'DELETE' }),
    onSuccess: onChange,
    onError: (e) => toast({ tone: 'error', title: p.couldNotCover, description: errorMessage(e) }),
  });
  const file = cover?.file;
  const inVideo = inLanguage(pack.language);
  const others = pack.headlines.filter((h) => h !== headline);

  return (
    <div className="grid gap-6 sm:grid-cols-[minmax(160px,240px)_1fr]">
      <div className="space-y-3">
        {file ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={file.url} alt={p.coverAlt} width={file.width ?? undefined} height={file.height ?? undefined} className="h-auto w-full rounded-2xl ring-1 ring-line" />
            {cover.renderId !== renderId && <p className="text-[13px] text-ink-3">{p.coverOld}</p>}
            <div className="flex flex-wrap gap-2">
              <a href={file.url} download={`sceneai-thumbnail-${data.projectId}.jpg`} className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-paper px-4 text-[13px] font-semibold text-ink ring-1 ring-line-2 hover:ring-ink-3">
                <Download className="size-4" aria-hidden /> {p.downloadCover}
              </a>
              <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" aria-hidden />} loading={remove.isPending} onClick={() => remove.mutate()}>
                {p.removeCover}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-2 bg-chalk px-4 py-10 text-center">
            <ImageIcon className="size-7 text-ink-4" aria-hidden />
            <p className="text-[13.5px] text-ink-3">{p.coverNone}</p>
          </div>
        )}
      </div>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-semibold text-ink">{p.picture}</legend>
          <div className="flex flex-wrap gap-2">
            {pictures.map((ms, i) => (
              <button
                key={ms}
                type="button"
                aria-pressed={atMs === ms}
                className={chip(atMs === ms)}
                onClick={() => {
                  setAtMs(ms);
                  // Shows it in the video above.
                  if (video.current) {
                    video.current.pause();
                    video.current.currentTime = ms / 1000;
                  }
                }}
              >
                {p.moment(i + 1, clock(ms))}
              </button>
            ))}
            {!pictures.includes(now) && (
              <button type="button" aria-pressed={atMs === now} className={chip(atMs === now)} onClick={() => setAtMs(now)}>
                {p.now(clock(now))}
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[12.5px] text-ink-3">{p.nowHint}</p>
        </fieldset>
        <Field label={p.headline} htmlFor="cover-headline" hint={p.headlineHint}>
          <Input id="cover-headline" {...inVideo} value={headline} maxLength={MAX_HEADLINE} onChange={(e) => setHeadline(e.target.value)} />
        </Field>
        {others.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {others.map((h) => (
              <button key={h} type="button" {...inVideo} className={chip(false)} onClick={() => setHeadline(h)}>
                {h}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <div className="space-y-1.5">
            <div className="text-[13px] font-semibold text-ink">{p.look}</div>
            <Segmented size="sm" ariaLabel={p.look} value={look} onChange={setLook} options={COVER_LOOKS.map((x) => ({ value: x, label: p.looks[x] }))} />
          </div>
          <div className="space-y-1.5">
            <div className="text-[13px] font-semibold text-ink">{p.place}</div>
            <Segmented size="sm" ariaLabel={p.place} value={place} onChange={setPlace} options={COVER_PLACES.map((x) => ({ value: x, label: p.places[x] }))} />
          </div>
        </div>
        <Button icon={<ImageIcon className="size-4" aria-hidden />} loading={make.isPending} onClick={() => make.mutate()}>
          {file ? p.makeAnother : p.makeCover}
        </Button>
      </div>
    </div>
  );
}
