'use client';

import { type ClipEffect, computeTimeline, formatDuration, type MashupSourceDto, MAX_CLIPS, type MomentDto, moveTo, plainLine, type TimelineClip, trimEnd, trimStart } from '@sceneai/shared';
import { Crosshair, GripVertical, type LucideIcon, Mic, Plus, Redo2, Rewind, Snowflake, Timer, UserRound, Undo2, Vibrate, Volume2, VolumeX, ZoomIn } from 'lucide-react';
import { type PointerEvent as Pointer, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';
import type { Spoken } from './speech';
import { type Clock, useClock } from './state';

const EFFECT_ICONS: Record<ClipEffect, LucideIcon | null> = { none: null, zoom: ZoomIn, punch: ZoomIn, slowmo: Timer, shake: Vibrate, freeze: Snowflake };

/** Pixels for a second of video, and the narrowest a clip is drawn: enough to read and to grab. */
const PER_SECOND = 40;
const NARROWEST = 84;
const GAP = 6;
/** One colour per video, so it shows where each clip comes from. The number beside it says the same. */
const MARKS = ['#c6f432', '#ff8a5c', '#7fb0ff', '#ffd057', '#e59cff', '#6fe0c0'];

export function SourceMark({ index, className }: { index: number; className?: string }) {
  return (
    <span className={cn('grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-black text-ink', className)} style={{ background: MARKS[index % MARKS.length] }}>
      {index + 1}
    </span>
  );
}

export function TimelineTrack({ clips, sources, moments, spoken, selected, onSelect, onChange, onAdd, onReact, clock, playing, undo, disabled }: {
  clips: TimelineClip[];
  sources: Map<string, MashupSourceDto>;
  moments: Map<string, MomentDto>;
  /** What is said over the clips. */
  spoken: Spoken[];
  selected: string | null;
  onSelect: (id: string, at?: 'start' | 'end') => void;
  onChange: (next: TimelineClip[], gesture?: string) => void;
  onAdd: () => void;
  /** Finds places for the creator's own reactions; null without recordings. */
  onReact: (() => void) | null;
  clock: Clock;
  playing: boolean;
  undo: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean };
  disabled: boolean;
}) {
  const t = useT().mashup;
  const scroller = useRef<HTMLDivElement>(null);
  const blocks = useRef(new Map<string, HTMLLIElement>());
  const layout = useMemo(() => computeTimeline(clips), [clips]);
  const widths = clips.map((c) => Math.max(NARROWEST, (c.durationMs / 1000) * PER_SECOND));
  const lefts = widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b + GAP, 0));
  const [drag, setDrag] = useState<{ id: string; dx: number; to: number } | null>(null);
  const [said, setSaid] = useState('');
  const latest = useRef({ clips, lefts, widths });
  latest.current = { clips, lefts, widths };

  // The clip being worked on stays in sight.
  useEffect(() => {
    const el = selected && blocks.current.get(selected);
    const box = scroller.current;
    if (!el || !box || drag) return;
    const [left, right] = [el.offsetLeft, el.offsetLeft + el.offsetWidth];
    if (left < box.scrollLeft) box.scrollTo({ left: left - 12, behavior: 'smooth' });
    else if (right > box.scrollLeft + box.clientWidth) box.scrollTo({ left: right - box.clientWidth + 12, behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= clips.length || from === to) return;
    onChange(moveTo(clips, from, to));
    setSaid(t.movedTo(to + 1, clips.length));
  };

  /** Follows a finger or the mouse until it lets go. `true` from `begin` once it has really moved. */
  const follow = (e: Pointer, o: { move: (dx: number, x: number) => void; end: (moved: boolean) => void }) => {
    const [x0, scroll0] = [e.clientX, scroller.current?.scrollLeft ?? 0];
    let x = x0;
    let moved = false;
    let frame = 0;
    const go = () => {
      const box = scroller.current;
      if (box && moved) {
        // Near an edge, the timeline comes along.
        const r = box.getBoundingClientRect();
        const pull = x < r.left + 36 ? -10 : x > r.right - 36 ? 10 : 0;
        if (pull) box.scrollLeft += pull;
      }
      if (moved) o.move(x - x0 + (box?.scrollLeft ?? 0) - scroll0, x);
      frame = requestAnimationFrame(go);
    };
    const on = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      x = ev.clientX;
      if (Math.abs(x - x0) > 4) moved = true;
    };
    const off = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', on);
      window.removeEventListener('pointerup', off);
      window.removeEventListener('pointercancel', off);
      if (moved && ev.type === 'pointerup') {
        x = ev.clientX;
        o.move(x - x0 + (scroller.current?.scrollLeft ?? 0) - scroll0, x);
      }
      o.end(moved && ev.type === 'pointerup');
    };
    window.addEventListener('pointermove', on);
    window.addEventListener('pointerup', off);
    window.addEventListener('pointercancel', off);
    frame = requestAnimationFrame(go);
  };

  const startDrag = (e: Pointer, id: string) => {
    if (disabled || e.button !== 0) return;
    let to = -1;
    follow(e, {
      move: (dx) => {
        const { clips, lefts, widths } = latest.current;
        const from = clips.findIndex((c) => c.id === id);
        if (from < 0) return;
        const middle = lefts[from]! + widths[from]! / 2 + dx;
        // Its new place: after every other clip whose middle it has passed.
        to = clips.filter((c, i) => c.id !== id && lefts[i]! + widths[i]! / 2 < middle).length;
        setDrag({ id, dx, to });
      },
      end: (moved) => {
        setDrag(null);
        const from = latest.current.clips.findIndex((c) => c.id === id);
        if (moved && to >= 0) move(from, to);
        onSelect(id);
      },
    });
  };
  const startTrim = (e: Pointer, id: string, side: 'start' | 'end') => {
    if (disabled || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const original = clips.find((c) => c.id === id)!;
    const long = sources.get(original.sourceId)?.durationMs ?? 0;
    const gesture = `trim-${id}-${Date.now()}`;
    follow(e, {
      move: (dx) => {
        const ms = (dx / PER_SECOND) * 1000;
        const next = side === 'start' ? trimStart(original, ms) : trimEnd(original, ms, long);
        const now = latest.current.clips;
        const same = now.find((c) => c.id === id);
        if (same && (same.fromMs !== next.fromMs || same.durationMs !== next.durationMs)) {
          onChange(now.map((c) => (c.id === id ? { ...c, fromMs: next.fromMs, durationMs: next.durationMs } : c)), gesture);
          // The picture being cut at is the one to see.
          onSelect(id, side);
        }
      },
      end: () => onSelect(id),
    });
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-bold text-ink">{t.timeline(clips.length, formatDuration(layout.totalMs))}</h2>
        <div className="flex items-center gap-1">
          <span className="mr-2 hidden text-[12px] text-ink-3 md:inline">{t.dragHint}</span>
          <IconButton label={t.undo} size="sm" onClick={undo.undo} disabled={!undo.canUndo || disabled}>
            <Undo2 className="size-4" />
          </IconButton>
          <IconButton label={t.redo} size="sm" onClick={undo.redo} disabled={!undo.canRedo || disabled}>
            <Redo2 className="size-4" />
          </IconButton>
          {onReact && (
            <Button size="sm" variant="secondary" icon={<UserRound className="size-4" />} onClick={onReact} disabled={disabled || clips.length >= MAX_CLIPS}>
              {t.addReaction}
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={onAdd} disabled={disabled || clips.length >= MAX_CLIPS}>
            {t.addClip}
          </Button>
        </div>
      </div>
      <div ref={scroller} className="no-scrollbar relative overflow-x-auto rounded-2xl bg-ink/[0.05] p-2" data-testid="timeline">
        <ol className="relative flex" style={{ gap: GAP, width: 'max-content' }}>
          {clips.map((c, i) => {
            const src = sources.get(c.sourceId);
            const moment = c.momentId ? moments.get(c.momentId) : undefined;
            const on = c.id === selected;
            const dragged = drag?.id === c.id;
            const EffectIcon = EFFECT_ICONS[c.effect];
            const line = spoken.find((l) => l.clipId === c.id);
            const from = drag ? clips.findIndex((x) => x.id === drag.id) : -1;
            // The others make room where the dragged clip would land.
            const shift = !drag || dragged ? 0 : i > from && i <= drag.to ? -(widths[from]! + GAP) : i < from && i >= drag.to ? widths[from]! + GAP : 0;
            return (
              <li
                key={c.id}
                ref={(el) => void (el ? blocks.current.set(c.id, el) : blocks.current.delete(c.id))}
                data-testid="clip"
                data-from={c.fromMs}
                data-length={c.durationMs}
                className={cn('relative shrink-0 rounded-xl', dragged ? 'z-20 cursor-grabbing opacity-90 shadow-[var(--shadow-pop)]' : drag && 'transition-transform duration-150')}
                style={{ width: widths[i], transform: dragged ? `translateX(${drag.dx}px)` : shift ? `translateX(${shift}px)` : undefined }}
              >
                <button
                  type="button"
                  aria-pressed={on}
                  aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Delete"
                  // A mouse drags the clip itself; a finger scrolls the timeline, and drags by the grip.
                  onPointerDown={(e) => e.pointerType === 'mouse' && startDrag(e, c.id)}
                  onClick={() => onSelect(c.id)}
                  onKeyDown={(e) => {
                    if (disabled) return;
                    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                      e.preventDefault();
                      move(i, i + (e.key === 'ArrowLeft' ? -1 : 1));
                    } else if (e.key === 'Delete' || e.key === 'Backspace') {
                      e.preventDefault();
                      onChange(clips.filter((x) => x.id !== c.id));
                    }
                  }}
                  className={cn('block w-full select-none overflow-hidden rounded-xl text-left ring-2 transition-shadow', on ? 'ring-ink' : 'ring-transparent hover:ring-line-2')}
                >
                  <span className="sr-only">{t.clip(i + 1)}</span>
                  <span className="relative block h-[72px] bg-pitch-800">
                    {(moment?.thumbnail ?? src?.thumbnail) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={moment?.thumbnail ?? src!.thumbnail!} alt="" draggable={false} className="size-full object-cover" />
                    )}
                    <SourceMark index={src?.order ?? 0} className={cn('absolute top-1.5', on ? 'left-4' : 'left-1.5')} />
                    <span className={cn('absolute bottom-1.5 flex items-center gap-1 rounded bg-ink/85 px-1 text-[10px] font-bold text-chalk', on ? 'right-4' : 'right-1.5')}>
                      {c.replay && <Rewind className="size-3" aria-hidden />}
                      {EffectIcon && <EffectIcon className="size-3" aria-hidden />}
                      {c.mark !== 'none' && <Crosshair className="size-3" aria-hidden />}
                      {c.sound !== 'none' && <Volume2 className="size-3" aria-hidden />}
                      {c.volume === 0 && <VolumeX className="size-3" aria-hidden />}
                      {c.speed !== 1 && <span>{c.speed}×</span>}
                      <span className="tabular">{formatDuration(c.durationMs)}</span>
                    </span>
                  </span>
                  <span className="block bg-paper px-2 py-1">
                    <span dir="auto" className="block truncate text-[11px] font-semibold text-ink-2">{c.caption || '—'}</span>
                    <span className="block truncate text-[10px] text-ink-3">{c.role ? t.story[c.role] : (src?.title ?? '')}</span>
                    {spoken.length > 0 && (
                      <span className={cn('mt-0.5 flex h-[18px] items-center gap-1 rounded px-1 text-[10px] font-semibold', line && (line.place.over ? 'bg-danger-50 text-danger' : line.by === 'b' ? 'bg-ink text-chalk' : 'bg-lime-soft text-ink'))} data-testid={line && 'line'} data-spoken={line && !!line.voice}>
                        {line && (
                          <>
                            <Mic className={cn('size-3 shrink-0', !line.voice && 'opacity-45')} aria-hidden />
                            <span dir="auto" className="truncate">{plainLine(line.text)}</span>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </button>
                <span onPointerDown={(e) => startDrag(e, c.id)} title={t.grip(i + 1)} aria-hidden className={cn('absolute top-1 grid size-7 cursor-grab touch-none place-items-center rounded-lg bg-ink/60 text-chalk active:cursor-grabbing', on ? 'right-4' : 'right-1')}>
                  <GripVertical className="size-4" />
                </span>
                {on && !drag && !disabled && (
                  <>
                    {(['start', 'end'] as const).map((side) => (
                      <span
                        key={side}
                        data-testid={`trim-${side}`}
                        title={side === 'start' ? t.trimStart : t.trimEnd}
                        aria-hidden
                        onPointerDown={(e) => startTrim(e, c.id, side)}
                        className={cn('absolute top-0 z-10 grid h-[72px] w-4 cursor-ew-resize touch-none place-items-center bg-lime', side === 'start' ? '-left-1 rounded-l-xl' : '-right-1 rounded-r-xl')}
                      >
                        <span className="h-6 w-0.5 rounded bg-ink/70" />
                      </span>
                    ))}
                  </>
                )}
              </li>
            );
          })}
          {clips.length > 0 && !drag && <Playhead clock={clock} starts={layout.entries.map((e) => e.startMs)} lengths={clips.map((c) => c.durationMs)} lefts={lefts} widths={widths} follow={playing ? scroller : null} />}
        </ol>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

/** The line that runs along with the preview. */
function Playhead({ clock, starts, lengths, lefts, widths, follow }: { clock: Clock; starts: number[]; lengths: number[]; lefts: number[]; widths: number[]; follow: RefObject<HTMLDivElement | null> | null }) {
  const now = useClock(clock);
  let i = starts.length - 1;
  while (i > 0 && starts[i]! > now) i--;
  const x = lefts[i]! + widths[i]! * Math.min(1, (now - starts[i]!) / lengths[i]!);
  // While it plays, the clip that is on comes into sight.
  useEffect(() => {
    const box = follow?.current;
    if (box && (lefts[i]! < box.scrollLeft || lefts[i]! + widths[i]! > box.scrollLeft + box.clientWidth)) box.scrollTo({ left: lefts[i]! - 12, behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, follow]);
  return <span aria-hidden className="pointer-events-none absolute -bottom-1 -top-1 left-0 z-10 w-0.5 rounded bg-flare" style={{ transform: `translateX(${x}px)` }} />;
}
