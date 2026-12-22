'use client';

import {
  ASPECT_RATIO_KEYS,
  CAPTION_FONT_KEYS,
  CAPTION_FONTS,
  CAPTION_POSITIONS,
  computeTimeline,
  containsEthiopic,
  formatDuration,
  type JobDto,
  type MediaRef,
  MOTIONS,
  MUSIC_TRACK_KEYS,
  MUSIC_TRACKS,
  type RenderJobDto,
  type Scene,
  TRANSITIONS,
  type VideoProjectDto,
  type VideoSettings,
  VISUAL_STYLE_KEYS,
  VISUAL_STYLES,
  VOICE_IDS,
  VOICES,
} from '@rivalry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Clapperboard,
  Copy,
  ImageUp,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SkipBack,
  SkipForward,
  Trash2,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Field, Select, Slider, Switch, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Badge, Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError, newKey, upload } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';
import { useJob } from '@/lib/use-job';

type SceneView = VideoProjectDto['scenes'][number];
const MOTION_LABELS: Record<(typeof MOTIONS)[number], string> = { zoom_in: 'Slow zoom in', zoom_out: 'Slow zoom out', pan_left: 'Pan left', pan_right: 'Pan right', still: 'Hold still' };
const TRANSITION_LABELS: Record<(typeof TRANSITIONS)[number], string> = { cut: 'Hard cut', fade: 'Crossfade', slide: 'Slide', zoom: 'Zoom', wipe: 'Wipe' };

/* -------------------------------------------------------------- animatic */

