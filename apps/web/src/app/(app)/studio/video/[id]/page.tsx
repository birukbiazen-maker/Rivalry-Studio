'use client';

import {
  ASPECT_RATIO_KEYS,
  CAPTION_FONT_KEYS,
  CELEBRATIONS,
  CAPTION_FONTS,
  CAPTION_POSITIONS,
  computeTimeline,
  containsEthiopic,
  formatDuration,
  type JobDto,
  LOOK_COLOURS,
  LOOK_WORDS,
  lookBrand,
  simFrameSvg,
  splitLine,
  stickerBox,
  stickerMotion,
  stickerTilt,
  type MediaRef,
  MOTIONS,
  MUSIC_TRACK_KEYS,
  MUSIC_TRACKS,
  PITCH_MOMENTS,
  FAN_SCENES,
  SCENE_VISUALS,
  SCREEN_TEXTS,
  aiBadgeSvg,
  clipSecondsFor,
  simPartAt,
  simPlaylist,
  simSceneOf,
  posterT,
  type AnimatedScene,
  type AnimateSceneInput,
  isFanScene,
  type PitchMoment,
  type RenderJobDto,
  type Scene,
  SIM_CAMERAS,
  simSoundCues,
  SOUND_LEVEL,
  SOUND_RATE,
  type SoundCue,
  type SoundKind,
  synthSound,
  type SimCamera,
  TRANSITIONS,
  type UpdateSceneInput,
  type VideoProjectDto,
  type VideoSettings,
  VISUAL_STYLE_KEYS,
  VIDEO_LOOKS,
  VISUAL_STYLES,
  AI_VOICE_LABEL,
  AUTO_VOICE,
  braidsFor,
  type Chant,
  chantCues,
  chantLength,
  chantPlan,
  CHANT_SCENES,
  chantTrack,
  type ChantTrack,
  isChantScene,
  isTalkScene,
  MY_VOICE,
  rivalVoice,
  TALK_SCENES,
  talkTrack,
  type TalkTrack,
  VOICE_IDS,
  VOICES,
} from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Clapperboard,
  Copy,
  Film,
  Flag,
  ImageUp,
  Mic,
  UserRoundPen,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SkipBack,
  SkipForward,
  Trash2,
  Wand2,
  AudioLines,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScriptRating } from '@/components/script-rating';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Field, Input, Select, Slider, Switch, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Badge, Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { withNext } from '@/lib/next-path';
import { FriendSettings } from '@/components/friend-fan';
import { clubColour, FanCard, FanPortrait, fillBox } from '@/components/my-fan';
import { useMyVoice } from '@/components/my-voice';
import { useGuest } from '@/components/guest';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError, newKey, upload } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';
import { useJob } from '@/lib/use-job';
import { useFormat, useT } from '@/i18n/provider';
import { serverText } from '@/i18n/data';
import { savedChant } from './chant-editor';
import { SaidEditor, savedLines } from './conversation-editor';
import { VoiceRecorder } from './voice-recorder';

type SceneView = VideoProjectDto['scenes'][number];

/* -------------------------------------------------------------- animatic */

function Caption({ text, s, small, matchday }: { text: string; s: VideoSettings; small?: boolean; matchday?: boolean }) {
  if (!s.captionsEnabled || !text.trim()) return null;
  const am = containsEthiopic(text);
  const words = (am || s.captionFont !== 'anton' ? text : text.toUpperCase()).trim().split(/\s+/);
  const last = words.pop();
  return (
    <div className={cn('pointer-events-none absolute inset-x-[6%] text-center', s.captionPosition === 'top' ? 'top-[10%]' : s.captionPosition === 'middle' ? 'top-1/2 -translate-y-1/2' : matchday ? 'bottom-[17%]' : 'bottom-[14%]')}>
      <span
        className={cn('leading-[1.05]', am && 'am')}
        style={{
          fontFamily: am ? "'Noto Sans Ethiopic'" : `'${CAPTION_FONTS[s.captionFont as keyof typeof CAPTION_FONTS].family}'`,
          fontWeight: am ? 700 : 400,
          fontSize: `${(s.captionSize / 1080) * (matchday ? 120 : 100)}cqw`,
          color: s.captionColor,
          WebkitTextStroke: `${Math.max(1, s.captionSize / 30)}px #14161A`,
          paintOrder: 'stroke fill',
        }}
      >
        {words.join(' ')} <span style={{ color: s.captionHighlight }}>{last}</span>
      </span>
    </div>
  );
}

/** Virtual frame size for an aspect ratio, so the preview can use the renderer's own geometry. */
const FRAME_PX = { '9:16': [1080, 1920], '1:1': [1080, 1080], '16:9': [1920, 1080] } as const;

/**
 * The matchday look in the preview: the clubs' split along the slash, the scene as a
 * tilted sticker, the live-banter label and the ticker, using the renderer's rules.
 */
function MatchdayStage({ project, scene, motion, picture }: { project: VideoProjectDto; scene: SceneView | undefined; motion: ReturnType<typeof stickerMotion>; picture: React.ReactNode }) {
  const s = project.settings;
  const lang = project.language === 'am' ? 'am' : 'en';
  const brand = lookBrand(project.club, project.rivalClub, lang);
  const words = LOOK_WORDS[lang];
  const [W, H] = FRAME_PX[s.aspectRatio as keyof typeof FRAME_PX] ?? FRAME_PX['9:16'];
  const box = stickerBox(W, H);
  const [top, bottom] = splitLine(W, H);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const { ink, lime } = LOOK_COLOURS;
  const slash = Math.min(W, H) * 0.043;
  const clubs = [brand.homeLabel, brand.awayLabel].filter(Boolean).join(' / ');
  // The sticker's float, in container units (1cqw = 1% of the frame's width), as the renderer moves it.
  const toCqw = (f: number) => ((f * Math.min(W, H)) / W) * 100;
  // An animated scene or an AI clip fills the frame (as in the render); a picture is a sticker on the club split.
  const full = !!scene?.simulation || !!scene?.clip;
  return (
    <div className="absolute inset-0" aria-hidden={false}>
      {full ? (
        <div className="absolute inset-0">{picture}</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
          <rect width={W} height={H} fill={brand.home} />
          <polygon points={`${top},0 ${W},0 ${W},${H} ${bottom},${H}`} fill={brand.away} />
          <polygon points={`${top - slash / 2},-10 ${top + slash / 2},-10 ${bottom + slash / 2},${H + 10} ${bottom - slash / 2},${H + 10}`} fill={lime} stroke={ink} strokeWidth={Math.min(W, H) * 0.008} />
        </svg>
      )}
      {scene && !full && (
        <div
          className="absolute overflow-hidden rounded-[2.6cqw] border-[0.8cqw] border-[#14161A] bg-white p-[1.9cqw] shadow-[1.2cqw_1.6cqw_0_rgba(20,22,26,0.38)]"
          style={{ left: pct(box.x, W), top: pct(box.y, H), width: pct(box.w, W), height: pct(box.h, H), transform: `translate(${toCqw(motion.dx)}cqw, ${toCqw(motion.dy)}cqw) rotate(${motion.tilt}deg) scale(${motion.scale})` }}
        >
          <div className="relative size-full overflow-hidden rounded-[1.6cqw]">{picture}</div>
        </div>
      )}
      {s.screenText !== 'clean' && (
      <div className="absolute left-[4.4%] top-[3.2%] flex flex-col items-start gap-[0.8cqw] text-[2.6cqw] font-black tracking-wide">
        <div className="flex gap-[1.2cqw]">
          <span className="bg-lime px-[1cqw] py-[0.4cqw] text-ink">SceneAi</span>
          <span className={cn('flex items-center gap-[0.6cqw] bg-ink px-[1cqw] py-[0.4cqw] text-white', lang === 'am' && 'am')}>
            <span className="inline-block size-[1.4cqw] rounded-full" style={{ background: LOOK_COLOURS.varOrange }} />
            {words.live}
          </span>
        </div>
        {clubs && <span className="bg-ink px-[1cqw] py-[0.4cqw] text-white">{clubs}</span>}
      </div>
      )}
      {s.screenText !== 'clean' && (
      <div data-testid="ticker" className={cn('absolute inset-x-0 bottom-0 flex h-[5.9cqw] items-center gap-[1.6cqw] overflow-hidden whitespace-nowrap bg-ink px-[3cqw] text-[2.6cqw] font-black text-white', lang === 'am' && 'am')}>
        {[0, 1, 2].map((k) => (
          <span key={k} className="flex gap-[1.6cqw]">
            <span>{words.tag}</span>
            <span className="text-lime">/</span>
            <span>{brand.homeLabel && brand.awayLabel ? `${brand.homeLabel} ${words.vs} ${brand.awayLabel}` : words.brand}</span>
            <span className="text-lime">/</span>
          </span>
        ))}
      </div>
      )}
    </div>
  );
}

/** The two talking in a scene, on the preview's clock (its voice-over plays from the start, at its own speed); null when nobody is seen talking. */
function talkOf(project: VideoProjectDto, scene: SceneView): TalkTrack | null {
  if (!scene.lines?.length || !scene.simulation || !isTalkScene(scene.simulation.moment)) return null;
  const s = project.settings;
  return talkTrack({ lines: scene.lines, durationMs: scene.durationMs, voiceMs: s.voiceEnabled ? (scene.voice?.durationMs ?? null) : null, speech: scene.speech, bubbles: s.speechBubbles, braids: braidsFor(s, project.language) });
}

/**
 * A scene's chant on the preview's clock (null: none). As in the render, one longer than its
 * scene is sped up a little to fit; its voice-over plays at the track's speed.
 */
