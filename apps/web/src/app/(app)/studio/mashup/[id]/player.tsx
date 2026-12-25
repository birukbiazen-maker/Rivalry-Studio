'use client';

import { type AspectRatio, clipCues, computeTimeline, type MashupSourceDto, movingMs, sourceAtMs, type TimelineClip, TRANSITION_MS, type VideoSettings, ZOOM_BY } from '@sceneai/shared';
import { Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VideoCaption } from '@/components/video-caption';
import { IconButton } from '@/components/ui/button';
import { playCues } from '@/lib/sim-sound';
import { useT } from '@/i18n/provider';
import { type Clock, useClock } from './state';

const SIZE: Record<AspectRatio, CSSProperties> = {
  '9:16': { width: 'min(100%, calc(min(58vh, 560px) * 9 / 16))', aspectRatio: '9 / 16' },
  '1:1': { width: 'min(100%, 56vh, 540px)', aspectRatio: '1 / 1' },
  '16:9': { width: '100%', aspectRatio: '16 / 9' },
};
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** How the picture coming in and the one going out look, `p` of the way through a transition: the render's own five. */
function crossing(kind: TimelineClip['transition'], p: number): { front: CSSProperties; back: CSSProperties } {
  switch (kind) {
    case 'slide':
      return { front: { transform: `translateX(${(1 - p) * 100}%)` }, back: { transform: `translateX(${-p * 100}%)` } };
    case 'wipe':
      return { front: { clipPath: `inset(0 0 0 ${(1 - p) * 100}%)` }, back: {} };
    case 'zoom':
      return { front: { opacity: String(clamp(p * 2 - 1)) }, back: { transform: `scale(${1 + clamp(p * 2) * 1.5})` } };
    default:
      return { front: { opacity: String(p) }, back: {} };
  }
}

/**
 * Plays the timeline from the creator's own videos, before anything is rendered: two video
 * elements take turns, so the next clip is loaded and in place when its moment comes.
 */