function Caption({ text, s, small }: { text: string; s: VideoSettings; small?: boolean }) {
  if (!s.captionsEnabled || !text.trim()) return null;
  const am = containsEthiopic(text);
  const words = (am || s.captionFont !== 'anton' ? text : text.toUpperCase()).trim().split(/\s+/);
  const last = words.pop();
  return (
    <div className={cn('pointer-events-none absolute inset-x-[6%] text-center', s.captionPosition === 'top' ? 'top-[10%]' : s.captionPosition === 'middle' ? 'top-1/2 -translate-y-1/2' : 'bottom-[14%]')}>
      <span
        className={cn('leading-[1.05]', am && 'am')}
        style={{
          fontFamily: am ? "'Noto Sans Ethiopic'" : `'${CAPTION_FONTS[s.captionFont as keyof typeof CAPTION_FONTS].family}'`,
          fontWeight: am ? 700 : 400,
          fontSize: `${(s.captionSize / 1080) * (small ? 100 : 100)}cqw`,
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

function Animatic({ project, selected, onSelect }: { project: VideoProjectDto; selected: number; onSelect: (i: number) => void }) {
  const s = project.settings;
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const voice = useRef<HTMLAudioElement | null>(null);
  const music = useRef<HTMLAudioElement | null>(null);
  const scene = project.scenes[selected];
  const timeline = useMemo(() => computeTimeline(project.scenes), [project.scenes]);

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

  useEffect(() => {
    voice.current?.pause();
    if (playing && s.voiceEnabled && scene?.voice) {
      const a = new Audio(scene.voice.url);
      a.volume = Math.min(1, s.voiceVolume);
      voice.current = a;
      void a.play().catch(() => undefined);
    }
    return () => voice.current?.pause();
  }, [playing, selected, scene?.voice, s.voiceEnabled, s.voiceVolume]);

  useEffect(() => {
    if (playing && s.musicTrack !== 'none') {
      if (!music.current || !music.current.src.endsWith(`/${s.musicTrack}`)) {
        music.current?.pause();
        music.current = new Audio(`/api/video/music/${s.musicTrack}`);
        music.current.loop = true;
      }
      music.current.volume = s.musicVolume;
      void music.current.play().catch(() => undefined);
    } else music.current?.pause();
  }, [playing, s.musicTrack, s.musicVolume]);

  useEffect(() => () => music.current?.pause(), []);

  // Size from height for portrait/square (fits the screen), from width for landscape.
  const frame =
    s.aspectRatio === '16:9'
      ? { width: '100%', aspectRatio: '16 / 9' }
      : { height: 'min(62vh, 600px)', aspectRatio: s.aspectRatio === '9:16' ? '9 / 16' : '1 / 1', maxWidth: '100%' };
  const progress = scene ? (timeline.entries[selected]!.startMs + elapsed) / Math.max(1, timeline.totalMs) : 0;
  const kb = scene?.motion === 'zoom_out' ? 'scale(1.18)' : scene?.motion === 'pan_left' ? 'scale(1.18) translateX(6%)' : scene?.motion === 'pan_right' ? 'scale(1.18) translateX(-6%)' : 'scale(1)';
  const kbTo = scene?.motion === 'zoom_in' ? 'scale(1.18)' : scene?.motion === 'zoom_out' ? 'scale(1)' : scene?.motion === 'pan_left' ? 'scale(1.18) translateX(-6%)' : scene?.motion === 'pan_right' ? 'scale(1.18) translateX(6%)' : 'scale(1)';

  return (
    <div className="rounded-[28px] bg-ink p-3 sm:p-4">
      <div className="flex justify-center">
        <div className="relative overflow-hidden rounded-2xl bg-pitch-800 [container-type:inline-size]" style={frame}>
          {scene?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`${scene.id}-${playing}`}
              src={scene.image.url}
              alt={scene.visualPrompt}
              className="size-full object-cover"
              style={{ transform: playing ? kbTo : kb, transition: playing ? `transform ${scene.durationMs}ms linear` : 'none' }}
            />
          ) : (
            <div className="pitch-lines grid size-full place-items-center bg-pitch p-6 text-center">
              <div>
                <Clapperboard className="mx-auto size-8 text-lime" />
                <p className="mt-3 text-[13px] font-semibold text-chalk/80">{scene?.visualPrompt ?? 'No scenes yet'}</p>
                <p className="mt-1 text-[11px] text-chalk/50">Visual not generated yet</p>
              </div>
            </div>
          )}
          {scene && <Caption text={scene.caption} s={s} />}
          {s.watermark && <span className="absolute right-[3%] top-[3%] text-[2.4cqw] font-black tracking-widest text-white/70">MADE WITH RIVALRY</span>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3 px-1 text-chalk">
        <IconButton label="Previous scene" size="sm" className="text-chalk hover:bg-white/10" onClick={() => { setElapsed(0); onSelect(Math.max(0, selected - 1)); }}>
          <SkipBack className="size-4" />
        </IconButton>
        <button type="button" onClick={() => setPlaying((p) => !p)} className="grid size-11 place-items-center rounded-full bg-lime text-ink" aria-label={playing ? 'Pause preview' : 'Play preview'}>
          {playing ? <Pause className="size-5 fill-ink" /> : <Play className="ml-0.5 size-5 fill-ink" />}
        </button>
        <IconButton label="Next scene" size="sm" className="text-chalk hover:bg-white/10" onClick={() => { setElapsed(0); onSelect(Math.min(project.scenes.length - 1, selected + 1)); }}>
          <SkipForward className="size-4" />
        </IconButton>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
          <div className="h-full bg-lime" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="tabular text-[12px] font-semibold text-chalk/70">{formatDuration(timeline.totalMs)}</span>
      </div>
      <p className="mt-2 px-1 text-[11px] text-chalk/40">Animatic preview — the final render adds motion, transitions, ducked music and burned-in captions.</p>
    </div>
  );
}

/* -------------------------------------------------------------- timeline */

function Timeline({ project, selected, onSelect, onReorder, onAdd, busy }: { project: VideoProjectDto; selected: number; onSelect: (i: number) => void; onReorder: (ids: string[]) => void; onAdd: () => void; busy: boolean }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const total = Math.max(1, project.scenes.reduce((a, s) => a + s.durationMs, 0));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[14px] font-bold text-ink">Timeline · {project.scenes.length} scenes</h2>
        <span className="text-[12px] text-ink-3">Drag to reorder</span>
      </div>
      <ol className="no-scrollbar flex gap-2 overflow-x-auto pb-2" aria-label="Scenes">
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
                {s.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.image.url} alt="" className="size-full object-cover" />
                ) : (
                  <div className="pitch-lines size-full" />
                )}
                <span className="absolute left-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-ink text-[10px] font-bold text-chalk">{i + 1}</span>
                <span className="absolute bottom-1.5 right-1.5 rounded bg-ink/80 px-1 text-[10px] font-bold text-chalk tabular">{formatDuration(s.durationMs)}</span>
                {!s.voice && s.narration.trim() && project.settings.voiceEnabled && <Mic className="absolute right-1.5 top-1.5 size-3.5 text-flare" aria-label="No voiceover yet" />}
              </div>
              <div className="truncate bg-paper px-2 py-1 text-[11px] font-semibold text-ink-2">{s.caption || 'No caption'}</div>
            </button>
          </li>
        ))}
        <li className="shrink-0">
          <button type="button" onClick={onAdd} disabled={busy || project.scenes.length >= 12} className="grid h-[104px] w-20 place-items-center rounded-xl border-2 border-dashed border-line-2 text-ink-3 transition hover:border-ink hover:text-ink disabled:opacity-40" aria-label="Add scene">
            <Plus className="size-5" />
          </button>
        </li>
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------- inspectors */