function chantTrackOf(project: VideoProjectDto, scene: SceneView): ChantTrack | null {
  if (!scene.chant) return null;
  const s = project.settings;
  const recorded = s.voiceEnabled && scene.ownVoice ? (scene.voice?.durationMs ?? null) : null;
  const length = recorded ?? chantLength(chantPlan(scene.chant)) * 1000;
  const speed = Math.min(1.5, Math.max(1, length / Math.max(800, scene.durationMs - 200)));
  return chantTrack({ chant: scene.chant, speed, words: s.speechBubbles, recording: recorded ? { durationMs: recorded, speech: scene.speech } : null });
}

/** The fan's banner as the engine takes it. */
const bannerOf = ({ banner }: VideoProjectDto) => (banner ? { href: banner.url, aspect: banner.width && banner.height ? banner.width / banner.height : null } : null);

/**
 * An animated scene (a pitch moment or a fan scene), drawn live by the same engine,
 * colours and cast as the renderer, so what plays here is what the video shows.
 */
function SimPlayer({ project, scene, talk, chant, t, W, H, badgeBottom = 0 }: { project: VideoProjectDto; scene: SceneView; talk: TalkTrack | null; chant: ChantTrack | null; t: number; W: number; H: number; badgeBottom?: number }) {
  const sim = scene.simulation!;
  const brand = useMemo(() => lookBrand(project.club, project.rivalClub, project.language === 'am' ? 'am' : 'en'), [project.club, project.rivalClub, project.language]);
  // The beat, then the moment's next beats to the scene's last second (as the render plays them).
  const next = project.scenes[project.scenes.findIndex((s) => s.id === scene.id) + 1]?.simulation ?? null;
  const parts = useMemo(() => simPlaylist(sim, scene.durationMs, next, talk, chant), [sim, scene.durationMs, next, talk, chant]);
  const svg = useMemo(
    () =>
      fillBox(simFrameSvg(simPartAt(parts, t).scene, simPartAt(parts, t).t, W, H, brand, project.id, { heroNumber: project.settings.heroNumber, celebration: project.settings.celebration, fan: project.fan, friend: project.friend?.fan, camera: sim.camera, badgeBottom, banner: bannerOf(project) })),
    [parts, sim.camera, t, W, H, badgeBottom, brand, project.id, project.settings.heroNumber, project.settings.celebration, project.fan, project.friend?.fan, project.banner?.url],
  );
  return <div role="img" aria-label={scene.visualPrompt} className="size-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/**
 * A scene's AI video clip in the preview, following the editor's clock: it plays while the
 * preview plays and shows the frame at `t` while paused. Muted (the video's sound is its
 * voice-over, music and effects, as in the render), badged AI VIDEO as in the render.
 */
function ClipPlayer({ scene, t, playing, W, H, badgeBottom, language }: { scene: SceneView; t: number; playing: boolean; W: number; H: number; badgeBottom: number; language: 'en' | 'am' }) {
  const ref = useRef<HTMLVideoElement>(null);
  const tNow = useRef(t);
  tNow.current = t;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = tNow.current;
    if (playing) void v.play().catch(() => undefined);
    else v.pause();
  }, [playing]);
  useEffect(() => {
    if (!playing && ref.current) ref.current.currentTime = t;
  }, [t, playing]);
  const badge = useMemo(() => aiBadgeSvg(W, H, language, badgeBottom).replace(/^<svg ([^>]*?)width="[\d.]+" height="[\d.]+"/, '<svg $1width="100%" height="100%" preserveAspectRatio="none"'), [W, H, language, badgeBottom]);
  return (
    <div className="relative size-full">
      <video ref={ref} data-testid="clip-player" src={scene.clip!.url} poster={scene.image?.url} muted playsInline preload="auto" aria-label={scene.visualPrompt} className="size-full object-cover" />
      <div className="pointer-events-none absolute inset-0" aria-hidden="true" dangerouslySetInnerHTML={{ __html: badge }} />
    </div>
  );
}

/* -------------------------------------------------------------- sound */

let audio: AudioContext | null = null;
const soundCache = new Map<string, AudioBuffer>();
/** One synthesised sound as an audio buffer (the murmur for a given length). */
function soundBuffer(ctx: AudioContext, kind: SoundKind, dur = 3) {
  const key = kind === 'murmur' ? `murmur:${dur.toFixed(1)}` : kind;
  let buf = soundCache.get(key);
  if (!buf) {
    const samples = synthSound(kind, SOUND_RATE, dur);
    buf = ctx.createBuffer(1, samples.length, SOUND_RATE);
    buf.getChannelData(0).set(samples);
    soundCache.set(key, buf);
  }
  return buf;
}

/**
 * Plays a scene's sound effects from `from` seconds into it, exactly as the render
 * places them. Returns a function that stops them (pause, next scene).
 */
function playSceneSound({ scene, talk, chant, next, matchday, volume, from }: { scene: SceneView; talk: TalkTrack | null; chant: ChantTrack | null; next: SceneView['simulation'] | null; matchday: boolean; volume: number; from: number }) {
  const cues: SoundCue[] = scene.simulation
    ? simPlaylist(scene.simulation, scene.durationMs, next, talk, chant).flatMap((p) => simSoundCues(p.scene, p.end - p.start).map((c) => ({ ...c, t: c.t + p.start })))
    : [];
  // A chant over a picture or on the pitch is heard, not seen.
  if (chant && !(scene.simulation && isChantScene(scene.simulation.moment))) cues.push(...chantCues(chant, scene.durationMs / 1000));
  if (matchday && !scene.simulation && !scene.clip) cues.push({ t: 0.03, kind: 'pop', gain: 1 }); // a picture's sticker pops in
  if (!cues.length || typeof window === 'undefined' || !('AudioContext' in window)) return () => undefined;
  audio ??= new AudioContext();
  const ctx = audio;
  void ctx.resume().catch(() => undefined);
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  const now = ctx.currentTime + 0.02;
  const sources: AudioBufferSourceNode[] = [];
  for (const c of cues) {
    const remaining = c.kind === 'murmur' ? (c.dur ?? 0) - from : 1;
    if ((c.kind !== 'murmur' && c.t < from - 0.05) || remaining <= 0) continue;
    const src = ctx.createBufferSource();
    src.buffer = c.kind === 'murmur' ? soundBuffer(ctx, 'murmur', c.dur) : soundBuffer(ctx, c.kind);
    const g = ctx.createGain();
    g.gain.value = c.gain * SOUND_LEVEL[c.kind];
    src.connect(g).connect(out);
    // A murmur already under way starts part-way through; everything else at its moment.
    if (c.kind === 'murmur') src.start(now, Math.max(0, from - c.t));
    else src.start(now + Math.max(0, c.t - from));
    sources.push(src);
  }
  return () => {
    for (const src of sources) {
      try {
        src.stop();
      } catch {
        // already finished
      }
    }
    out.disconnect();
  };
}

