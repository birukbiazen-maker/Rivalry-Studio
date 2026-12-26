'use client';

import { type AspectRatio, ASPECT_RATIOS, cameraAt, clipCues, computeTimeline, framing, type Language, markFromMs, markSvg, type MashupSourceDto, movingMs, ownLevelAt, replaySvg, sourceAtMs, speedAt, type Spot, spotUnder, type TimelineClip, TRANSITION_MS, type VideoSettings, type VoiceLineDto } from '@sceneai/shared';
import { Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { VideoCaption, VideoSubtitle } from '@/components/video-caption';
import { IconButton } from '@/components/ui/button';
import { playCues } from '@/lib/sim-sound';
import { useT } from '@/i18n/provider';
import { spokenOver, subtitles } from './speech';
import { type Clock, useClock } from './state';

const SIZE: Record<AspectRatio, CSSProperties> = {
  '9:16': { width: 'min(100%, calc(min(58vh, 560px) * 9 / 16))', aspectRatio: '9 / 16' },
  '1:1': { width: 'min(100%, 56vh, 540px)', aspectRatio: '1 / 1' },
  '16:9': { width: '100%', aspectRatio: '16 / 9' },
};
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const share = (v: number) => `${(v * 100).toFixed(3)}%`;
const sizeOf = (s: MashupSourceDto | undefined) => ({ w: s?.width ?? 16, h: s?.height ?? 9 });

/** One of the two layers that take turns: the picture the camera moves over, and what lies on top of it. */
function partsOf(frame: HTMLElement) {
  const [stage, badge] = frame.children as unknown as [HTMLElement, HTMLElement];
  const [back, video, mark] = stage.children as unknown as [HTMLElement, HTMLVideoElement, HTMLElement];
  return { stage, badge, back, video, mark };
}
/** Draws one of our own pictures (a ring, an arrow, the replay sign) into its place, once. */
function drawn(el: HTMLElement, key: string, svg: () => string) {
  if (el.dataset.drawn === key) return;
  el.dataset.drawn = key;
  el.innerHTML = key && svg();
}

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
export function MashupPlayer({ clips, sources, settings, voices, language, clock, playing, aim, onPlaying, onStale }: {
  clips: TimelineClip[];
  sources: Map<string, MashupSourceDto>;
  settings: VideoSettings;
  voices: VoiceLineDto[];
  language: Language;
  clock: Clock;
  playing: boolean;
  /** A place in this clip's picture is being picked: all of it shows, and a tap says where. */
  aim: { clip: TimelineClip; onSpot: (spot: Spot) => void; onDone: () => void } | null;
  onPlaying: (p: boolean) => void;
  onStale: () => void;
}) {
  const t = useT().mashup;
  const layout = useMemo(() => computeTimeline(clips), [clips]);
  const spoken = useMemo(() => spokenOver(clips, voices, settings.voiceEnabled), [clips, voices, settings.voiceEnabled]);
  const shape = ASPECT_RATIOS[settings.aspectRatio as AspectRatio];
  const aiming = aim?.clip.id ?? null;
  const frames = useRef<(HTMLDivElement | null)[]>([null, null]);
  const videos = useRef<(HTMLVideoElement | null)[]>([null, null]);
  // Two for the commentators as well: the next line is loaded while this one is heard.
  const speakers = useRef<(HTMLAudioElement | null)[]>([null, null]);
  const music = useRef<HTMLAudioElement | null>(null);
  const [front, setFront] = useState(0);
  /** Whose caption is on: like in the finished video, it changes halfway through a transition. */
  const [worded, setWorded] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [broken, setBroken] = useState(false);
  const latest = useRef({ clips, sources, settings, layout, spoken, shape, language, aiming, onStale });
  latest.current = { clips, sources, settings, layout, spoken, shape, language, aiming, onStale };

  /** Puts both video elements where they belong at `ms`. False while the picture isn't there yet. */
  const place = useCallback((ms: number, play: boolean): boolean => {
    const { clips, sources, layout, spoken, shape, language, aiming } = latest.current;
    const full = { w: shape.width, h: shape.height };
    const heard = spoken.filter((s) => s.voice);
    if (!clips.length) return true;
    let top = layout.entries.findIndex((e) => ms < e.endMs);
    if (top < 0) top = clips.length - 1;
    // During a transition two clips are on: the later one is coming in over the other.
    if (top + 1 < clips.length && ms >= layout.entries[top + 1]!.startMs) top++;
    setFront(top);
    const start = layout.entries[top]!;
    const crossingNow = start.overlapMs > 0 && ms < start.startMs + start.overlapMs;
    const p = crossingNow ? clamp((ms - start.startMs) / TRANSITION_MS) : 1;
    setWorded(crossingNow && p < 0.5 ? top - 1 : top);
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
        frame.style.visibility = 'hidden';
        continue;
      }
      frame.style.visibility = '';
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
      const pace = speedAt(c, into);
      if (el.playbackRate !== pace) el.playbackRate = pace;
      // Slow motion sinks like a tape, in the render as well.
      el.preservesPitch = pace === c.speed;
      const off = Math.abs(el.currentTime - want);
      // While it runs, only a real gap is worth a jump; standing still, the exact picture counts.
      if (el.readyState >= 1 && !el.seeking && off > (running ? 0.3 : 0.03) && !(el.ended && want >= el.duration - 0.1)) el.currentTime = want;
      if (running && el.paused && !el.ended) void el.play().catch(() => undefined);
      else if (!running && !el.paused) el.pause();
      const fade = role === 'front' ? p : 1 - p;
      el.volume = clamp(c.volume * fade * ownLevelAt(ms, heard));
      el.muted = c.volume === 0 || !src.hasSound;
      const { stage, badge, back, mark } = partsOf(frame);
      const picking = aiming === c.id;
      const fit = picking ? 'fit' : c.fit;
      const f = framing(sizeOf(src), full, fit, c.spot);
      Object.assign(el.style, { width: share(f.w / full.w), height: share(f.h / full.h), left: share(-f.left / full.w), top: share(-f.top / full.h) });
      const cam = cameraAt(picking ? { ...c, effect: 'none' } : c, Math.max(0, into), f.spot);
      stage.style.transform = cam.size === 1 ? '' : `scale(${1 / cam.size}) translate(${share(-cam.left)}, ${share(-cam.top)})`;
      back.style.backgroundImage = fit === 'fit' && src.thumbnail ? `url("${src.thumbnail}")` : '';
      const marked = c.mark !== 'none' && !picking && into >= markFromMs(c);
      const place = `${c.mark} ${full.w} ${full.h} ${f.spot.x} ${f.spot.y}`;
      drawn(mark, c.mark === 'none' ? '' : place, () => markSvg(c.mark as 'circle' | 'arrow', full, f.spot));
      mark.style.visibility = marked ? 'inherit' : 'hidden';
      drawn(badge, c.replay ? `${language} ${full.w} ${full.h}` : '', () => replaySvg(full, language, language === 'am' ? 'Noto Sans Ethiopic' : 'Archivo Black'));
      Object.assign(frame.style, { transform: '', opacity: '', clipPath: '' }, role === 'front' ? (p < 1 ? look.front : {}) : role === 'back' ? look.back : {});
      if (role === 'front' && (el.readyState < 2 || el.seeking)) there = false;
    }
    return there;
  }, []);

  /** Lets the commentators speak where their lines are, or stops them. */
  const speak = useCallback((ms: number, play: boolean) => {
    const { spoken, settings } = latest.current;
    const heard = spoken.filter((s) => s.voice);
    const at = heard.findIndex((s) => ms < s.toMs);
    for (const slot of [0, 1] as const) {
      const el = speakers.current[slot];
      if (!el) continue;
      // The line that is on or comes next, and the one after it.
      const k = at < 0 ? -1 : [at, at + 1].find((n) => n % 2 === slot)!;
      const line = heard[k];
      if (!line) {
        if (!el.paused) el.pause();
        continue;
      }
      const { audio } = line.voice!;
      if (el.dataset.line !== audio.id) {
        el.dataset.line = audio.id;
        el.src = audio.url;
      }
      el.volume = clamp(settings.voiceVolume);
      if (el.playbackRate !== line.place.tempo) el.playbackRate = line.place.tempo;
      if (play && ms >= line.fromMs) {
        const want = ((ms - line.fromMs) / 1000) * line.place.tempo;
        if (el.readyState >= 1 && Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
        if (el.paused && !el.ended) void el.play().catch(() => undefined);
      } else if (!el.paused) el.pause();
    }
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
    speak(clock.get(), false);
    const stop = clock.watch(settle);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [playing, clips, sources, clock, place, speak, aiming, shape, spoken]);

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
      speakers.current.forEach((a) => a?.pause());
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
      const { clips, settings: s, layout, sources, spoken } = latest.current;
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
        speak(clock.get(), true);
        if (music.current) {
          // Under the clips' own sound the music steps back, as in the render.
          const heard = layout.entries.some((e, i) => clock.get() >= e.startMs && clock.get() < e.endMs && clips[i]!.volume > 0 && sources.get(clips[i]!.sourceId)?.hasSound);
          const said = spoken.some((l) => l.voice && clock.get() >= l.fromMs && clock.get() < l.toMs);
          music.current.volume = clamp(s.musicVolume * (said ? 0.35 : heard ? 0.6 : 1));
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
  }, [playing, clock, place, speak, onPlaying]);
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
    if (!playing) {
      speak(clock.get(), false);
      for (const v of videos.current) if (v?.dataset.source && v.paused) void v.play().catch(() => undefined);
      for (const a of speakers.current) if (a?.dataset.line && a.paused) void a.play().catch(() => undefined);
    }
    onPlaying(!playing);
  };
  const goTo = (i: number) => {
    const e = layout.entries[Math.max(0, Math.min(clips.length - 1, i))];
    if (e) clock.jump(e.startMs + (e.overlapMs ? e.overlapMs : 0));
  };
  const shown = clips[Math.min(worded, clips.length - 1)];
  const cues = useMemo(() => subtitles(spoken), [spoken]);
  // A caption at the bottom makes room when something is said under it.
  const on = layout.entries[Math.min(worded, clips.length - 1)];
  const lifted = !!on && cues.some((c) => c.fromMs < on.endMs - 120 && c.toMs > on.startMs + on.overlapMs / 2);

  return (
    <div className="rounded-[28px] bg-ink p-3 sm:p-4">
      <div className="flex justify-center">
        <div data-testid="mashup-preview" data-clip={front} className="relative overflow-hidden rounded-2xl bg-black [container-type:inline-size]" style={SIZE[settings.aspectRatio as AspectRatio]}>
          {([0, 1] as const).map((slot) => (
            <div key={slot} ref={(el) => void (frames.current[slot] = el)} className="absolute inset-0 overflow-hidden bg-black">
              <div className="absolute inset-0 origin-top-left">
                <div className="absolute -inset-8 bg-cover bg-center blur-xl brightness-75" aria-hidden />
                {/* Captions are drawn over it; the words said in the clips are the creator's own footage. */}
                <video ref={(el) => void (videos.current[slot] = el)} playsInline preload="auto" tabIndex={-1} onError={(e) => failed(e.currentTarget)} onLoadedData={() => (failures.current = 0)} className="absolute max-w-none object-fill" />
                <div className="absolute inset-0 [&>svg]:size-full" data-testid="mark" aria-hidden />
              </div>
              <div className="absolute inset-0 [&>svg]:size-full" data-testid="replay-sign" aria-hidden />
            </div>
          ))}
          {([0, 1] as const).map((slot) => (
            <audio key={slot} ref={(el) => void (speakers.current[slot] = el)} preload="auto" data-testid="commentator" onError={(e) => ((e.currentTarget.dataset.line = ''), latest.current.onStale())} />
          ))}
          {!aim && (
            <div className="pointer-events-none absolute inset-0 z-[3] overflow-hidden">
              {shown && <VideoCaption text={shown.caption} s={settings} look={shown.look} lifted={lifted} />}
              <Subtitles cues={cues} clock={clock} settings={settings} />
              {settings.watermark && <span className="absolute right-[3.7%] top-[4.6cqw] text-[1.8cqw] font-black leading-none tracking-[0.28cqw] text-white/75">MADE WITH SceneAi</span>}
            </div>
          )}
          {aim && <Aim clip={aim.clip} source={sources.get(aim.clip.sourceId)} shape={shape} label={t.aimHere} onSpot={aim.onSpot} onDone={aim.onDone} />}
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
      <p className="mt-2 px-1 text-[11px] text-chalk/65">{aim ? t.aimHint : t.previewNote}</p>
    </div>
  );
}

