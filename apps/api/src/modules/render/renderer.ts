import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CaptionLook, Chant, SceneLine, Speaker, VideoLanguage, VideoSettings, VoiceSpeech } from '@sceneai/shared';
import { env, paths } from '../../config/env';
import { type CaptionCue, buildAss, type SaidCue } from './ass';
import { callFromMs, STICKER_MOTION_EXPR, stickerTilt } from '@sceneai/shared';
import { type LookBrand, buildMatchdayAss } from './look';

export interface RenderScene {
  /**
   * still: a picture, moved by the camera (classic look).
   * sticker: a matchday sticker (imagePath) popping and floating over `background`.
   * clip: a ready-made video of the scene (a simulation), used as it is.
   */
  kind?: 'still' | 'sticker' | 'clip';
  background?: string;
  /** Centre of the sticker in the frame (sticker scenes). */
  stickerCentre?: { x: number; y: number };
  /** A simulation playing through the sticker's hole, at this offset in the card (matchday). */
  stickerClip?: { path: string; x: number; y: number; cardW: number; cardH: number };
  imagePath: string;
  voicePath: string | null;
  voiceDurationMs: number | null;
  durationMs: number;
  motion: string;
  transition: string;
  caption: string;
  /** How a mashup clip's caption is written. */
  look?: CaptionLook;
  /** A kick of a shootout: its caption and voice-over wait this long, so they don't give it away (ms). */
  wordsFromMs?: number;
  /** A conversation: who says what, and how the voice-over sounds over time (the mouths follow it). */
  talk?: { lines: SceneLine[]; speech: VoiceSpeech | null; bubbles: boolean; braids: Speaker[] } | null;
  /** A fan chant. `own`: its voice-over is the creator's own recording (else it is made to the drum's beat); `words`: they light up on the screen. */
  chant?: { chant: Chant; own: boolean; speech: VoiceSpeech | null; words: boolean } | null;
}

export interface RenderPlan {
  scenes: RenderScene[];
  settings: VideoSettings;
  width: number;
  height: number;
  musicPath: string | null;
  /** Sound effects for the whole video (mono WAV), mixed with the music under the voice. */
  soundTrack?: string | null;
  /** The drum and claps of chants (mono WAV): not turned down under the crowd's voices, which keep to them. */
  beatTrack?: string | null;
  /** The own sound of a mashup's clips, already in place (stereo WAV): the music makes way for it, more gently than for a voice. */
  clipTrack?: string | null;
  /** What is said over a mashup's clips, already in place (stereo WAV), and its words for the subtitles. */
  sayTrack?: string | null;
  said?: SaidCue[];
  workDir: string;
  outPath: string;
  watermark: boolean;
  /** The video's language, when a voice-over is an AI copy of the creator's voice: the video says so. */
  aiVoice?: VideoLanguage | null;
  /** Colours and club names for the matchday look (from the video's club and rival). */
  brand?: LookBrand;
}

const FPS = 30;
const T_MS = 400;
const XFADE: Record<string, string> = { fade: 'fade', slide: 'slideleft', zoom: 'zoomin', wipe: 'wipeleft', cut: 'fade' };

/** Timeline with xfade overlaps (a cut is a one-frame crossfade). */
export function layout(scenes: Pick<RenderScene, 'durationMs' | 'transition'>[]) {
  const out: { startMs: number; endMs: number; transitionMs: number; offsetMs: number }[] = [];
  let length = 0;
  scenes.forEach((s, i) => {
    const t = i === 0 ? 0 : s.transition === 'cut' ? Math.round(1000 / FPS) : T_MS;
    const start = i === 0 ? 0 : length - t;
    out.push({ startMs: start, endMs: start + s.durationMs, transitionMs: t, offsetMs: start });
    length = start + s.durationMs;
  });
  return { entries: out, totalMs: length };
}

/**
 * Where a scene's voice-over plays: from `startMs` on the video's clock (`inSceneMs` on the
 * scene's own), at most `maxMs` long, `tempo` times its recorded speed. Each line is kept
 * inside its scene: long ones are sped up (max 1.5x), then cut with a fade. `words` is where
 * this scene's words and the next one's may start: a kick is called once the ball is there,
 * and the call may run on until the next.
 */