export function MashupPlayer({ clips, sources, settings, clock, playing, onPlaying, onStale }: { clips: TimelineClip[]; sources: Map<string, MashupSourceDto>; settings: VideoSettings; clock: Clock; playing: boolean; onPlaying: (p: boolean) => void; onStale: () => void }) {
  const t = useT().mashup;
  const layout = useMemo(() => computeTimeline(clips), [clips]);
  const frames = useRef<(HTMLDivElement | null)[]>([null, null]);
  const videos = useRef<(HTMLVideoElement | null)[]>([null, null]);
  const music = useRef<HTMLAudioElement | null>(null);
  const [front, setFront] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [broken, setBroken] = useState(false);
  const latest = useRef({ clips, sources, settings, layout, onStale });
  latest.current = { clips, sources, settings, layout, onStale };

  /** Puts both video elements where they belong at `ms`. False while the picture isn't there yet. */
  const place = useCallback((ms: number, play: boolean): boolean => {
    const { clips, sources, layout } = latest.current;
    if (!clips.length) return true;
    let top = layout.entries.findIndex((e) => ms < e.endMs);
    if (top < 0) top = clips.length - 1;
    // During a transition two clips are on: the later one is coming in over the other.
    if (top + 1 < clips.length && ms >= layout.entries[top + 1]!.startMs) top++;
    setFront(top);
    const start = layout.entries[top]!;
    const crossingNow = start.overlapMs > 0 && ms < start.startMs + start.overlapMs;
    const p = crossingNow ? clamp((ms - start.startMs) / TRANSITION_MS) : 1;
    const look = crossing(clips[top]!.transition, p);
    let there = true;
    for (const slot of [0, 1] as const) {
      const [el, frame] = [videos.current[slot], frames.current[slot]];
      if (!el || !frame) continue;
      const role = top % 2 === slot ? 'front' : crossingNow ? 'back' : 'next';
      const i = role === 'front' ? top : role === 'back' ? top - 1 : top + 1;
      const c = clips[i];
      const src = c && sources.get(c.sourceId);
      // The one waiting lies under the others. Hidden, a browser wouldn't draw its new picture in time.
      frame.style.zIndex = role === 'front' ? '2' : role === 'back' ? '1' : '0';
      if (!c || !src?.video) {
        el.pause();
        el.style.visibility = 'hidden';
        continue;
      }
      el.style.visibility = '';
      // By the video, not its address: signed addresses change, the video doesn't.
      if (el.dataset.source !== src.id) {
        el.dataset.source = src.id;
        el.src = src.video.url;
        el.load();
      }
      const into = role === 'next' ? 0 : ms - layout.entries[i]!.startMs;
      const moving = movingMs(c);
      const want = sourceAtMs(c, into) / 1000;
      const running = play && role !== 'next' && into < moving;
      if (el.playbackRate !== c.speed) el.playbackRate = c.speed;
      const off = Math.abs(el.currentTime - want);
      // While it runs, only a real gap is worth a jump; standing still, the exact picture counts.
      if (el.readyState >= 1 && !el.seeking && off > (running ? 0.3 : 0.03) && !(el.ended && want >= el.duration - 0.1)) el.currentTime = want;
      if (running && el.paused && !el.ended) void el.play().catch(() => undefined);
      else if (!running && !el.paused) el.pause();
      const fade = role === 'front' ? p : 1 - p;
      el.volume = clamp(c.volume * fade);
      el.muted = c.volume === 0 || !src.hasSound;
      el.style.objectFit = c.fit === 'fit' ? 'contain' : 'cover';
      el.style.transform = c.effect === 'zoom' ? `scale(${1 + ZOOM_BY * clamp(into / moving)})` : '';
      const back = frame.firstElementChild as HTMLElement;
      back.style.backgroundImage = c.fit === 'fit' && src.thumbnail ? `url("${src.thumbnail}")` : '';
      Object.assign(frame.style, { transform: '', opacity: '', clipPath: '' }, role === 'front' ? (p < 1 ? look.front : {}) : role === 'back' ? look.back : {});
      if (role === 'front' && (el.readyState < 2 || el.seeking)) there = false;
    }
    return there;
  }, []);

  // Standing still: a seek, an edit or another clip shows its own picture.
  useEffect(() => {
    if (playing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      // The address may still be loading: look again until the picture is there.
      if (!place(clock.get(), false)) timer = setTimeout(settle, 120);
    };
    settle();
    const stop = clock.watch(settle);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [playing, clips, sources, clock, place]);

  useEffect(() => {
    if (!playing) return;
    const { layout } = latest.current;
    if (clock.get() >= layout.totalMs - 50) clock.jump(0);
    let frame = 0;
    let before = performance.now();
    let heldSince: number | null = null;
    let sounding = -1;
    let stopSounds = () => undefined as void;
    const quiet = () => {
      stopSounds();
      stopSounds = () => undefined;
      sounding = -1;
      music.current?.pause();
    };
    /** Sound effects and music run on their own clocks: started together with the picture, and again after every jump or wait. */
    const sound = () => {
      const { clips, settings: s, layout } = latest.current;
      const now = clock.get() / 1000;
      sounding = clock.jumps();
      stopSounds();
      stopSounds = s.soundEffects ? playCues(clipCues(clips, layout.entries.map((e) => e.startMs)), { volume: s.soundVolume, from: now }) : () => undefined;
      if (s.musicTrack === 'none') return music.current?.pause();
      const url = `/api/video/music/${s.musicTrack}`;
      if (!music.current?.src.endsWith(url)) {
        music.current?.pause();
        music.current = new Audio(url);
        music.current.loop = true;
      }
      const m = music.current;
      const align = () => (m.currentTime = (clock.get() / 1000) % m.duration);
      if (m.readyState >= 1) align();
      else m.addEventListener('loadedmetadata', align, { once: true });
      void m.play().catch(() => undefined);
    };
    const tick = (now: number) => {
      // A tab that was away comes back where it was, not minutes later.
      const passed = Math.min(100, now - before);
      before = now;
      const { clips, settings: s, layout, sources } = latest.current;
      const there = place(clock.get(), true);
      if (!there) {
        heldSince ??= now;
        if (now - heldSince > 250) {
          setWaiting(true);
          if (sounding >= 0) quiet();
        }
      } else {
        if (heldSince !== null) setWaiting(false);
        heldSince = null;
        if (sounding !== clock.jumps()) sound();
        if (music.current) {
          // Under the clips' own sound the music steps back, as in the render.
          const heard = layout.entries.some((e, i) => clock.get() >= e.startMs && clock.get() < e.endMs && clips[i]!.volume > 0 && sources.get(clips[i]!.sourceId)?.hasSound);
          music.current.volume = clamp(s.musicVolume * (heard ? 0.6 : 1));
        }
        const next = clock.get() + passed;
        if (next >= layout.totalMs) {
          clock.set(layout.totalMs);
          return onPlaying(false);
        }
        clock.set(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      quiet();
      setWaiting(false);
      videos.current.forEach((v) => v?.pause());
    };
  }, [playing, clock, place, onPlaying]);
  useEffect(() => () => music.current?.pause(), []);

  // An address that ran out: fetch fresh ones. Failing again means this browser can't play the file.
  const failures = useRef(0);
  const failed = (el: HTMLVideoElement) => {
    if (!el.dataset.source || !el.error) return;
    el.dataset.source = '';
    if (++failures.current > 3) {
      setBroken(true);
      onPlaying(false);
    } else latest.current.onStale();
  };

  const toggle = () => {
    // Phones only let a video make sound if it was started by a tap: both are, once.
    if (!playing) for (const v of videos.current) if (v?.dataset.source && v.paused) void v.play().catch(() => undefined);
    onPlaying(!playing);
  };
  const goTo = (i: number) => {
    const e = layout.entries[Math.max(0, Math.min(clips.length - 1, i))];
    if (e) clock.jump(e.startMs + (e.overlapMs ? e.overlapMs : 0));
  };
  const shown = clips[Math.min(front, clips.length - 1)];

  return (
    <div className="rounded-[28px] bg-ink p-3 sm:p-4">
      <div className="flex justify-center">
        <div data-testid="mashup-preview" data-clip={front} className="relative overflow-hidden rounded-2xl bg-black [container-type:inline-size]" style={SIZE[settings.aspectRatio as AspectRatio]}>
          {([0, 1] as const).map((slot) => (
            <div key={slot} ref={(el) => void (frames.current[slot] = el)} className="absolute inset-0 overflow-hidden bg-black">
              <div className="absolute -inset-8 bg-cover bg-center opacity-80 blur-xl" aria-hidden />
              {/* Captions are drawn over it; the words said in the clips are the creator's own footage. */}
              <video ref={(el) => void (videos.current[slot] = el)} playsInline preload="auto" tabIndex={-1} onError={(e) => failed(e.currentTarget)} onLoadedData={() => (failures.current = 0)} className="absolute inset-0 size-full object-cover" />
            </div>
          ))}
          <div className="absolute inset-0 z-[3]">
            {shown && <VideoCaption text={shown.caption} s={settings} />}
            {settings.watermark && <span className="absolute right-[3.7%] top-[4.6cqw] text-[1.8cqw] font-black leading-none tracking-[0.28cqw] text-white/75">MADE WITH SceneAi</span>}
          </div>
          {waiting && !broken && (
            <span className="absolute inset-x-0 top-1/2 z-[4] mx-auto flex w-fit -translate-y-1/2 items-center gap-2 rounded-full bg-ink/80 px-3 py-1.5 text-[12px] font-semibold text-chalk">
              <Loader2 className="size-4 animate-spin" aria-hidden /> {t.loadingClip}
            </span>
          )}
          {broken && <p className="absolute inset-0 z-[4] grid place-items-center bg-ink/90 p-6 text-center text-[13px] font-semibold text-chalk">{t.noPreview}</p>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2 px-1 text-chalk">
        <IconButton label={t.clipBefore} size="sm" className="text-chalk hover:bg-white/10 hover:text-chalk" onClick={() => goTo(front - 1)}>
          <SkipBack className="size-4" />
        </IconButton>
        <button type="button" onClick={toggle} disabled={!clips.length || broken} className="grid size-11 shrink-0 place-items-center rounded-full bg-lime text-ink disabled:opacity-50" aria-label={playing ? t.pauseVideo : t.playVideo}>
          {playing ? <Pause className="size-5 fill-ink" /> : <Play className="ml-0.5 size-5 fill-ink" />}
        </button>
        <IconButton label={t.clipAfter} size="sm" className="text-chalk hover:bg-white/10 hover:text-chalk" onClick={() => goTo(front + 1)}>
          <SkipForward className="size-4" />
        </IconButton>
        <Scrubber clock={clock} totalMs={layout.totalMs} label={t.position} />
      </div>
      <p className="mt-2 px-1 text-[11px] text-chalk/65">{t.previewNote}</p>
    </div>
  );
}

const two = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;
function Scrubber({ clock, totalMs, label }: { clock: Clock; totalMs: number; label: string }) {
  const now = Math.min(useClock(clock), totalMs);
  return (
    <>
      <input
        type="range"
        min={0}
        max={Math.max(1, totalMs)}
        step={50}
        value={now}
        onChange={(e) => clock.jump(Number(e.target.value))}
        aria-label={label}
        aria-valuetext={`${two(now)} / ${two(totalMs)}`}
        className="h-6 min-w-0 flex-1 cursor-pointer accent-lime"
      />
      <span className="tabular shrink-0 text-right text-[12px] font-semibold text-chalk/70" data-testid="mashup-time">
        {two(now)} / {two(totalMs)}
      </span>
    </>
  );
}