/** What is being said, as the render writes it. Redrawn only when the words change. */
function Subtitles({ cues, clock, settings }: { cues: ReturnType<typeof subtitles>; clock: Clock; settings: VideoSettings }) {
  const at = useSyncExternalStore(
    clock.watch,
    () => cues.findIndex((c) => clock.get() >= c.fromMs && clock.get() < c.toMs),
    () => -1,
  );
  const cue = cues[at];
  return cue ? <VideoSubtitle text={cue.text} by={cue.by} s={settings} /> : null;
}

/** The whole picture to tap on: where the frame, the zooms and the mark go. By keyboard, with the arrow keys. */
function Aim({ clip, source, shape, label, onSpot, onDone }: { clip: TimelineClip; source: MashupSourceDto | undefined; shape: { width: number; height: number }; label: string; onSpot: (s: Spot) => void; onDone: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  // The button that asked for it is further down the page.
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
    button.current?.scrollIntoView({ block: 'center' });
  }, []);
  const frame = { w: shape.width, h: shape.height };
  const f = framing(sizeOf(source), frame, 'fit', clip.spot);
  const spot = clip.spot ?? { x: 0.5, y: 0.5 };
  const tap = (e: MouseEvent<HTMLButtonElement>) => {
    // Enter or the space bar: that will do.
    if (e.detail === 0) return onDone();
    const r = e.currentTarget.getBoundingClientRect();
    onSpot(spotUnder(f, frame, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }));
    onDone();
  };
  const press = (e: KeyboardEvent) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (e.key === 'Escape') return onDone();
    if (!by) return;
    e.preventDefault();
    const step = (v: number) => Math.round(clamp(v) * 1000) / 1000;
    onSpot({ x: step(spot.x + by[0] * 0.03), y: step(spot.y + by[1] * 0.03) });
  };
  return (
    <button ref={button} type="button" data-testid="aim" aria-label={label} onClick={tap} onKeyDown={press} className="absolute inset-0 z-[5] cursor-crosshair ring-inset ring-lime focus-visible:ring-4">
      <span aria-hidden className="pointer-events-none absolute size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-lime shadow-[0_0_0_2px_#14161A,inset_0_0_0_2px_#14161A]" style={{ left: share(f.spot.x), top: share(f.spot.y) }} />
      <span aria-hidden className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-ink/85 px-3 py-1.5 text-[12px] font-bold text-chalk">
        {label}
      </span>
    </button>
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