export function voicePlacement(entries: ReturnType<typeof layout>['entries'], i: number, voiceDurationMs: number | null, words: { from: number; next: number } = { from: 0, next: 0 }) {
  const e = entries[i]!;
  const base = i === 0 ? 150 : e.transitionMs;
  const next = words.from ? words.next : 0;
  const inSceneMs = words.from ? Math.max(base, callFromMs(words.from, voiceDurationMs ?? 0, e.endMs - e.startMs - 100, next)) : base;
  const startMs = e.startMs + inSceneMs;
  const maxMs = Math.max(800, e.endMs + next - startMs - (words.from ? 100 : 200));
  const tempo = voiceDurationMs && voiceDurationMs > maxMs ? Math.min(1.5, voiceDurationMs / maxMs) : 1;
  return { startMs, inSceneMs, maxMs, tempo };
}

/** The music stops for chants, which have their own beat: its volume over time, as an FFmpeg expression. */
export function musicLevel(scenes: Pick<RenderScene, 'durationMs' | 'transition' | 'chant'>[], volume: number) {
  const { entries } = layout(scenes);
  const quiet = scenes.flatMap((sc, i) => {
    if (!sc.chant) return [];
    const [from, to] = [entries[i]!.startMs / 1000, entries[i]!.endMs / 1000];
    // Out as the chant's scene comes in, back as it goes.
    return [`(${from ? `clip((${(from + 0.4).toFixed(2)}-t)/0.4,0,1)+` : ''}clip((t-${(to - 0.4).toFixed(2)})/0.4,0,1))`];
  });
  return quiet.length ? `'${volume.toFixed(2)}*${quiet.join('*')}':eval=frame` : volume.toFixed(2);
}

function motionFilter(motion: string, frames: number, w: number, h: number, z = 1.18) {
  const step = ((z - 1) / frames).toFixed(6);
  const center = `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`;
  switch (motion) {
    case 'zoom_out':
      return `zoompan=z='max(${z}-${step}*on,1)':${center}:d=${frames}:s=${w}x${h}:fps=${FPS}`;
    case 'pan_left':
      return `zoompan=z='${z}':x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${FPS}`;
    case 'pan_right':
      return `zoompan=z='${z}':x='(iw-iw/zoom)*on/${frames}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${FPS}`;
    case 'still':
      return `zoompan=z='1':d=${frames}:s=${w}x${h}:fps=${FPS}`;
    default:
      return `zoompan=z='min(1+${step}*on,${z})':${center}:d=${frames}:s=${w}x${h}:fps=${FPS}`;
  }
}