function Animatic({ project, selected, onSelect }: { project: VideoProjectDto; selected: number; onSelect: (i: number) => void }) {
  const t = useT();
  const s = project.settings;
  const matchday = s.look !== 'classic';
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const voice = useRef<HTMLAudioElement | null>(null);
  const music = useRef<HTMLAudioElement | null>(null);
  const scene = project.scenes[selected];
  const talk = useMemo(() => (scene ? talkOf(project, scene) : null), [project, scene]);
  const chant = useMemo(() => (scene ? chantTrackOf(project, scene) : null), [project, scene]);
  // The words light up on the screen in place of the caption (as in the render).
  const lit = !!chant?.words && !!scene?.simulation && isChantScene(scene.simulation.moment);
  const timeline = useMemo(() => computeTimeline(project.scenes), [project.scenes]);
  const [W, H] = FRAME_PX[s.aspectRatio as keyof typeof FRAME_PX] ?? FRAME_PX['9:16'];
  // Paused at a scene's start, the sticker rests; once playing it pops in and floats.
  const moving = playing || elapsed > 0;
  const motion = moving ? stickerMotion(elapsed / 1000, selected) : { scale: 1, tilt: stickerTilt(selected), dx: 0, dy: 0 };

  // Picking another scene while paused starts it from the beginning.
  useEffect(() => {
    if (!playing) setElapsed(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  useEffect(() => {
    if (!playing || !scene) return;
    const started = performance.now() - elapsed;
    let raf = 0;
    const tick = () => {
      const t = performance.now() - started;
      if (t >= scene.durationMs) {
        setElapsed(0);
        if (selected < project.scenes.length - 1) onSelect(selected + 1);
        else setPlaying(false);
        return;
      }
      setElapsed(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, selected, scene?.durationMs]);

  // Where the preview is in the scene, for sounds that start now.
  const elapsedNow = useRef(0);
  elapsedNow.current = elapsed;
  useEffect(() => {
    voice.current?.pause();
    // From where the picture is, so lips and voice stay together after a pause. (An ended voice would start over.)
    const speed = chant?.speed ?? 1;
    if (playing && s.voiceEnabled && scene?.voice && elapsedNow.current * speed < (scene.voice.durationMs ?? Infinity) - 50) {
      const a = new Audio(scene.voice.url);
      a.volume = Math.min(1, s.voiceVolume);
      a.playbackRate = speed;
      a.currentTime = (elapsedNow.current * speed) / 1000;
      // It took a moment to load: catch up with the picture.
      a.addEventListener('playing', () => { if ((elapsedNow.current * speed) / 1000 - a.currentTime > (chant ? 0.05 : 0.12)) a.currentTime = (elapsedNow.current * speed) / 1000; }, { once: true });
      voice.current = a;
      void a.play().catch(() => undefined);
    }
    return () => voice.current?.pause();
  }, [playing, selected, scene?.voice, chant?.speed, s.voiceEnabled, s.voiceVolume]);

  useEffect(() => {
    // A chant has its own beat: the music stops for it.
    if (playing && s.musicTrack !== 'none' && !chant) {
      if (!music.current || !music.current.src.endsWith(`/${s.musicTrack}`)) {
        music.current?.pause();
        music.current = new Audio(`/api/video/music/${s.musicTrack}`);
        music.current.loop = true;
      }
      music.current.volume = s.musicVolume;
      void music.current.play().catch(() => undefined);
    } else music.current?.pause();
  }, [playing, s.musicTrack, s.musicVolume, !chant]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => music.current?.pause(), []);

  // Sound effects for this scene (kicks, the net, the whistle, the crowd), as the render mixes them.
  useEffect(() => {
    if (!playing || !scene || !s.soundEffects) return;
    return playSceneSound({ scene, talk, chant, next: project.scenes[selected + 1]?.simulation ?? null, matchday, volume: s.soundVolume, from: elapsedNow.current / 1000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, selected, scene?.id, scene?.simulation?.moment, scene?.simulation?.beat, scene?.durationMs, talk, chant, s.soundEffects, s.soundVolume, matchday]);

  // Size from height for portrait/square (fits the screen), from width for landscape.
  const frame =
    s.aspectRatio === '16:9'
      ? { width: '100%', aspectRatio: '16 / 9' }
      : // By width, so a narrow phone makes it smaller instead of cutting off its sides.
        s.aspectRatio === '9:16'
        ? { width: 'min(100%, calc(min(62vh, 600px) * 9 / 16))', aspectRatio: '9 / 16' }
        : { width: 'min(100%, 62vh, 600px)', aspectRatio: '1 / 1' };
  const progress = scene ? (timeline.entries[selected]!.startMs + elapsed) / Math.max(1, timeline.totalMs) : 0;
  const kb = scene?.motion === 'zoom_out' ? 'scale(1.18)' : scene?.motion === 'pan_left' ? 'scale(1.18) translateX(6%)' : scene?.motion === 'pan_right' ? 'scale(1.18) translateX(-6%)' : 'scale(1)';
  const kbTo = scene?.motion === 'zoom_in' ? 'scale(1.18)' : scene?.motion === 'zoom_out' ? 'scale(1)' : scene?.motion === 'pan_left' ? 'scale(1.18) translateX(-6%)' : scene?.motion === 'pan_right' ? 'scale(1.18) translateX(6%)' : 'scale(1)';

  return (
    <div className="rounded-[28px] bg-ink p-3 sm:p-4">
      <div className="flex justify-center">
        <div data-testid="preview-frame" className="relative overflow-hidden rounded-2xl bg-pitch-800 [container-type:inline-size]" style={frame}>
          {(() => {
            const badgeBottom = matchday && s.screenText !== 'clean' ? Math.round(80 * (Math.min(W, H) / 1080)) : 0;
            const picture = scene?.simulation ? (
              <SimPlayer project={project} scene={scene} talk={talk} chant={chant} t={elapsed / 1000} W={W} H={H} badgeBottom={badgeBottom} />
            ) : scene?.clip ? (
              <ClipPlayer key={scene.id} scene={scene} t={elapsed / 1000} playing={playing} W={W} H={H} badgeBottom={badgeBottom} language={project.language === 'am' ? 'am' : 'en'} />
            ) : scene?.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${scene.id}-${playing}`}
                src={scene.image.url}
                alt={scene.visualPrompt}
                className="size-full object-cover"
                // Classic: the camera moves over the picture. Matchday: the sticker itself moves.
                style={matchday ? undefined : { transform: playing ? kbTo : kb, transition: playing ? `transform ${scene.durationMs}ms linear` : 'none' }}
              />
            ) : (
              <div className="pitch-lines grid size-full place-items-center bg-pitch p-6 text-center">
                <div>
                  <Clapperboard className="mx-auto size-8 text-lime" />
                  <p className="mt-3 text-[13px] font-semibold text-chalk/80">{scene?.visualPrompt ?? t.videoEditor.noScenes}</p>
                  <p className="mt-1 text-[11px] text-chalk/50">{t.videoEditor.visualPending}</p>
                </div>
              </div>
            );
            return matchday ? <MatchdayStage project={project} scene={scene} motion={motion} picture={picture} /> : picture;
          })()}
          {/* A conversation shows its words in speech bubbles instead, a chant lights them up (as in the render). */}
          {scene && !talk?.bubbles && !lit && <Caption text={scene.caption} s={s} matchday={matchday} />}
          {s.watermark && (
            <span className={cn('absolute right-[3%] text-[2.4cqw] font-black tracking-widest', matchday ? 'top-[3.4%] bg-ink px-[1cqw] py-[0.4cqw] text-white' : 'top-[3%] text-white/70')}>MADE WITH SceneAi</span>
          )}
          {s.voiceEnabled && s.voiceId === MY_VOICE && (
            // As in the render: a copied voice always says so, on every plan.
            <span className={cn('absolute right-[3%] text-[2.4cqw] font-black tracking-widest', project.language === 'am' && 'am', s.watermark ? 'top-[7.2cqw]' : 'top-[3%]', 'mt-[4cqw] bg-ink px-[1cqw] py-[0.4cqw] text-white')}>{AI_VOICE_LABEL[project.language === 'am' ? 'am' : 'en']}</span>
          )}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 px-1 text-chalk">
        <IconButton label={t.videoEditor.previousScene} size="sm" className="text-chalk hover:bg-white/10" onClick={() => { setElapsed(0); onSelect(Math.max(0, selected - 1)); }}>
          <SkipBack className="size-4" />
        </IconButton>
        <button type="button" onClick={() => setPlaying((p) => !p)} className="grid size-11 place-items-center rounded-full bg-lime text-ink" aria-label={playing ? t.videoEditor.pausePreview : t.videoEditor.playPreview}>
          {playing ? <Pause className="size-5 fill-ink" /> : <Play className="ml-0.5 size-5 fill-ink" />}
        </button>
        <IconButton label={t.videoEditor.nextScene} size="sm" className="text-chalk hover:bg-white/10" onClick={() => { setElapsed(0); onSelect(Math.min(project.scenes.length - 1, selected + 1)); }}>
          <SkipForward className="size-4" />
        </IconButton>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
          <div className="h-full bg-lime" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="tabular text-[12px] font-semibold text-chalk/70">{formatDuration(timeline.totalMs)}</span>
      </div>
      <p className="mt-2 px-1 text-[11px] text-chalk/65">{t.videoEditor.animaticNote}</p>
    </div>
  );
}

/* -------------------------------------------------------------- timeline */

/** An animated scene's still in the timeline, drawn live too: it follows the fan, the number and the celebration at once. */
function SimThumb({ project, scene }: { project: VideoProjectDto; scene: SceneView }) {
  const { club, rivalClub, language, settings, fan } = project;
  const friend = project.friend?.fan;
  const { moment, beat, camera } = scene.simulation!;
  const svg = useMemo(() => {
    const [W, H] = FRAME_PX[settings.aspectRatio as keyof typeof FRAME_PX] ?? FRAME_PX['9:16'];
    return fillBox(simFrameSvg(simSceneOf({ moment, beat }), posterT({ moment, beat }), W, H, lookBrand(club, rivalClub, language === 'am' ? 'am' : 'en'), project.id, { badge: false, heroNumber: settings.heroNumber, celebration: settings.celebration, camera, fan, friend, banner: bannerOf(project) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [club, rivalClub, language, project.id, settings.aspectRatio, settings.heroNumber, settings.celebration, fan, friend, project.banner?.url, moment, beat, camera]);
  return <div aria-hidden="true" data-testid="scene-thumb" className="size-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Timeline({ project, selected, onSelect, onReorder, onAdd, onMoment, busy }: { project: VideoProjectDto; selected: number; onSelect: (i: number) => void; onReorder: (ids: string[]) => void; onAdd: () => void; onMoment: () => void; busy: boolean }) {
  const t = useT();
  const [dragId, setDragId] = useState<string | null>(null);
  const total = Math.max(1, project.scenes.reduce((a, s) => a + s.durationMs, 0));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[14px] font-bold text-ink">{t.videoEditor.timeline(project.scenes.length)}</h2>
        <div className="flex items-center gap-3">
          <span className="hidden text-[12px] text-ink-3 sm:inline">{t.videoEditor.dragToReorder}</span>
          <Button size="sm" variant="secondary" onClick={onMoment} disabled={busy}>
            {t.videoEditor.addMoment}
          </Button>
        </div>
      </div>
      <ol className="no-scrollbar flex gap-2 overflow-x-auto pb-2" aria-label={t.videoEditor.scenes}>
        {project.scenes.map((s, i) => (
          <li
            key={s.id}
            draggable={!busy}
            onDragStart={() => setDragId(s.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (!dragId || dragId === s.id) return;
              const ids = project.scenes.map((x) => x.id).filter((x) => x !== dragId);
              ids.splice(i, 0, dragId);
              onReorder(ids);
              setDragId(null);
            }}
            style={{ flexGrow: s.durationMs / total, minWidth: 96 }}
            className={cn('relative shrink-0 basis-0', dragId === s.id && 'opacity-40')}
          >
            <button type="button" onClick={() => onSelect(i)} aria-current={selected === i ? 'step' : undefined} className={cn('block w-full overflow-hidden rounded-xl text-left ring-2 transition', selected === i ? 'ring-ink' : 'ring-transparent hover:ring-line-2')}>
              <div className="relative h-20 bg-pitch">
                {s.simulation && !s.clip ? (
                  <SimThumb project={project} scene={s} />
                ) : s.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.image.url} alt="" className="size-full object-cover" />
                ) : (
                  <div className="pitch-lines size-full" />
                )}
                <span className="absolute left-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-ink text-[10px] font-bold text-chalk">{i + 1}</span>
                <span className="absolute bottom-1.5 right-1.5 rounded bg-ink/80 px-1 text-[10px] font-bold text-chalk tabular">{formatDuration(s.durationMs)}</span>
                {!s.voice && s.narration.trim() && project.settings.voiceEnabled && <Mic className="absolute right-1.5 top-1.5 size-3.5 text-flare" aria-label={t.videoEditor.noVoiceYet} />}
                {s.simulation && (
                  <span className="absolute bottom-1.5 left-1.5 flex items-center gap-0.5 rounded bg-lime px-1 text-[10px] font-bold text-ink">
                    <Film className="size-3" aria-hidden="true" />
                    <span className="max-sm:sr-only">{t.videoEditor.animated}</span>
                  </span>
                )}
                {s.clip && (
                  <span className="absolute bottom-1.5 left-1.5 flex items-center gap-0.5 rounded bg-sky-50 px-1 text-[10px] font-bold text-sky-700">
                    <Clapperboard className="size-3" aria-hidden="true" />
                    <span className="max-sm:sr-only">{t.videoEditor.aiClip}</span>
                  </span>
                )}
              </div>
              <div className="truncate bg-paper px-2 py-1 text-[11px] font-semibold text-ink-2">{s.caption || t.videoEditor.noCaption}</div>
            </button>
          </li>
        ))}
        <li className="shrink-0">
          <button type="button" onClick={onAdd} disabled={busy || project.scenes.length >= 12} className="grid h-[104px] w-20 place-items-center rounded-xl border-2 border-dashed border-line-2 text-ink-3 transition hover:border-ink hover:text-ink disabled:opacity-40" aria-label={t.videoEditor.addScene}>
            <Plus className="size-5" />
          </button>
        </li>
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------- inspectors */

function SceneInspector({ project, scene, index, onPatch, onMove, onDuplicate, onDelete, onRegenerate, onAnimate, onReplace, onOwnVoice, onRemoveVoice, voiceSending, busy }: {
  project: VideoProjectDto;
  scene: SceneView;
  index: number;
  onPatch: (patch: UpdateSceneInput) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRegenerate: (what: 'image' | 'voice' | 'clip') => void;
  /** Animates the scene: as `choice`, or from its words (`unsaved`: words typed but not yet saved). */
  onAnimate: (choice: AnimateSceneInput, unsaved: Pick<UpdateSceneInput, 'visualPrompt' | 'caption' | 'narration' | 'lines' | 'chant'>) => void;
  onReplace: (file: File) => void;
  /** The fan's own voice-over (a take or a file), confirmed as their own voice. */
  onOwnVoice: (audio: Blob, name: string, done: () => void) => void;
  onRemoveVoice: () => void;
  voiceSending: boolean;
  busy: boolean;
}) {
  const t = useT();
  const [narration, setNarration] = useState(scene.narration);
  /** The conversation as typed (null: one narrator), before it is saved. */
  const [lines, setLines] = useState(scene.lines);
  /** The chant as typed (null: none), before it is saved. */
  const [chant, setChant] = useState<Chant | null>(scene.chant);
  const [caption, setCaption] = useState(scene.caption);
  const [prompt, setPrompt] = useState(scene.visualPrompt);
  const [duration, setDuration] = useState(scene.durationMs);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [clipOpen, setClipOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const clipSeconds = clipSecondsFor(scene.durationMs);
  const clipCredits = clipSeconds * project.aiClips.creditsPerSecond;
  useEffect(() => {
    setNarration(scene.narration);
    setCaption(scene.caption);
    setPrompt(scene.visualPrompt);
    setDuration(scene.durationMs);
  }, [scene.id, scene.narration, scene.caption, scene.visualPrompt, scene.durationMs]);
  useEffect(() => {
    if (duration === scene.durationMs) return;
    const timer = setTimeout(() => onPatch({ durationMs: duration }), 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration]);
  const am = project.language === 'am';
  const bubbles = project.settings.speechBubbles && !!scene.lines && !!scene.simulation && isTalkScene(scene.simulation.moment);
  const lit = project.settings.speechBubbles && !!scene.chant && !!scene.simulation && isChantScene(scene.simulation.moment);
  const speakerName = (who: 'hero' | 'villain') => t.videoEditor.speakers[who];
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-bold text-ink">{t.videoEditor.scene(index + 1)}</h3>
        <div className="flex gap-1">
          <IconButton label={t.videoEditor.moveEarlier} size="sm" variant="secondary" disabled={index === 0 || busy} onClick={() => onMove(-1)}>
            <ArrowLeft className="size-4" />
          </IconButton>
          <IconButton label={t.videoEditor.moveLater} size="sm" variant="secondary" disabled={index === project.scenes.length - 1 || busy} onClick={() => onMove(1)}>
            <ArrowRight className="size-4" />
          </IconButton>
          <IconButton label={t.videoEditor.duplicate} size="sm" variant="secondary" disabled={busy || project.scenes.length >= 12} onClick={onDuplicate}>
            <Copy className="size-4" />
          </IconButton>
          <IconButton label={t.videoEditor.deleteScene} size="sm" variant="secondary" disabled={busy || project.scenes.length <= 2} onClick={onDelete}>
            <Trash2 className="size-4 text-danger" />
          </IconButton>
        </div>
      </div>
      <SaidEditor key={scene.id} project={project} scene={scene} narration={narration} lines={lines} setLines={setLines} chant={chant} setChant={setChant} onPatch={onPatch} onPlace={(moment) => onAnimate({ moment, beat: 0 }, {})} busy={busy}>
        <Field label={t.videoEditor.narration} htmlFor="narration" hint={t.videoEditor.narrationHint}>
          <Textarea id="narration" lang={project.language} className={cn('min-h-20', am && 'am')} value={narration} maxLength={400} onChange={(e) => setNarration(e.target.value)} onBlur={() => narration !== scene.narration && onPatch({ narration })} />
        </Field>
      </SaidEditor>
      <Field label={t.videoEditor.caption} htmlFor="caption" hint={bubbles ? t.videoEditor.captionInBubbles : lit ? t.videoEditor.captionLitUp : undefined}>
        <Textarea id="caption" lang={project.language} rows={2} className={cn('min-h-0', am && 'am')} value={caption} maxLength={160} onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== scene.caption && onPatch({ caption })} />
      </Field>
      <Slider label={t.videoEditor.duration} value={duration} min={1500} max={20000} step={100} onChange={setDuration} format={(v) => formatDuration(v)} />
      <div className="grid grid-cols-2 gap-3">
        {scene.simulation ? (
          // An animated scene: how it is framed (a picture's camera move doesn't apply).
          <Field label={t.videoEditor.camera} htmlFor="simcamera">
            <Select id="simcamera" value={scene.simulation.camera} onChange={(e) => onPatch({ camera: e.target.value as SimCamera })}>
              {SIM_CAMERAS.map((c) => (
                <option key={c} value={c}>
                  {t.videoEditor.cameras[c]}
                </option>
              ))}
            </Select>
          </Field>
        ) : scene.clip ? (
          // An AI clip plays as it was filmed: a picture's camera move doesn't apply.
          <div />
        ) : (
          <Field label={t.videoEditor.camera} htmlFor="motion">
            <Select id="motion" value={scene.motion} onChange={(e) => onPatch({ motion: e.target.value as Scene['motion'] })}>
              {MOTIONS.map((m) => (
                <option key={m} value={m}>
                  {t.videoEditor.motion[m]}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t.videoEditor.transitionIn} htmlFor="transition">
          <Select id="transition" value={scene.transition} disabled={index === 0} onChange={(e) => onPatch({ transition: e.target.value as Scene['transition'] })}>
            {TRANSITIONS.map((tr) => (
              <option key={tr} value={tr}>
                {t.videoEditor.transition[tr]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="space-y-3 rounded-2xl bg-chalk p-3.5">
        {scene.clip && (
          <p className="flex gap-2 rounded-xl bg-sky-50 p-2.5 text-[12px] font-semibold text-ink-2">
            <Clapperboard className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden="true" />
            {t.videoEditor.clipNote(formatDuration(scene.clip.durationMs ?? 0))}
          </p>
        )}
        {scene.simulation && (
          <>
            <p className="flex gap-2 rounded-xl bg-lime/40 p-2.5 text-[12px] font-semibold text-ink-2">
              <Film className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden="true" />
              {t.videoEditor.simulationNote}
            </p>
            {/* Which animation plays: Redraw picks one from the words; the fan can pick another. */}
            <Field label={t.videoEditor.animation} htmlFor="simanimation">
              <Select
                id="simanimation"
                value={`${scene.simulation.moment}:${scene.simulation.beat}`}
                disabled={busy}
                onChange={(e) => {
                  const [moment, beat] = e.target.value.split(':');
                  onAnimate({ moment: moment as AnimatedScene, beat: Number(beat) as 0 | 1 | 2 }, {});
                }}
              >
                <optgroup label={t.videoEditor.onPitch}>
                  {PITCH_MOMENTS.flatMap((m) =>
                    ([0, 1, 2] as const).map((b) => (
                      <option key={`${m}:${b}`} value={`${m}:${b}`}>
                        {`${t.videoEditor.moments[m]} · ${t.videoEditor.beats[b]}`}
                      </option>
                    )),
                  )}
                </optgroup>
                <optgroup label={t.videoEditor.offPitch}>
                  {FAN_SCENES.map((m) => (
                    <option key={m} value={`${m}:0`}>
                      {t.videoEditor.fanScenes[m]}
                    </option>
                  ))}
                </optgroup>
              </Select>
            </Field>
          </>
        )}
        <Field label={t.videoEditor.visualDescription} htmlFor="vprompt" hint={t.videoEditor.visualHint}>
          <Textarea id="vprompt" rows={3} className="min-h-0" value={prompt} maxLength={600} onChange={(e) => setPrompt(e.target.value)} onBlur={() => prompt !== scene.visualPrompt && onPatch({ visualPrompt: prompt })} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="primary"
            icon={<Wand2 className="size-4" />}
            disabled={busy}
            onClick={() =>
              onAnimate(
                {},
                {
                  ...(prompt !== scene.visualPrompt ? { visualPrompt: prompt } : {}),
                  ...(caption !== scene.caption ? { caption } : {}),
                  // A conversation or a chant is saved as its lines; a narrator's words as they are.
                  ...(chant ? (savedChant(chant, scene.chant) ?? {}) : lines ? (savedLines(lines, scene.lines) ?? {}) : narration !== scene.narration ? { narration } : {}),
                },
              )
            }
          >
            {scene.image ? t.videoEditor.redraw : t.videoEditor.draw}
          </Button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && onReplace(e.target.files[0])} />
          <Button size="sm" variant="secondary" icon={<ImageUp className="size-4" />} disabled={busy} onClick={() => file.current?.click()}>
            {t.videoEditor.useMyImage}
          </Button>
          {project.aiClips.available && (
            <Button size="sm" variant="secondary" icon={<Clapperboard className="size-4" />} disabled={busy} onClick={() => setClipOpen(true)}>
              {scene.clip ? t.videoEditor.remakeClip : t.videoEditor.makeClip}
            </Button>
          )}
        </div>
      </div>
      <Dialog
        open={clipOpen}
        onOpenChange={setClipOpen}
        title={t.videoEditor.clipDialogTitle}
        description={t.videoEditor.clipDialogBody(clipSeconds)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setClipOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              icon={<Clapperboard className="size-4" />}
              disabled={busy}
              onClick={() => {
                setClipOpen(false);
                onRegenerate('clip');
              }}
            >
              {t.videoEditor.clipConfirm(clipCredits)}
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-ink-2">
          <li>{t.videoEditor.clipRuleWords}</li>
          <li>{t.videoEditor.clipRulePeople}</li>
          <li>{t.videoEditor.clipRuleSound}</li>
        </ul>
        {project.aiClips.development && <p className="mt-3 rounded-xl bg-flare-50 p-2.5 text-[12px] font-semibold text-[#b33a0d]">{t.videoEditor.clipDevelopment}</p>}
      </Dialog>
      {project.settings.voiceEnabled && (
        <div className="space-y-2 rounded-2xl bg-chalk p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <Mic className="size-4 text-ink-3" />
            <span className="min-w-36 flex-1 text-[13px] font-semibold text-ink-2">
              {scene.voice ? (scene.ownVoice ? t.videoEditor.ownVoiceLabel(formatDuration(scene.voice.durationMs ?? 0)) : t.videoEditor.voiceover(formatDuration(scene.voice.durationMs ?? 0))) : t.videoEditor.noVoiceYet}
            </span>
            {scene.voice && (
              <Button size="sm" variant="ghost" icon={<Play className="size-4" />} onClick={() => void new Audio(scene.voice!.url).play()}>
                {t.videoEditor.play}
              </Button>
            )}
            {scene.ownVoice && (
              <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} disabled={busy} onClick={onRemoveVoice}>
                {t.videoEditor.removeVoice}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" icon={<Mic className="size-4" />} disabled={busy} onClick={() => setRecorderOpen(true)}>
              {t.videoEditor.recordVoice}
            </Button>
            <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} disabled={busy || !scene.narration.trim()} onClick={() => onRegenerate('voice')}>
              {scene.voice ? t.videoEditor.regenerateVoice : t.videoEditor.generateVoice}
            </Button>
          </div>
          {scene.voice && (scene.voice.durationMs ?? 0) > scene.durationMs - 200 && <p className="text-[12px] text-ink-3">{t.videoEditor.voiceTooLong}</p>}
          <VoiceRecorder open={recorderOpen} onOpenChange={setRecorderOpen} script={scene.lines ? scene.lines.map((l) => `${speakerName(l.speaker)}: ${l.text}`).join('\n') : scene.chant ? scene.chant.lines.map((l) => `${t.videoEditor.chantParts[l.by]}: ${l.text}`).join('\n') : scene.narration} language={project.language} sending={voiceSending} onUse={(audio, name) => onOwnVoice(audio, name, () => setRecorderOpen(false))} />
        </div>
      )}
    </div>
  );
}

function ProjectSettings({ project, onChange, premiumVoices, canRemoveWatermark }: { project: VideoProjectDto; onChange: (s: Partial<VideoSettings>) => void; premiumVoices: boolean; canRemoveWatermark: boolean }) {
  const t = useT();
  const s = project.settings;
  const [musicPreview, setMusicPreview] = useState<HTMLAudioElement | null>(null);
  useEffect(() => () => musicPreview?.pause(), [musicPreview]);
  const voices = VOICE_IDS.filter((v) => VOICES[v].language === project.language);
  const { guest, ask } = useGuest();
  const mine = useMyVoice({ enabled: !guest }).data;
  const mineReady = mine?.voice?.status === 'READY';
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Mic className="size-4" /> {t.videoEditor.voiceTitle}
        </h3>
        <Switch label={t.videoEditor.voiceoverSwitch} checked={s.voiceEnabled} onCheckedChange={(v) => onChange({ voiceEnabled: v })} />
        <Field label={t.videoEditor.narrator} htmlFor="voice" hint={t.videoEditor.narratorHint}>
          <Select id="voice" value={s.voiceId} onChange={(e) => onChange({ voiceId: e.target.value })} disabled={!s.voiceEnabled}>
            {voices.map((v) => (
              <option key={v} value={v} disabled={VOICES[v].premium && !premiumVoices}>
                {(t.videoEditor.voice as Record<string, string>)[v] ?? VOICES[v].label}
                {VOICES[v].premium ? (premiumVoices ? t.videoEditor.pro : t.videoEditor.proOnly) : ''}
              </option>
            ))}
            {(mine?.available || s.voiceId === MY_VOICE) && (
              <option value={MY_VOICE} disabled={!mineReady}>
                {t.myVoice.title}
                {mineReady ? '' : t.videoEditor.myVoiceNotSaved}
              </option>
            )}
          </Select>
        </Field>
        {mine?.available && !mineReady && (
          <Link href="/settings#my-voice" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink underline">
            <AudioLines className="size-4" aria-hidden /> {t.videoEditor.saveMyVoice}
          </Link>
        )}
        {s.voiceId === MY_VOICE && <p className="text-[12.5px] text-ink-3">{t.videoEditor.myVoiceNote}</p>}
        <Field label={t.videoEditor.rivalVoice} htmlFor="rivalvoice" hint={t.videoEditor.rivalVoiceHint}>
          <Select id="rivalvoice" value={s.rivalVoiceId} onChange={(e) => onChange({ rivalVoiceId: e.target.value as VideoSettings['rivalVoiceId'] })} disabled={!s.voiceEnabled}>
            <option value={AUTO_VOICE}>{t.videoEditor.rivalVoiceAuto((t.videoEditor.voice as Record<string, string>)[rivalVoice({ ...s, rivalVoiceId: AUTO_VOICE }, project.language)] ?? '')}</option>
            {voices.map((v) => (
              <option key={v} value={v} disabled={VOICES[v].premium && !premiumVoices}>
                {(t.videoEditor.voice as Record<string, string>)[v] ?? VOICES[v].label}
                {VOICES[v].premium ? (premiumVoices ? t.videoEditor.pro : t.videoEditor.proOnly) : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Slider label={t.videoEditor.voiceVolume} value={s.voiceVolume} min={0} max={1.5} step={0.05} onChange={(v) => onChange({ voiceVolume: v })} format={(v) => `${Math.round(v * 100)}%`} />
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Music className="size-4" /> {t.videoEditor.musicTitle}
        </h3>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label={t.videoEditor.track} htmlFor="music">
              <Select id="music" value={s.musicTrack} onChange={(e) => onChange({ musicTrack: e.target.value })}>
                {MUSIC_TRACK_KEYS.map((m) => (
                  <option key={m} value={m}>
                    {(t.videoEditor.music as Record<string, { label: string; mood: string }>)[m]?.label ?? MUSIC_TRACKS[m].label} — {(t.videoEditor.music as Record<string, { label: string; mood: string }>)[m]?.mood ?? MUSIC_TRACKS[m].mood}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <IconButton
            label={musicPreview ? t.videoEditor.stopPreview : t.videoEditor.previewTrack}
            variant="secondary"
            disabled={s.musicTrack === 'none'}
            onClick={() => {
              if (musicPreview) {
                musicPreview.pause();
                setMusicPreview(null);
              } else {
                const a = new Audio(`/api/video/music/${s.musicTrack}`);
                a.volume = 0.6;
                void a.play();
                setMusicPreview(a);
              }
            }}
          >
            {musicPreview ? <Pause className="size-4" /> : <Play className="size-4" />}
          </IconButton>
        </div>
        <Slider label={t.videoEditor.musicVolume} value={s.musicVolume} min={0} max={1} step={0.02} onChange={(v) => onChange({ musicVolume: v })} format={(v) => `${Math.round(v * 100)}%`} />
        <Switch label={t.videoEditor.soundEffects} description={t.videoEditor.soundEffectsHint} checked={s.soundEffects} onCheckedChange={(v) => onChange({ soundEffects: v })} />
        {s.soundEffects && <Slider label={t.videoEditor.soundVolume} value={s.soundVolume} min={0} max={1.5} step={0.05} onChange={(v) => onChange({ soundVolume: v })} format={(v) => `${Math.round(v * 100)}%`} />}
        <p className="text-[11.5px] text-ink-4">{t.videoEditor.musicNote}</p>
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">{t.videoEditor.captions}</h3>
        <Switch label={t.videoEditor.burnIn} checked={s.captionsEnabled} onCheckedChange={(v) => onChange({ captionsEnabled: v })} />
        <Switch label={t.videoEditor.speechBubbles} description={t.videoEditor.speechBubblesHint} checked={s.speechBubbles} onCheckedChange={(v) => onChange({ speechBubbles: v })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.videoEditor.font} htmlFor="cfont">
            <Select id="cfont" value={s.captionFont} onChange={(e) => onChange({ captionFont: e.target.value })}>
              {CAPTION_FONT_KEYS.map((f) => (
                <option key={f} value={f}>
                  {CAPTION_FONTS[f].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.videoEditor.positionLabel} htmlFor="cpos">
            <Select id="cpos" value={s.captionPosition} onChange={(e) => onChange({ captionPosition: e.target.value as VideoSettings['captionPosition'] })}>
              {CAPTION_POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {t.videoEditor.position[p]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Slider label={t.videoEditor.captionSize} value={s.captionSize} min={36} max={120} step={2} onChange={(v) => onChange({ captionSize: v })} />
        <div className="grid grid-cols-2 gap-3">
          <label className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[13px] font-semibold text-ink-2 ring-1 ring-line">
            {t.videoEditor.text}
            <input type="color" value={s.captionColor} onChange={(e) => onChange({ captionColor: e.target.value.toUpperCase() })} className="size-7 cursor-pointer rounded" aria-label={t.videoEditor.captionColour} />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[13px] font-semibold text-ink-2 ring-1 ring-line">
            {t.videoEditor.highlight}
            <input type="color" value={s.captionHighlight} onChange={(e) => onChange({ captionHighlight: e.target.value.toUpperCase() })} className="size-7 cursor-pointer rounded" aria-label={t.videoEditor.highlightColour} />
          </label>
        </div>
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">{t.videoEditor.look}</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.videoEditor.shape} htmlFor="aspect">
            <Select id="aspect" value={s.aspectRatio} onChange={(e) => onChange({ aspectRatio: e.target.value })}>
              {ASPECT_RATIO_KEYS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </Field>
          <div className="col-span-2">
            <Field label={t.videoEditor.videoLook} htmlFor="vlook">
              <Select id="vlook" value={s.look} onChange={(e) => onChange({ look: e.target.value as VideoSettings['look'] })}>
                {VIDEO_LOOKS.map((l) => (
                  <option key={l} value={l}>
                    {l === 'matchday' ? t.videoEditor.lookMatchday : t.videoEditor.lookClassic}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {s.look === 'matchday' && (
            <div className="col-span-2">
              <Field label={t.videoEditor.screenText} htmlFor="screentext">
                <Select id="screentext" value={s.screenText} onChange={(e) => onChange({ screenText: e.target.value as VideoSettings['screenText'] })}>
                  {SCREEN_TEXTS.map((v) => (
                    <option key={v} value={v}>
                      {t.videoEditor.screenTextOptions[v]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          {/* How scenes without a picture get their visual: animated from their words (free) or AI pictures. */}
          <Field label={t.videoEditor.sceneVisuals} htmlFor="visuals" hint={s.visuals === 'pictures' ? t.videoEditor.sceneVisualsPicturesHint : t.videoEditor.sceneVisualsAnimatedHint}>
            <Select id="visuals" value={s.visuals} onChange={(e) => onChange({ visuals: e.target.value as VideoSettings['visuals'] })}>
              {SCENE_VISUALS.map((v) => (
                <option key={v} value={v}>
                  {t.videoEditor.sceneVisualsOptions[v]}
                </option>
              ))}
            </Select>
          </Field>
          {s.visuals === 'pictures' && (
            <Field label={t.videoEditor.illustrationStyle} htmlFor="style">
              <Select id="style" value={s.visualStyle} onChange={(e) => onChange({ visualStyle: e.target.value })}>
                {VISUAL_STYLE_KEYS.map((v) => (
                  <option key={v} value={v}>
                    {t.meme.visualStyle[v]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Switch label={t.videoEditor.watermark} description={canRemoveWatermark ? undefined : t.videoEditor.creatorRemoves} checked={s.watermark || !canRemoveWatermark} disabled={!canRemoveWatermark} onCheckedChange={(v) => onChange({ watermark: v })} />
      </section>
      {guest ? (
        <section className="space-y-2 border-t border-line pt-4">
          <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
            <UserRoundPen className="size-4" aria-hidden /> {t.guest.extrasTitle}
          </h3>
          <p className="text-[12.5px] text-ink-3">{t.guest.extrasBody}</p>
          <Button size="sm" variant="secondary" onClick={() => ask('account')}>
            {t.guest.signUp}
          </Button>
        </section>
      ) : (
        <>
          <FanSettings project={project} onChange={onChange} />
          <FriendSettings project={project} />
        </>
      )}
      <PlayerSettings s={s} onChange={onChange} />
      <BannerSettings project={project} onChange={onChange} />
    </div>
  );
}

/**
 * The fan's banner: their own picture, hung in every animated scene (over the stand, on a
 * wall or a screen, held up by the crowd, on the bus, across the street), never on a person.
 */
function BannerSettings({ project, onChange }: { project: VideoProjectDto; onChange: (s: Partial<VideoSettings>) => void }) {
  const t = useT();
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const send = useMutation({
    mutationFn: (f: File) => upload<MediaRef>('/media/upload?purpose=banner', f),
    onSuccess: (ref) => onChange({ bannerAssetId: ref.id }),
    onError: (e) => toast({ tone: 'error', title: errorMessage(e) }),
  });
  return (
    <section className="space-y-3 border-t border-line pt-4" aria-labelledby="banner-title">
      <h3 id="banner-title" className="flex items-center gap-2 text-[14px] font-bold text-ink">
        <Flag className="size-4" /> {t.videoEditor.bannerTitle}
      </h3>
      <p className="text-[12px] text-ink-3">{t.videoEditor.bannerHint}</p>
      {project.banner && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={project.banner.url} alt={t.videoEditor.bannerAlt} className="h-24 w-auto rounded-xl border border-line object-contain" />
      )}
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label={t.videoEditor.bannerUpload} onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) send.mutate(f);
      }} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={<ImageUp className="size-4" />} disabled={send.isPending} onClick={() => file.current?.click()}>
          {project.banner ? t.videoEditor.bannerChange : t.videoEditor.bannerUpload}
        </Button>
        {project.banner && (
          <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} disabled={send.isPending} onClick={() => onChange({ bannerAssetId: null })}>
            {t.videoEditor.removeVoice}
          </Button>
        )}
      </div>
      <p className="text-[12px] text-ink-3">{t.videoEditor.bannerRights}</p>
    </section>
  );
}

/** The creator's own fan: whether they star in this video, and the way to change (or design) them. */
function FanSettings({ project, onChange }: { project: VideoProjectDto; onChange: (s: Partial<VideoSettings>) => void }) {
  const t = useT().myFan;
  const me = useMe().data;
  if (!me) return null;
  const next = `/studio/video/${project.id}`;
  return (
    <section className="space-y-3 border-t border-line pt-4">
      <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
        <UserRoundPen className="size-4" aria-hidden /> {t.title}
      </h3>
      {me.fan ? (
        <div className="flex items-center gap-3">
          <FanPortrait fan={me.fan} club={clubColour(project.club ?? me.favoriteClub)} className="size-14 rounded-xl" />
          <div className="min-w-0 flex-1">
            <Switch label={t.switch} description={t.switchHint} checked={project.settings.myFan} onCheckedChange={(v) => onChange({ myFan: v })} />
            <Link href={withNext('/studio/fan', next)} className="text-[13px] font-semibold text-ink underline">
              {t.change}
            </Link>
          </div>
        </div>
      ) : (
        <FanCard me={me} club={project.club} next={next} />
      )}
    </section>
  );
}

/** The fan's player in pitch moments: a shirt number (never a name) and a celebration. */
function PlayerSettings({ s, onChange }: { s: VideoSettings; onChange: (s: Partial<VideoSettings>) => void }) {
  const t = useT();
  const [number, setNumber] = useState(s.heroNumber ? String(s.heroNumber) : '');
  useEffect(() => setNumber(s.heroNumber ? String(s.heroNumber) : ''), [s.heroNumber]);
  const commit = () => {
    const n = Number(number);
    if (!number.trim()) {
      if (s.heroNumber !== null) onChange({ heroNumber: null });
    } else if (Number.isInteger(n) && n >= 1 && n <= 99) {
      if (n !== s.heroNumber) onChange({ heroNumber: n });
    } else setNumber(s.heroNumber ? String(s.heroNumber) : ''); // not a shirt number: put it back
  };
  return (
    <section className="space-y-3 border-t border-line pt-4">
      <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
        <Film className="size-4" /> {t.videoEditor.playerTitle}
      </h3>
      <p className="text-[12px] text-ink-3">{t.videoEditor.playerHint}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t.videoEditor.shirtNumber} htmlFor="heronumber" hint={t.videoEditor.shirtNumberHint}>
          <Input
            id="heronumber"
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            placeholder={t.videoEditor.shirtNumberAuto}
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
          />
        </Field>
        <Field label={t.videoEditor.celebration} htmlFor="celebration">
          <Select id="celebration" value={s.celebration} onChange={(e) => onChange({ celebration: e.target.value as VideoSettings['celebration'] })}>
            {CELEBRATIONS.map((c) => (
              <option key={c} value={c}>
                {t.videoEditor.celebrations[c]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------- page */

export default function VideoEditor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const qc = useQueryClient();
  const me = useMe();
  const { guest, ask } = useGuest();
  const [selected, setSelected] = useState(0);
  const [tab, setTab] = useState<'scene' | 'project'>('scene');
  const [jobId, setJobId] = useState<string | null>(null);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [momentOpen, setMomentOpen] = useState(false);
  const key = ['video', id];
  const q = useQuery({ queryKey: key, queryFn: () => api<VideoProjectDto>(`/video/projects/${id}`) });
  // The cost line ("N visuals … still to make · you have N"): refreshed whenever a scene,
  // a job or the credit balance changes, not only when the project itself does.
  const estimateKey = ['video-estimate', id];
  const refreshEstimate = () => qc.invalidateQueries({ queryKey: estimateKey });
  const estimate = useQuery({ queryKey: [...estimateKey, q.data?.updatedAt, q.data?.scenes.length], queryFn: () => api<{ missingImages: number; missingVoices: number; assetCredits: number; renderCredits: number; totalCredits: number; balance: number; durationMs: number }>(`/video/projects/${id}/estimate`), enabled: !!q.data });

  useEffect(() => {
    if (q.data?.activeJob && !jobId) setJobId(q.data.activeJob.id);
  }, [q.data?.activeJob, jobId]);
  const job = useJob<JobDto>(jobId, (j) => {
    setJobId(null);
    qc.invalidateQueries({ queryKey: key });
    refreshEstimate();
    me.refetch();
    if (j.status === 'FAILED') toast({ tone: 'error', title: t.videoEditor.generationFailed, description: serverText(j.error, fmt.locale) ?? t.videoEditor.creditsRefunded });
    else if (j.status === 'SUCCEEDED') toast({ tone: 'success', title: serverText(j.message, fmt.locale) ?? t.videoEditor.done });
  });

  const onError = (e: unknown) => {
    // Out of credits, or on to more than one free video: that is what an account is for.
    if (guest && e instanceof ApiError && ['insufficient_credits', 'plan_limit', 'signup_required'].includes(e.code)) return ask('more');
    const upgrade = e instanceof ApiError && (e.code === 'insufficient_credits' || e.code === 'plan_limit');
    toast({ tone: 'error', title: t.videoEditor.didntWork, description: errorMessage(e), action: upgrade ? { label: t.videoEditor.getCredits, onClick: () => router.push('/billing') } : undefined });
  };
  const apply = (p: VideoProjectDto) => {
    qc.setQueryData(key, p);
    refreshEstimate();
  };
  // Changes go to the server one after another. Sent together, a slow answer to an earlier one could
  // put its old state back on screen, and a job could start without the words typed just before it.
  // The two uploads (own voice, own picture) stay out: nothing should wait for them.
  const scope = { id: `video-${id}` };
  const patchScene = useMutation({ scope, mutationFn: ({ sceneId, patch }: { sceneId: string; patch: UpdateSceneInput }) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'PATCH', body: patch }), onSuccess: apply, onError });
  const patchProject = useMutation({ scope, mutationFn: (body: { title?: string; settings?: Partial<VideoSettings> }) => api<VideoProjectDto>(`/video/projects/${id}`, { method: 'PATCH', body }), onSuccess: apply, onError });
  const reorder = useMutation({ scope, mutationFn: (sceneIds: string[]) => api<VideoProjectDto>(`/video/projects/${id}/scenes/reorder`, { method: 'POST', body: { sceneIds } }), onSuccess: apply, onError });
  const moment = useMutation({
    scope,
    mutationFn: ({ m, as }: { m: AnimatedScene; as: string }) => api<VideoProjectDto>(`/video/projects/${id}/moments`, { method: 'POST', body: { moment: m, talk: as === 'talk', chant: as === 'chant', afterSceneId: q.data?.scenes[selected]?.id ?? null } }),
    onSuccess: (p) => {
      apply(p);
      setMomentOpen(false);
      setSelected((i) => Math.min(p.scenes.length - 1, i + 1));
      toast({ tone: 'success', title: t.videoEditor.momentAdded });
    },
    onError,
  });
  const add = useMutation({ scope, mutationFn: (afterSceneId: string | null) => api<VideoProjectDto>(`/video/projects/${id}/scenes`, { method: 'POST', body: { afterSceneId } }), onSuccess: (p) => { apply(p); setSelected(Math.min(p.scenes.length - 1, selected + 1)); }, onError });
  const dup = useMutation({ scope, mutationFn: (sceneId: string) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}/duplicate`, { method: 'POST' }), onSuccess: apply, onError });
  const del = useMutation({ scope, mutationFn: (sceneId: string) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'DELETE' }), onSuccess: (p) => { apply(p); setSelected((s) => Math.min(s, p.scenes.length - 1)); }, onError });
  const regen = useMutation({ scope, mutationFn: ({ sceneId, what }: { sceneId: string; what: 'image' | 'voice' | 'clip' }) => api<JobDto>(`/video/projects/${id}/scenes/${sceneId}/regenerate`, { method: 'POST', body: { what }, idempotencyKey: newKey() }), onSuccess: (j) => { setJobId(j.id); me.refetch(); refreshEstimate(); }, onError });
  // Redraw: the scene becomes the animation that shows it (free, drawn by the engine).
  const animate = useMutation({
    scope,
    mutationFn: async ({ sceneId, choice, unsaved }: { sceneId: string; choice: AnimateSceneInput; unsaved: Pick<UpdateSceneInput, 'visualPrompt' | 'caption' | 'narration' | 'lines' | 'chant'> }) => {
      // Words typed but not yet saved go first, so the animation reads what is on screen.
      if (Object.keys(unsaved).length) await api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'PATCH', body: unsaved });
      return api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}/animate`, { method: 'POST', body: choice });
    },
    onSuccess: (p, { sceneId }) => {
      apply(p);
      refreshEstimate();
      const sim = p.scenes.find((s) => s.id === sceneId)?.simulation;
      if (sim) toast({ tone: 'success', title: t.videoEditor.animatedAs(isFanScene(sim.moment) ? t.videoEditor.fanScenes[sim.moment] : `${t.videoEditor.moments[sim.moment]} · ${t.videoEditor.beats[sim.beat]}`) });
    },
    onError,
  });
  // The fan's own voice: the server trims, levels and stores it; the scene may grow to fit.
  const ownVoice = useMutation({
    mutationFn: ({ sceneId, audio, name }: { sceneId: string; audio: Blob; name: string }) => upload<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}/voice`, audio, { name, fields: { ownVoice: 'true' } }),
    onSuccess: (p, { sceneId }) => {
      apply(p);
      refreshEstimate();
      toast({ tone: 'success', title: t.videoEditor.ownVoiceAdded(p.scenes.findIndex((s) => s.id === sceneId) + 1) });
    },
    onError,
  });
  const removeVoice = useMutation({ scope, mutationFn: (sceneId: string) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}/voice`, { method: 'DELETE' }), onSuccess: (p) => { apply(p); refreshEstimate(); }, onError });
  const replace = useMutation({
    mutationFn: async ({ sceneId, file }: { sceneId: string; file: File }) => {
      const ref = await upload<MediaRef>('/media/upload?purpose=scene', file);
      return api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'PATCH', body: { imageAssetId: ref.id } });
    },
    onSuccess: apply,
    onError,
  });
  const assets = useMutation({ scope, mutationFn: () => api<JobDto>(`/video/projects/${id}/assets`, { method: 'POST', idempotencyKey: newKey() }), onSuccess: (j) => { setJobId(j.id); me.refetch(); refreshEstimate(); }, onError });
  const rewrite = useMutation({ scope, mutationFn: () => api<JobDto>(`/video/projects/${id}/storyboard`, { method: 'POST', idempotencyKey: newKey() }), onSuccess: (j) => { setRewriteOpen(false); setJobId(j.id); setSelected(0); me.refetch(); qc.invalidateQueries({ queryKey: key }); }, onError });
  const render = useMutation({ scope, mutationFn: () => api<RenderJobDto>(`/video/projects/${id}/render`, { method: 'POST', idempotencyKey: newKey() }), onSuccess: (r) => { me.refetch(); router.push(`/studio/video/${id}/render/${r.id}`); }, onError });

  if (q.isLoading) return <Skeleton className="h-[80vh] rounded-[28px]" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const project = q.data!;
  const scene = project.scenes[selected];
  const busy = !!jobId || project.status === 'GENERATING';
  const plan = me.data?.plan.code ?? 'free';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 basis-full md:flex-1 md:basis-0">
          {!guest && (
            <Link href="/creations" className="text-[13px] font-semibold text-ink-3 hover:text-ink">
              {t.videoEditor.backToCreations}
            </Link>
          )}
          <input
            defaultValue={project.title}
            key={project.title}
            aria-label={t.videoEditor.videoTitle}
            maxLength={120}
            onBlur={(e) => e.target.value.trim() && e.target.value !== project.title && patchProject.mutate({ title: e.target.value.trim() })}
            className={cn('display display-normal mt-1 block w-full text-ellipsis bg-transparent text-[24px] text-ink outline-none sm:text-[30px] decoration-lime decoration-4 focus:underline', project.language === 'am' && 'am font-bold')}
          />
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone="ink">{t.videoEditor.target(project.durationSec)}</Badge>
            <Badge>{project.settings.aspectRatio}</Badge>
            <Badge>{project.language === 'am' ? t.videoEditor.amharic : t.videoEditor.english}</Badge>
            <Badge tone={project.isFictional ? 'neutral' : 'sky'}>{project.isFictional ? t.videoEditor.fiction : t.videoEditor.usesFacts}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" />} disabled={busy} onClick={() => setRewriteOpen(true)}>
            {t.videoEditor.rewriteScript}
          </Button>
          {estimate.data && (estimate.data.missingImages > 0 || estimate.data.missingVoices > 0) && (
            <Button variant="secondary" icon={<Wand2 className="size-4" />} loading={assets.isPending} disabled={busy} onClick={() => assets.mutate()}>
              {t.videoEditor.visualsVoice(estimate.data.assetCredits)}
            </Button>
          )}
          <Button variant="accent" icon={<Clapperboard className="size-4" />} loading={render.isPending} disabled={busy || project.scenes.length < 2} onClick={() => render.mutate()}>
            {estimate.data ? t.videoEditor.renderCost(estimate.data.totalCredits) : t.videoEditor.render}
          </Button>
        </div>
      </div>

      {guest && me.data && (
        <p className="rounded-2xl bg-lime/25 px-4 py-3 text-[13.5px] font-medium text-ink ring-1 ring-lime/60">{t.guest.credits(me.data.credits)}</p>
      )}

      {(busy || job) && (
        <Card className="flex items-center gap-4 p-4" aria-live="polite">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-lime">
            <Wand2 className="size-5 animate-pulse-soft text-ink" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold text-ink">{serverText(job?.message, fmt.locale) ?? t.videoEditor.workingOnIt}</div>
            <ProgressBar value={Math.max(5, job?.progress ?? 5)} label={t.videoEditor.progress} className="mt-2" />
          </div>
          {jobId && (
            <Button size="sm" variant="ghost" onClick={() => api(`/jobs/${jobId}/cancel`, { method: 'POST' }).then(() => toast({ tone: 'info', title: t.videoEditor.stopping, description: t.videoEditor.stoppingBody }))}>
              {t.common.cancel}
            </Button>
          )}
        </Card>
      )}
      {project.status === 'FAILED' && !busy && (
        <Card className="flex flex-wrap items-center justify-between gap-3 bg-danger-50 p-4 ring-danger/30">
          <p className="text-[14px] font-semibold text-danger">{t.videoEditor.scriptFailed}</p>
          <Button size="sm" variant="danger" onClick={() => rewrite.mutate()} loading={rewrite.isPending}>
            {t.common.tryAgain}
          </Button>
        </Card>
      )}

      {project.latestRender?.status === 'SUCCEEDED' && project.latestRender.output && (
        <Card className="flex flex-wrap items-center gap-3 p-3 pr-4">
          <Badge tone="lime">{t.videoEditor.rendered}</Badge>
          {/* A minimum width, so on a phone the button drops below instead of squeezing the text. */}
          <span className="min-w-44 flex-1 text-[13.5px] text-ink-2">{t.videoEditor.lastRenderReady}</span>
          <ButtonLink href={`/studio/video/${id}/render/${project.latestRender.id}`} size="sm" variant="secondary" className="max-sm:w-full">
            {t.videoEditor.watchShare}
          </ButtonLink>
        </Card>
      )}

      {project.scenes.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="font-semibold text-ink">{busy ? t.videoEditor.storyboardWriting : t.videoEditor.noScenesDot}</p>
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0 space-y-4">
            <Animatic project={project} selected={Math.min(selected, project.scenes.length - 1)} onSelect={setSelected} />
            <Timeline project={project} selected={selected} onSelect={setSelected} onReorder={(ids) => reorder.mutate(ids)} onAdd={() => add.mutate(scene?.id ?? null)} onMoment={() => setMomentOpen(true)} busy={busy} />
            {estimate.data && (
              <p className="text-[12.5px] text-ink-3">
                {t.videoEditor.summary(formatDuration(estimate.data.durationMs), estimate.data.missingImages, estimate.data.missingVoices, estimate.data.totalCredits, estimate.data.balance)}
              </p>
            )}
            {project.script && !busy && <ScriptRating projectId={id} script={project.script} />}
          </div>
          <Card className="p-4 sm:p-5">
            <div className="mb-4 flex gap-1 rounded-full bg-ink/[0.06] p-1" role="tablist">
              {(['scene', 'project'] as const).map((tb) => (
                <button key={tb} role="tab" aria-selected={tab === tb} type="button" onClick={() => setTab(tb)} className={cn('flex-1 rounded-full py-2 text-[13px] font-bold transition', tab === tb ? 'bg-paper text-ink shadow-[var(--shadow-card)]' : 'text-ink-3')}>
                  {tb === 'scene' ? t.videoEditor.sceneTab : t.videoEditor.projectTab}
                </button>
              ))}
            </div>
            {tab === 'scene' && scene ? (
              <SceneInspector
                project={project}
                scene={scene}
                index={selected}
                busy={busy}
                onPatch={(patch) => patchScene.mutate({ sceneId: scene.id, patch })}
                onMove={(dir) => {
                  const ids = project.scenes.map((s) => s.id);
                  const [moved] = ids.splice(selected, 1);
                  ids.splice(selected + dir, 0, moved!);
                  reorder.mutate(ids);
                  setSelected(selected + dir);
                }}
                onDuplicate={() => dup.mutate(scene.id)}
                onDelete={() => del.mutate(scene.id)}
                onRegenerate={(what) => regen.mutate({ sceneId: scene.id, what })}
                onAnimate={(choice, unsaved) => animate.mutate({ sceneId: scene.id, choice, unsaved })}
                onOwnVoice={(audio, name, done) => ownVoice.mutate({ sceneId: scene.id, audio, name }, { onSuccess: done })}
                onRemoveVoice={() => removeVoice.mutate(scene.id)}
                voiceSending={ownVoice.isPending}
                onReplace={(file) => replace.mutate({ sceneId: scene.id, file })}
              />
            ) : (
              <ProjectSettings project={project} onChange={(settings) => patchProject.mutate({ settings })} premiumVoices={plan === 'creator_pro' || plan === 'community'} canRemoveWatermark={plan !== 'free'} />
            )}
          </Card>
        </div>
      )}

      <Dialog open={momentOpen} onOpenChange={setMomentOpen} title={t.videoEditor.momentTitle} description={t.videoEditor.momentIntro}>
        {(
          [
            { id: 'on-pitch', title: t.videoEditor.onPitch, hint: t.videoEditor.onPitchHint, items: PITCH_MOMENTS.map((m) => ({ m: m as AnimatedScene, name: t.videoEditor.moments[m], blurb: t.videoEditor.momentBlurbs[m] })) },
            { id: 'talk', title: t.videoEditor.theyTalk, hint: t.videoEditor.theyTalkHint, items: TALK_SCENES.map((m) => ({ m: m as AnimatedScene, name: t.videoEditor.talkScenes[m], blurb: t.videoEditor.talkSceneBlurbs[m] })) },
            { id: 'chant', title: t.videoEditor.theyChant, hint: t.videoEditor.theyChantHint, items: CHANT_SCENES.map((m) => ({ m: m as AnimatedScene, name: t.videoEditor.chantScenes[m], blurb: t.videoEditor.chantSceneBlurbs[m] })) },
            { id: 'off-pitch', title: t.videoEditor.offPitch, hint: t.videoEditor.offPitchHint, items: FAN_SCENES.map((m) => ({ m: m as AnimatedScene, name: t.videoEditor.fanScenes[m], blurb: t.videoEditor.fanSceneBlurbs[m] })) },
          ] as const
        ).map((group) => (
          <section key={group.id} aria-labelledby={`${group.id}-title`} className="mt-1 first:mt-0">
            <h3 id={`${group.id}-title`} className="text-[13px] font-bold uppercase tracking-wide text-ink">
              {group.title}
            </h3>
            <p className="mb-2 text-[12px] text-ink-3">{group.hint}</p>
            <div className="mb-4 grid gap-2 sm:grid-cols-2">
              {group.items.map(({ m, name, blurb }) => (
                <button
                  key={m}
                  type="button"
                  disabled={moment.isPending}
                  onClick={() => moment.mutate({ m, as: group.id })}
                  className="rounded-2xl border border-line bg-white p-4 text-left transition hover:border-ink hover:bg-chalk disabled:opacity-60"
                >
                  <span className="block text-[15px] font-bold text-ink">{name}</span>
                  <span className="mt-1 block text-[13px] leading-snug text-ink-3">{blurb}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </Dialog>
      <Dialog
        open={rewriteOpen}
        onOpenChange={setRewriteOpen}
        title={t.videoEditor.rewriteTitle}
        description={t.videoEditor.rewriteBody}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRewriteOpen(false)}>
              {t.videoEditor.keepCurrent}
            </Button>
            <Button variant="primary" loading={rewrite.isPending} onClick={() => rewrite.mutate()}>
              {t.videoEditor.rewriteCost}
            </Button>
          </>
        }
      />
    </div>
  );
}
