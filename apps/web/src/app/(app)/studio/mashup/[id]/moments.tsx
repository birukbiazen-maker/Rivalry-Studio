'use client';

import { alternatives, EMOTIONS, formatDuration, type MashupMode, type MashupSourceDto, MOMENT_CATEGORIES, type MomentDto, reactionPlaces, type TimelineClip, type UpdateMomentInput } from '@sceneai/shared';
import { EyeOff, Laugh, Play, Plus, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Switch } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Badge } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';
import { clock } from './clip-inspector';
import { SourceMark } from './timeline';

/** A moment's picture, which plays the moment itself when asked to. */
export function MomentPicture({ moment: m, source, playing, onPlaying, className }: { moment: MomentDto; source: Pick<MashupSourceDto, 'video'>; playing: boolean; onPlaying: (p: boolean) => void; className?: string }) {
  const t = useT().mashup;
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!playing || !el) return;
    const start = () => {
      el.currentTime = m.startMs / 1000;
      void el.play().catch(() => undefined);
    };
    const check = () => el.currentTime * 1000 >= m.endMs && onPlaying(false);
    if (el.readyState >= 1) start();
    else el.addEventListener('loadedmetadata', start, { once: true });
    el.addEventListener('timeupdate', check);
    el.addEventListener('ended', () => onPlaying(false), { once: true });
    return () => {
      el.removeEventListener('loadedmetadata', start);
      el.removeEventListener('timeupdate', check);
      el.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, m.id]);
  return (
    <div className={cn('relative aspect-video overflow-hidden rounded-xl bg-ink', className)}>
      {m.thumbnail && !playing && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={m.thumbnail} alt="" className="size-full object-cover" loading="lazy" />
      )}
      {playing && source.video && <video ref={video} src={source.video.url} playsInline preload="auto" className="size-full object-contain" />}
      {source.video && (
        <button type="button" onClick={() => onPlaying(!playing)} aria-label={playing ? t.stop : `${t.play}: ${t.momentOpen(t.category[m.category], clock(m.startMs))}`} className="absolute bottom-1.5 left-1.5 grid size-9 place-items-center rounded-full bg-ink/80 text-chalk hover:bg-ink">
          {playing ? <Square className="size-3.5 fill-chalk" /> : <Play className="ml-0.5 size-4 fill-chalk" />}
        </button>
      )}
      <span className="tabular absolute bottom-1.5 right-1.5 rounded bg-ink/85 px-1 text-[10px] font-bold text-chalk">{formatDuration(m.endMs - m.startMs)}</span>
    </div>
  );
}

function Comedy({ value }: { value: number }) {
  const t = useT().mashup;
  return (
    <span title={t.funnyHint} className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-3">
      <Laugh className="size-3.5" aria-hidden /> {t.funny(value)}
    </span>
  );
}