/** Escapes a path for use inside an FFmpeg filter argument. */
function filterPath(p: string) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export function buildFfmpegArgs(plan: RenderPlan, assPath: string) {
  const { scenes, settings: s, width: W, height: H } = plan;
  const { entries, totalMs } = layout(scenes);
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-progress', 'pipe:1', '-nostats'];
  const filters: string[] = [];
  // Inputs: per scene a still, a clip, or a sticker card (+ the clip playing through it).
  // Pictures are read once and repeated in the filter graph (shared frames, not decoded again).
  const sceneInput: number[] = [];
  let inputIdx = 0;
  scenes.forEach((sc) => {
    sceneInput.push(inputIdx);
    // A picture is one frame; at 30 fps so the frames repeated from it keep the video's rate.
    if (sc.kind === 'sticker') args.push('-framerate', String(FPS));
    args.push('-i', sc.imagePath);
    inputIdx += 1;
    if (sc.kind === 'sticker' && sc.stickerClip) {
      args.push('-i', sc.stickerClip.path);
      inputIdx += 1;
    }
  });
  // The club-split background, shared by every sticker scene.
  const backgrounds = [...new Set(scenes.filter((sc) => sc.kind === 'sticker' && sc.background).map((sc) => sc.background!))];
  const bgInput = new Map<string, number>();
  for (const bg of backgrounds) {
    args.push('-framerate', String(FPS), '-i', bg);
    bgInput.set(bg, inputIdx++);
  }
  const voiceInputs: { idx: number; startMs: number; tempo: number; maxMs: number }[] = [];
  if (s.voiceEnabled) {
    scenes.forEach((sc, i) => {
      if (sc.voicePath) {
        args.push('-i', sc.voicePath);
        const { startMs, tempo, maxMs } = voicePlacement(entries, i, sc.voiceDurationMs, { from: sc.wordsFromMs ?? 0, next: scenes[i + 1]?.wordsFromMs ?? 0 });
        voiceInputs.push({ idx: inputIdx++, startMs, tempo, maxMs });
      }
    });
  }
  let musicIdx: number | null = null;
  if (plan.musicPath) {
    args.push('-stream_loop', '-1', '-i', plan.musicPath);
    musicIdx = inputIdx++;
  }
  let sfxIdx: number | null = null;
  if (plan.soundTrack) {
    args.push('-i', plan.soundTrack);
    sfxIdx = inputIdx++;
  }
  let beatIdx: number | null = null;
  if (plan.beatTrack) {
    args.push('-i', plan.beatTrack);
    beatIdx = inputIdx++;
  }
  let sayIdx: number | null = null;
  if (plan.sayTrack) {
    args.push('-i', plan.sayTrack);
    sayIdx = inputIdx++;
  }
  let clipIdx: number | null = null;
  if (plan.clipTrack) {
    args.push('-i', plan.clipTrack);
    clipIdx = inputIdx++;
  }

  // Video: per-scene motion, then an xfade chain.
  const matchday = s.look === 'matchday';
  // The matchday poster moves gently so the sticker stays whole; its slash wipe covers a plain fade.
  const zoom = matchday ? 1.06 : 1.18;
  const upW = Math.round((W * 1.5) / 2) * 2;
  const upH = Math.round((H * 1.5) / 2) * 2;
  // Split each shared background into one copy per scene that uses it.
  for (const bg of backgrounds) {
    const users = scenes.map((sc, i) => (sc.kind === 'sticker' && sc.background === bg ? i : -1)).filter((i) => i >= 0);
    filters.push(`[${bgInput.get(bg)}:v]setsar=1,format=yuv420p,split=${users.length}${users.map((i) => `[bgsrc${i}]`).join('')}`);
  }
  /** Repeats a single picture for a scene's length (plus a little spare, trimmed later). */
  const hold = (frames: number) => `loop=loop=${frames + 6}:size=1:start=0,setpts=N/${FPS}/TB`;

  scenes.forEach((sc, i) => {
    const frames = Math.max(1, Math.round((sc.durationMs / 1000) * FPS));
    const k = sceneInput[i]!;
    const dur = (sc.durationMs / 1000).toFixed(3);
    if (sc.kind === 'clip') {
      // A simulation, already animated at the frame size.
      filters.push(`[${k}:v]setsar=1,fps=${FPS},format=yuv420p,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1,trim=duration=${dur}[v${i}]`);
    } else if (sc.kind === 'sticker' && sc.background) {
      // The sticker pops in, then floats over the club split (the same motion as the preview).
      // Its tilt is fixed per scene, so a picture card is rotated once, not every frame.
      const m = STICKER_MOTION_EXPR;
      const c = sc.stickerCentre ?? { x: W / 2, y: H / 2 };
      const short = Math.min(W, H);
      const a = (stickerTilt(i) * Math.PI) / 180;
      const [ca, sa] = [Math.cos(a).toFixed(6), Math.abs(Math.sin(a)).toFixed(6)];
      const rotate = `rotate=a=${a.toFixed(6)}:c=none:ow='2*ceil((iw*${ca}+ih*${sa})/2)':oh='2*ceil((iw*${sa}+ih*${ca})/2)'`;
      filters.push(`[bgsrc${i}]${hold(frames)}[bg${i}]`);
      if (sc.stickerClip) {
        // The animation plays through the card's hole: the clip, padded to the card, under the card.
        const cl = sc.stickerClip;
        filters.push(`[${k}:v]format=rgba,${hold(frames)}[cardsrc${i}]`);
        filters.push(`[${k + 1}:v]setsar=1,fps=${FPS},format=rgba,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1,pad=w=${cl.cardW}:h=${cl.cardH}:x=${cl.x}:y=${cl.y}:color=0x00000000[clip${i}]`);
        filters.push(`[clip${i}][cardsrc${i}]overlay=0:0:shortest=1,format=yuva420p,${rotate}[card${i}]`);
      } else {
        filters.push(`[${k}:v]format=yuva420p,${rotate},${hold(frames)}[card${i}]`);
      }
      filters.push(`[card${i}]scale=w='trunc(iw*(${m.scale})/2)*2':h='trunc(ih*(${m.scale})/2)*2':eval=frame[st${i}]`);
      filters.push(`[bg${i}][st${i}]overlay=x='${c.x.toFixed(1)}-w/2+(${m.dx})*${short}':y='${c.y.toFixed(1)}-h/2+(${m.dy})*${short}':eval=frame:format=yuv420:shortest=1,format=yuv420p,setpts=PTS-STARTPTS,trim=duration=${dur}[v${i}]`);
    } else {
      filters.push(`[${k}:v]scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},setsar=1,${motionFilter(sc.motion, frames, W, H, zoom)},format=yuv420p,setpts=PTS-STARTPTS[v${i}]`);
    }
  });
  let last = 'v0';
  for (let i = 1; i < scenes.length; i++) {
    const e = entries[i]!;
    const out = `x${i}`;
    filters.push(`[${last}][v${i}]xfade=transition=${matchday ? 'fade' : (XFADE[scenes[i]!.transition] ?? 'fade')}:duration=${(e.transitionMs / 1000).toFixed(3)}:offset=${(e.offsetMs / 1000).toFixed(3)}[${out}]`);
    last = out;
  }
  filters.push(`[${last}]subtitles=filename='${filterPath(assPath)}':fontsdir='${filterPath(paths.fonts)}'[vout]`);

  // Audio: voices placed on the timeline, music bed ducked under the voices.
  const totalSec = (totalMs / 1000).toFixed(3);
  const voiceLabels = voiceInputs.map((v, k) => {
    const tempo = v.tempo > 1.001 ? `atempo=${v.tempo.toFixed(3)},` : '';
    const cut = (v.maxMs / 1000).toFixed(3);
    filters.push(
      `[${v.idx}:a]aresample=44100,aformat=channel_layouts=stereo,${tempo}atrim=0:${cut},afade=t=out:st=${Math.max(0, v.maxMs / 1000 - 0.15).toFixed(3)}:d=0.15,volume=${s.voiceVolume.toFixed(2)},adelay=${v.startMs}|${v.startMs}[vo${k}]`,
    );
    return `[vo${k}]`;
  });
  if (sayIdx !== null) {
    filters.push(`[${sayIdx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${s.voiceVolume.toFixed(2)}[said]`);
    voiceLabels.push('[said]');
  }
  if (clipIdx !== null) {
    filters.push(`[${clipIdx}:a]aresample=44100,aformat=channel_layouts=stereo[own]`);
    voiceLabels.push('[own]');
  }
  if (voiceLabels.length) filters.push(`${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:normalize=0:dropout_transition=0,apad[vox]`);
  if (musicIdx !== null) {
    filters.push(`[${musicIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${totalSec},volume=${musicLevel(scenes, s.musicVolume)},afade=t=out:st=${Math.max(0, totalMs / 1000 - 1.5).toFixed(3)}:d=1.5[music]`);
  }
  // The bed under the voice: music and sound effects together.
  if (sfxIdx !== null) {
    filters.push(`[${sfxIdx}:a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:${totalSec},volume=${s.soundVolume.toFixed(2)}[sfx]`);
    filters.push(musicIdx !== null ? '[music][sfx]amix=inputs=2:normalize=0:duration=first[mus]' : '[sfx]anull[mus]');
  } else if (musicIdx !== null) {
    filters.push('[music]anull[mus]');
  }
  const bed = musicIdx !== null || sfxIdx !== null;
  const mixed = beatIdx === null ? 'aout' : 'amain';
  if (voiceLabels.length && bed) {
    filters.push('[vox]asplit=2[vox1][vox2]');
    filters.push(`[mus][vox1]sidechaincompress=${clipIdx !== null && !voiceInputs.length && sayIdx === null ? 'threshold=0.09:ratio=3:attack=30:release=500' : 'threshold=0.04:ratio=6:attack=15:release=350'}[duck]`);
    filters.push(`[duck][vox2]amix=inputs=2:normalize=0:duration=first,atrim=0:${totalSec}[${mixed}]`);
  } else if (voiceLabels.length) {
    filters.push(`[vox]atrim=0:${totalSec}[${mixed}]`);
  } else if (bed) {
    filters.push(`[mus]anull[${mixed}]`);
  } else {
    filters.push(`anullsrc=r=44100:cl=stereo,atrim=0:${totalSec}[${mixed}]`);
  }
  // The drum and claps on top, as loud under the shouting as between it; a limiter keeps the sum clean.
  if (beatIdx !== null) {
    filters.push(`[${beatIdx}:a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:${totalSec},volume=${s.soundVolume.toFixed(2)}[beat]`);
    filters.push('[amain][beat]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:level=disabled[aout]');
  }

  args.push(
    '-filter_complex', filters.join(';'),
    '-map', '[vout]', '-map', '[aout]',
    '-t', totalSec,
    '-r', String(FPS),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100',
    '-movflags', '+faststart',
    plan.outPath,
  );
  return { args, totalMs };
}