function SceneInspector({ project, scene, index, onPatch, onMove, onDuplicate, onDelete, onRegenerate, onReplace, busy }: {
  project: VideoProjectDto;
  scene: SceneView;
  index: number;
  onPatch: (patch: Partial<Scene>) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRegenerate: (what: 'image' | 'voice') => void;
  onReplace: (file: File) => void;
  busy: boolean;
}) {
  const [narration, setNarration] = useState(scene.narration);
  const [caption, setCaption] = useState(scene.caption);
  const [prompt, setPrompt] = useState(scene.visualPrompt);
  const [duration, setDuration] = useState(scene.durationMs);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setNarration(scene.narration);
    setCaption(scene.caption);
    setPrompt(scene.visualPrompt);
    setDuration(scene.durationMs);
  }, [scene.id, scene.narration, scene.caption, scene.visualPrompt, scene.durationMs]);
  useEffect(() => {
    if (duration === scene.durationMs) return;
    const t = setTimeout(() => onPatch({ durationMs: duration }), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration]);
  const am = project.language === 'am';
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-bold text-ink">Scene {index + 1}</h3>
        <div className="flex gap-1">
          <IconButton label="Move scene earlier" size="sm" variant="secondary" disabled={index === 0 || busy} onClick={() => onMove(-1)}>
            <ArrowLeft className="size-4" />
          </IconButton>
          <IconButton label="Move scene later" size="sm" variant="secondary" disabled={index === project.scenes.length - 1 || busy} onClick={() => onMove(1)}>
            <ArrowRight className="size-4" />
          </IconButton>
          <IconButton label="Duplicate scene" size="sm" variant="secondary" disabled={busy || project.scenes.length >= 12} onClick={onDuplicate}>
            <Copy className="size-4" />
          </IconButton>
          <IconButton label="Delete scene" size="sm" variant="secondary" disabled={busy || project.scenes.length <= 2} onClick={onDelete}>
            <Trash2 className="size-4 text-danger" />
          </IconButton>
        </div>
      </div>
      <Field label="Voiceover script" htmlFor="narration" hint="Changing the words clears this scene’s voiceover until you regenerate it.">
        <Textarea id="narration" lang={project.language} className={cn('min-h-20', am && 'am')} value={narration} maxLength={400} onChange={(e) => setNarration(e.target.value)} onBlur={() => narration !== scene.narration && onPatch({ narration })} />
      </Field>
      <Field label="On-screen caption" htmlFor="caption">
        <Textarea id="caption" lang={project.language} rows={2} className={cn('min-h-0', am && 'am')} value={caption} maxLength={160} onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== scene.caption && onPatch({ caption })} />
      </Field>
      <Slider label="Duration" value={duration} min={1500} max={20000} step={100} onChange={setDuration} format={(v) => formatDuration(v)} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Camera" htmlFor="motion">
          <Select id="motion" value={scene.motion} onChange={(e) => onPatch({ motion: e.target.value as Scene['motion'] })}>
            {MOTIONS.map((m) => (
              <option key={m} value={m}>
                {MOTION_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Transition in" htmlFor="transition">
          <Select id="transition" value={scene.transition} disabled={index === 0} onChange={(e) => onPatch({ transition: e.target.value as Scene['transition'] })}>
            {TRANSITIONS.map((t) => (
              <option key={t} value={t}>
                {TRANSITION_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="space-y-3 rounded-2xl bg-chalk p-3.5">
        <Field label="Visual description" htmlFor="vprompt" hint="Used when you regenerate this scene’s illustration.">
          <Textarea id="vprompt" rows={3} className="min-h-0" value={prompt} maxLength={600} onChange={(e) => setPrompt(e.target.value)} onBlur={() => prompt !== scene.visualPrompt && onPatch({ visualPrompt: prompt })} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={<Wand2 className="size-4" />} disabled={busy} onClick={() => onRegenerate('image')}>
            {scene.image ? 'Redraw' : 'Draw'} · 3 cr
          </Button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && onReplace(e.target.files[0])} />
          <Button size="sm" variant="secondary" icon={<ImageUp className="size-4" />} disabled={busy} onClick={() => file.current?.click()}>
            Use my image
          </Button>
        </div>
      </div>
      {project.settings.voiceEnabled && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-chalk p-3.5">
          <Mic className="size-4 text-ink-3" />
          <span className="flex-1 text-[13px] font-semibold text-ink-2">{scene.voice ? `Voiceover · ${formatDuration(scene.voice.durationMs ?? 0)}` : 'No voiceover yet'}</span>
          {scene.voice && (
            <Button size="sm" variant="ghost" icon={<Play className="size-4" />} onClick={() => void new Audio(scene.voice!.url).play()}>
              Play
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} disabled={busy || !scene.narration.trim()} onClick={() => onRegenerate('voice')}>
            {scene.voice ? 'Re-record' : 'Record'} · 1 cr
          </Button>
        </div>
      )}
    </div>
  );
}

function ProjectSettings({ project, onChange, premiumVoices, canRemoveWatermark }: { project: VideoProjectDto; onChange: (s: Partial<VideoSettings>) => void; premiumVoices: boolean; canRemoveWatermark: boolean }) {
  const s = project.settings;
  const [musicPreview, setMusicPreview] = useState<HTMLAudioElement | null>(null);
  useEffect(() => () => musicPreview?.pause(), [musicPreview]);
  const voices = VOICE_IDS.filter((v) => VOICES[v].language === project.language);
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Mic className="size-4" /> Voice
        </h3>
        <Switch label="Voiceover" checked={s.voiceEnabled} onCheckedChange={(v) => onChange({ voiceEnabled: v })} />
        <Field label="Narrator" htmlFor="voice" hint="Changing the narrator clears existing voiceovers.">
          <Select id="voice" value={s.voiceId} onChange={(e) => onChange({ voiceId: e.target.value })} disabled={!s.voiceEnabled}>
            {voices.map((v) => (
              <option key={v} value={v} disabled={VOICES[v].premium && !premiumVoices}>
                {VOICES[v].label}
                {VOICES[v].premium ? (premiumVoices ? ' · Pro' : ' · Creator Pro only') : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Slider label="Voice volume" value={s.voiceVolume} min={0} max={1.5} step={0.05} onChange={(v) => onChange({ voiceVolume: v })} format={(v) => `${Math.round(v * 100)}%`} />
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Music className="size-4" /> Music
        </h3>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Track" htmlFor="music">
              <Select id="music" value={s.musicTrack} onChange={(e) => onChange({ musicTrack: e.target.value })}>
                {MUSIC_TRACK_KEYS.map((m) => (
                  <option key={m} value={m}>
                    {MUSIC_TRACKS[m].label} — {MUSIC_TRACKS[m].mood}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <IconButton
            label={musicPreview ? 'Stop preview' : 'Preview track'}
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
        <Slider label="Music volume" value={s.musicVolume} min={0} max={1} step={0.02} onChange={(v) => onChange({ musicVolume: v })} format={(v) => `${Math.round(v * 100)}%`} />
        <p className="text-[11.5px] text-ink-4">Original tracks made for Rivalry. Music ducks automatically under the voice.</p>
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">Captions</h3>
        <Switch label="Burn in captions" checked={s.captionsEnabled} onCheckedChange={(v) => onChange({ captionsEnabled: v })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Font" htmlFor="cfont">
            <Select id="cfont" value={s.captionFont} onChange={(e) => onChange({ captionFont: e.target.value })}>
              {CAPTION_FONT_KEYS.map((f) => (
                <option key={f} value={f}>
                  {CAPTION_FONTS[f].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Position" htmlFor="cpos">
            <Select id="cpos" value={s.captionPosition} onChange={(e) => onChange({ captionPosition: e.target.value as VideoSettings['captionPosition'] })}>
              {CAPTION_POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {p[0]!.toUpperCase() + p.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Slider label="Caption size" value={s.captionSize} min={36} max={120} step={2} onChange={(v) => onChange({ captionSize: v })} />
        <div className="grid grid-cols-2 gap-3">
          <label className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[13px] font-semibold text-ink-2 ring-1 ring-line">
            Text
            <input type="color" value={s.captionColor} onChange={(e) => onChange({ captionColor: e.target.value.toUpperCase() })} className="size-7 cursor-pointer rounded" aria-label="Caption colour" />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[13px] font-semibold text-ink-2 ring-1 ring-line">
            Highlight
            <input type="color" value={s.captionHighlight} onChange={(e) => onChange({ captionHighlight: e.target.value.toUpperCase() })} className="size-7 cursor-pointer rounded" aria-label="Highlight colour" />
          </label>
        </div>
      </section>
      <section className="space-y-3 border-t border-line pt-4">
        <h3 className="text-[14px] font-bold text-ink">Look</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Shape" htmlFor="aspect">
            <Select id="aspect" value={s.aspectRatio} onChange={(e) => onChange({ aspectRatio: e.target.value })}>
              {ASPECT_RATIO_KEYS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Illustration style" htmlFor="style">
            <Select id="style" value={s.visualStyle} onChange={(e) => onChange({ visualStyle: e.target.value })}>
              {VISUAL_STYLE_KEYS.map((v) => (
                <option key={v} value={v}>
                  {VISUAL_STYLES[v].label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Switch label="Watermark" description={canRemoveWatermark ? undefined : 'Creator plan removes it'} checked={s.watermark || !canRemoveWatermark} disabled={!canRemoveWatermark} onCheckedChange={(v) => onChange({ watermark: v })} />
      </section>
    </div>
  );
}

/* -------------------------------------------------------------- page */

export default function VideoEditor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useMe();
  const [selected, setSelected] = useState(0);
  const [tab, setTab] = useState<'scene' | 'project'>('scene');
  const [jobId, setJobId] = useState<string | null>(null);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const key = ['video', id];
  const q = useQuery({ queryKey: key, queryFn: () => api<VideoProjectDto>(`/video/projects/${id}`) });
  const estimate = useQuery({ queryKey: ['video-estimate', id, q.data?.updatedAt, q.data?.scenes.length], queryFn: () => api<{ missingImages: number; missingVoices: number; assetCredits: number; renderCredits: number; totalCredits: number; balance: number; durationMs: number }>(`/video/projects/${id}/estimate`), enabled: !!q.data });

  useEffect(() => {
    if (q.data?.activeJob && !jobId) setJobId(q.data.activeJob.id);
  }, [q.data?.activeJob, jobId]);
  const job = useJob<JobDto>(jobId, (j) => {
    setJobId(null);
    qc.invalidateQueries({ queryKey: key });
    me.refetch();
    if (j.status === 'FAILED') toast({ tone: 'error', title: 'Generation failed', description: j.error ?? 'Credits were refunded.' });
    else if (j.status === 'SUCCEEDED') toast({ tone: 'success', title: j.message ?? 'Done' });
  });

  const onError = (e: unknown) => {
    const upgrade = e instanceof ApiError && (e.code === 'insufficient_credits' || e.code === 'plan_limit');
    toast({ tone: 'error', title: 'That didn’t work', description: errorMessage(e), action: upgrade ? { label: 'Get credits', onClick: () => router.push('/billing') } : undefined });
  };
  const apply = (p: VideoProjectDto) => qc.setQueryData(key, p);
  const patchScene = useMutation({ mutationFn: ({ sceneId, patch }: { sceneId: string; patch: Partial<Scene> }) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'PATCH', body: patch }), onSuccess: apply, onError });
  const patchProject = useMutation({ mutationFn: (body: { title?: string; settings?: Partial<VideoSettings> }) => api<VideoProjectDto>(`/video/projects/${id}`, { method: 'PATCH', body }), onSuccess: apply, onError });
  const reorder = useMutation({ mutationFn: (sceneIds: string[]) => api<VideoProjectDto>(`/video/projects/${id}/scenes/reorder`, { method: 'POST', body: { sceneIds } }), onSuccess: apply, onError });
  const add = useMutation({ mutationFn: (afterSceneId: string | null) => api<VideoProjectDto>(`/video/projects/${id}/scenes`, { method: 'POST', body: { afterSceneId } }), onSuccess: (p) => { apply(p); setSelected(Math.min(p.scenes.length - 1, selected + 1)); }, onError });
  const dup = useMutation({ mutationFn: (sceneId: string) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}/duplicate`, { method: 'POST' }), onSuccess: apply, onError });
  const del = useMutation({ mutationFn: (sceneId: string) => api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'DELETE' }), onSuccess: (p) => { apply(p); setSelected((s) => Math.min(s, p.scenes.length - 1)); }, onError });
  const regen = useMutation({ mutationFn: ({ sceneId, what }: { sceneId: string; what: 'image' | 'voice' }) => api<JobDto>(`/video/projects/${id}/scenes/${sceneId}/regenerate`, { method: 'POST', body: { what }, idempotencyKey: newKey() }), onSuccess: (j) => { setJobId(j.id); me.refetch(); }, onError });
  const replace = useMutation({
    mutationFn: async ({ sceneId, file }: { sceneId: string; file: File }) => {
      const ref = await upload<MediaRef>('/media/upload?purpose=scene', file);
      return api<VideoProjectDto>(`/video/projects/${id}/scenes/${sceneId}`, { method: 'PATCH', body: { imageAssetId: ref.id } });
    },
    onSuccess: apply,
    onError,
  });
  const assets = useMutation({ mutationFn: () => api<JobDto>(`/video/projects/${id}/assets`, { method: 'POST', idempotencyKey: newKey() }), onSuccess: (j) => { setJobId(j.id); me.refetch(); }, onError });
  const rewrite = useMutation({ mutationFn: () => api<JobDto>(`/video/projects/${id}/storyboard`, { method: 'POST', idempotencyKey: newKey() }), onSuccess: (j) => { setRewriteOpen(false); setJobId(j.id); setSelected(0); me.refetch(); qc.invalidateQueries({ queryKey: key }); }, onError });
  const render = useMutation({ mutationFn: () => api<RenderJobDto>(`/video/projects/${id}/render`, { method: 'POST', idempotencyKey: newKey() }), onSuccess: (r) => { me.refetch(); router.push(`/studio/video/${id}/render/${r.id}`); }, onError });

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
          <Link href="/creations" className="text-[13px] font-semibold text-ink-3 hover:text-ink">
            ← My creations
          </Link>
          <input
            defaultValue={project.title}
            key={project.title}
            aria-label="Video title"
            maxLength={120}
            onBlur={(e) => e.target.value.trim() && e.target.value !== project.title && patchProject.mutate({ title: e.target.value.trim() })}
            className={cn('display display-normal mt-1 block w-full bg-transparent text-[30px] text-ink outline-none decoration-lime decoration-4 focus:underline', project.language === 'am' && 'am font-bold')}
          />
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone="ink">{project.durationSec}s target</Badge>
            <Badge>{project.settings.aspectRatio}</Badge>
            <Badge>{project.language === 'am' ? 'Amharic' : 'English'}</Badge>
            <Badge tone={project.isFictional ? 'neutral' : 'sky'}>{project.isFictional ? 'Fiction' : 'Uses match facts'}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" />} disabled={busy} onClick={() => setRewriteOpen(true)}>
            Rewrite script
          </Button>
          {estimate.data && (estimate.data.missingImages > 0 || estimate.data.missingVoices > 0) && (
            <Button variant="secondary" icon={<Wand2 className="size-4" />} loading={assets.isPending} disabled={busy} onClick={() => assets.mutate()}>
              Visuals & voice · {estimate.data.assetCredits} cr
            </Button>
          )}
          <Button variant="accent" icon={<Clapperboard className="size-4" />} loading={render.isPending} disabled={busy || project.scenes.length < 2} onClick={() => render.mutate()}>
            Render{estimate.data ? ` · ${estimate.data.totalCredits} cr` : ''}
          </Button>
        </div>
      </div>

      {(busy || job) && (
        <Card className="flex items-center gap-4 p-4" aria-live="polite">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-lime">
            <Wand2 className="size-5 animate-pulse-soft text-ink" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold text-ink">{job?.message ?? 'Working on it…'}</div>
            <ProgressBar value={Math.max(5, job?.progress ?? 5)} label="Render progress" className="mt-2" />
          </div>
          {jobId && (
            <Button size="sm" variant="ghost" onClick={() => api(`/jobs/${jobId}/cancel`, { method: 'POST' }).then(() => toast({ tone: 'info', title: 'Stopping…', description: 'Anything not generated is refunded.' }))}>
              Cancel
            </Button>
          )}
        </Card>
      )}
      {project.status === 'FAILED' && !busy && (
        <Card className="flex flex-wrap items-center justify-between gap-3 bg-danger-50 p-4 ring-danger/30">
          <p className="text-[14px] font-semibold text-danger">The script couldn’t be written. Credits were refunded.</p>
          <Button size="sm" variant="danger" onClick={() => rewrite.mutate()} loading={rewrite.isPending}>
            Try again
          </Button>
        </Card>
      )}

      {project.latestRender?.status === 'SUCCEEDED' && project.latestRender.output && (
        <Card className="flex flex-wrap items-center gap-3 p-3 pr-4">
          <Badge tone="lime">Rendered</Badge>
          <span className="flex-1 text-[13.5px] text-ink-2">Your last render is ready. Edits apply to the next render.</span>
          <ButtonLink href={`/studio/video/${id}/render/${project.latestRender.id}`} size="sm" variant="secondary">
            Watch & share
          </ButtonLink>
        </Card>
      )}

      {project.scenes.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="font-semibold text-ink">{busy ? 'Your storyboard is being written…' : 'No scenes yet.'}</p>
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0 space-y-4">
            <Animatic project={project} selected={Math.min(selected, project.scenes.length - 1)} onSelect={setSelected} />
            <Timeline project={project} selected={selected} onSelect={setSelected} onReorder={(ids) => reorder.mutate(ids)} onAdd={() => add.mutate(scene?.id ?? null)} busy={busy} />
            {estimate.data && (
              <p className="text-[12.5px] text-ink-3">
                Cut length {formatDuration(estimate.data.durationMs)} · {estimate.data.missingImages} visuals and {estimate.data.missingVoices} voiceovers still to make · render total {estimate.data.totalCredits} credits · you have {estimate.data.balance}
              </p>
            )}
          </div>
          <Card className="p-4 sm:p-5">
            <div className="mb-4 flex gap-1 rounded-full bg-ink/[0.06] p-1" role="tablist">
              {(['scene', 'project'] as const).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)} className={cn('flex-1 rounded-full py-2 text-[13px] font-bold transition', tab === t ? 'bg-paper text-ink shadow-[var(--shadow-card)]' : 'text-ink-3')}>
                  {t === 'scene' ? 'Scene' : 'Voice, music & captions'}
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
                onReplace={(file) => replace.mutate({ sceneId: scene.id, file })}
              />
            ) : (
              <ProjectSettings project={project} onChange={(settings) => patchProject.mutate({ settings })} premiumVoices={plan === 'creator_pro' || plan === 'community'} canRemoveWatermark={plan !== 'free'} />
            )}
          </Card>
        </div>
      )}

      <Dialog
        open={rewriteOpen}
        onOpenChange={setRewriteOpen}
        title="Rewrite the script?"
        description="The AI writes a fresh script and storyboard from your original idea. Current scenes and their visuals will be replaced."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRewriteOpen(false)}>
              Keep current
            </Button>
            <Button variant="primary" loading={rewrite.isPending} onClick={() => rewrite.mutate()}>
              Rewrite · 2 credits
            </Button>
          </>
        }
      />
    </div>
  );
}