/** The moments found in one video. */
export function MomentGrid({ source, onOpen }: { source: MashupSourceDto; onOpen: (m: MomentDto) => void }) {
  const t = useT().mashup;
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {source.moments.map((m) => (
        <li key={m.id} data-testid="moment" className={cn('min-w-0', m.hidden && 'opacity-55')}>
          <MomentPicture moment={m} source={source} playing={playing === m.id} onPlaying={(p) => setPlaying(p ? m.id : null)} />
          <button type="button" onClick={() => onOpen(m)} className="mt-1.5 block w-full rounded-lg px-1 py-0.5 text-left hover:bg-ink/[0.05]">
            <span className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
              {m.hidden && <EyeOff className="size-3.5 shrink-0" aria-hidden />}
              <span className="truncate">{m.hidden ? t.leftOut : t.category[m.category]}</span>
            </span>
            {m.description && <span className="line-clamp-2 text-[12px] leading-snug text-ink-3">{m.description}</span>}
            <span className="flex items-center gap-2">
              <span className="tabular text-[11px] text-ink-3">{clock(m.startMs)}</span>
              <Comedy value={m.comedy} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One moment: watch it, say what it is, leave it out, or put it in the video. */
export function MomentDialog({ moment: m, source, onClose, onSave, onAdd }: { moment: MomentDto | null; source: MashupSourceDto | undefined; onClose: () => void; onSave: (patch: UpdateMomentInput) => void; onAdd: (() => void) | null }) {
  const t = useT().mashup;
  const [playing, setPlaying] = useState(false);
  const [words, setWords] = useState('');
  useEffect(() => {
    setWords(m?.description ?? '');
    setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id]);
  const keepWords = () => m && words.trim() !== m.description && onSave({ description: words.trim() });
  if (!m || !source) return null;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (o) return;
        keepWords();
        onClose();
      }}
      title={t.momentTitle}
      description={`${source.title} · ${clock(m.startMs)} – ${clock(m.endMs)}`}
      footer={
        onAdd && (
          <Button variant="accent" icon={<Plus className="size-4" />} onClick={() => (keepWords(), onAdd())}>
            {t.addToTimeline}
          </Button>
        )
      }
    >
      <div className="space-y-4 pb-4">
        <MomentPicture moment={m} source={source} playing={playing} onPlaying={setPlaying} />
        <div className="flex flex-wrap items-center gap-3">
          <Comedy value={m.comedy} />
          {m.evidence === 'ai' && <Badge tone="sky">{t.sure(m.confidence)}</Badge>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.whatHappens} htmlFor="moment-category">
            <Select id="moment-category" value={m.category} onChange={(e) => onSave({ category: e.target.value as MomentDto['category'] })}>
              {MOMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.category[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.feeling} htmlFor="moment-emotion">
            <Select id="moment-emotion" value={m.emotion} onChange={(e) => onSave({ emotion: e.target.value as MomentDto['emotion'] })}>
              {EMOTIONS.map((c) => (
                <option key={c} value={c}>
                  {t.emotion[c]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t.inWords} htmlFor="moment-words" hint={t.inWordsHint}>
          <Input id="moment-words" value={words} maxLength={200} onChange={(e) => setWords(e.target.value)} onBlur={keepWords} />
        </Field>
        {m.transcript && (
          <div>
            <div className="text-[13px] font-semibold text-ink-2">{t.said}</div>
            <p className="mt-1 rounded-xl bg-chalk px-3.5 py-2.5 text-[14px] text-ink-2">“{m.transcript}”</p>
          </div>
        )}
        {m.participants.length > 0 && <p className="text-[12.5px] text-ink-3">{t.names(m.participants.join(', '))}</p>}
        <Switch label={t.use} description={t.useHint} checked={!m.hidden} onCheckedChange={(v) => onSave({ hidden: !v })} />
      </div>
    </Dialog>
  );
}

/** Another moment for a place on the timeline (or a new place), the best fits first. */
export function MomentPicker({ open, onClose, clips, index, replacing, sources, mode, onPick, onPart }: {
  open: boolean;
  onClose: () => void;
  clips: TimelineClip[];
  /** The place it is for. */
  index: number;
  replacing: boolean;
  sources: MashupSourceDto[];
  mode: MashupMode;
  onPick: (m: MomentDto) => void;
  onPart: (s: MashupSourceDto) => void;
}) {
  const t = useT().mashup;
  const [playing, setPlaying] = useState<string | null>(null);
  const ready = sources.filter((s) => s.status === 'ready' && s.durationMs);
  const place = replacing ? clips : [...clips.slice(0, index), { momentId: null }, ...clips.slice(index)];
  const all = open ? (alternatives(place, index, ready.flatMap((s) => s.moments), mode) as MomentDto[]) : [];
  const used = new Set(clips.map((c) => c.momentId));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && (setPlaying(null), onClose())} size="lg" title={replacing ? t.swapTitle : t.addClipTitle} description={replacing ? t.swapBody : t.addClipBody}>
      {all.length ? (
        <ul className="grid grid-cols-2 gap-3 pb-2 sm:grid-cols-3">
          {all.map((m) => {
            const source = ready.find((s) => s.id === m.sourceId)!;
            return (
              <li key={m.id} data-testid="pick-moment" className="min-w-0">
                <MomentPicture moment={m} source={source} playing={playing === m.id} onPlaying={(p) => setPlaying(p ? m.id : null)} />
                <div className="mt-1.5 flex items-center gap-1.5">
                  <SourceMark index={source.order} />
                  <span className="truncate text-[13px] font-bold text-ink">{m.category === 'other' ? source.title : t.category[m.category]}</span>
                </div>
                <p className="line-clamp-2 min-h-4 text-[12px] leading-snug text-ink-3">{m.description || clock(m.startMs)}</p>
                {used.has(m.id) && <Badge className="mt-1">{t.inUse}</Badge>}
                <Button size="sm" variant="secondary" className="mt-1.5 w-full" onClick={() => (setPlaying(null), onPick(m))} aria-label={`${t.pick}: ${t.category[m.category]}, ${source.title}, ${clock(m.startMs)}`}>
                  {t.pick}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-4 text-[14px] text-ink-3">{t.noOther}</p>
      )}
      {!replacing && ready.length > 0 && (
        <section className="mt-4 border-t border-line pb-4 pt-4">
          <h3 className="text-[14px] font-bold text-ink">{t.anyPart}</h3>
          <p className="text-[12.5px] text-ink-3">{t.anyPartBody}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ready.map((s) => (
              <Button key={s.id} size="sm" variant="secondary" className="max-w-full" icon={<SourceMark index={s.order} />} onClick={() => onPart(s)}>
                <span className="truncate">{s.title}</span>
              </Button>
            ))}
          </div>
        </section>
      )}
    </Dialog>
  );
}

/** Where the creator's own recordings fit into the timeline: every place that suits them, the best first. */
export function useReactions(clips: TimelineClip[], sources: MashupSourceDto[]) {
  return useMemo(() => {
    const ready = sources.filter((s) => s.status === 'ready' && s.durationMs);
    const stretches = ready.filter((s) => s.type === 'recording').flatMap((s) => s.moments);
    return reactionPlaces(clips, stretches, ready.flatMap((s) => s.moments)) as { stretch: MomentDto; index: number; fit: number }[];
  }, [clips, sources]);
}

/** Their own recordings, each with the clips it answers best. */
export function ReactionPicker({ open, onClose, places, clips, sources, moments, onPut }: {
  open: boolean;
  onClose: () => void;
  places: { stretch: MomentDto; index: number }[];
  clips: TimelineClip[];
  sources: Map<string, MashupSourceDto>;
  moments: Map<string, MomentDto>;
  onPut: (stretch: MomentDto, after: number) => void;
}) {
  const t = useT().mashup;
  const [playing, setPlaying] = useState<string | null>(null);
  // Two places for each stretch are choice enough, and one clip isn't answered by everything.
  const seen = new Map<string, number>();
  const shown = places
    .filter(({ stretch, index }) => {
      const [a, b] = [stretch.id, `clip ${index}`].map((k) => seen.get(k) ?? 0) as [number, number];
      if (a >= 2 || b >= 2) return false;
      seen.set(stretch.id, a + 1).set(`clip ${index}`, b + 1);
      return true;
    })
    .slice(0, 9);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && (setPlaying(null), onClose())} size="lg" title={t.reactionTitle} description={t.reactionBody}>
      {shown.length ? (
        <ul className="grid grid-cols-2 gap-3 pb-4 sm:grid-cols-3">
          {shown.map(({ stretch: m, index }) => {
            const key = `${m.id}-${index}`;
            const to = moments.get(clips[index]?.momentId ?? '');
            const what = to && to.category !== 'other' ? t.category[to.category] : (sources.get(clips[index]?.sourceId ?? '')?.title ?? '');
            return (
              <li key={key} data-testid="reaction-place" className="flex min-w-0 flex-col">
                <MomentPicture moment={m} source={sources.get(m.sourceId)!} playing={playing === key} onPlaying={(p) => setPlaying(p ? key : null)} />
                <p className="mt-1.5 text-[13px] font-bold leading-snug text-ink">{t.reactionAfter(index + 1, what)}</p>
                <p className="mb-1.5 line-clamp-2 min-h-4 text-[12px] leading-snug text-ink-3">{m.transcript ? `“${m.transcript}”` : clock(m.startMs)}</p>
                <Button size="sm" variant="secondary" className="mt-auto w-full" onClick={() => (setPlaying(null), onPut(m, index))} aria-label={`${t.reactionPut}: ${t.reactionAfter(index + 1, what)}, ${clock(m.startMs)}`}>
                  {t.reactionPut}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-4 text-[14px] text-ink-3">{t.reactionNone}</p>
      )}
    </Dialog>
  );
}