export function captionCues(scenes: Pick<RenderScene, 'durationMs' | 'transition' | 'caption' | 'wordsFromMs' | 'look'>[]): CaptionCue[] {
  const { entries } = layout(scenes);
  return scenes.map((sc, i) => ({
    startMs: entries[i]!.startMs + (sc.wordsFromMs || Math.round(entries[i]!.transitionMs / 2)),
    endMs: entries[i]!.endMs - (i === scenes.length - 1 ? 0 : 120),
    text: sc.caption,
    look: sc.look,
  }));
}

export interface RenderHandle {
  done: Promise<void>;
  kill: () => void;
}

/** Runs FFmpeg, reporting progress (0..1) parsed from `-progress pipe:1`. */
export async function render(plan: RenderPlan, onProgress: (fraction: number) => void): Promise<RenderHandle> {
  const assPath = path.join(plan.workDir, 'captions.ass');
  const cues = plan.settings.captionsEnabled ? captionCues(plan.scenes) : [];
  const script =
    plan.settings.look === 'matchday' && plan.brand
      ? buildMatchdayAss(cues, plan.settings, plan.width, plan.height, plan.watermark, plan.brand, layout(plan.scenes), !!plan.aiVoice, !plan.scenes.at(-1)?.talk && !plan.scenes.at(-1)?.chant)
      : buildAss(cues, plan.settings, plan.width, plan.height, plan.watermark, plan.aiVoice ?? null, plan.settings.captionsEnabled ? plan.said : []);
  await writeFile(assPath, script, 'utf8');
  const { args, totalMs } = buildFfmpegArgs(plan, assPath);
  const proc = spawn(env.FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
  proc.stdout.on('data', (d: Buffer) => {
    const m = /out_time_(?:us|ms)=(\d+)/.exec(d.toString());
    if (m) onProgress(Math.min(1, Number(m[1]) / 1000 / totalMs));
  });
  const done = new Promise<void>((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(signal ? `ffmpeg killed (${signal})` : `ffmpeg exited ${code}: ${stderr.trim().split('\n').slice(-6).join(' | ')}`));
    });
  });
  return { done, kill: () => proc.kill('SIGKILL') };
}

/** Grabs a poster frame for the video thumbnail. */
export function extractThumbnail(videoPath: string, outPath: string, atSec = 0.8): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(atSec), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=720:-2', outPath]);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`thumbnail exit ${code}`))));
  });
}
