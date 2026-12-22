import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { VideoSettings } from '@rivalry/shared';
import { env, paths } from '../../config/env';
import { type CaptionCue, buildAss } from './ass';
import { type LookBrand, buildMatchdayAss } from './look';

export interface RenderScene {
  imagePath: string;
  voicePath: string | null;
  voiceDurationMs: number | null;
  durationMs: number;
  motion: string;
  transition: string;
  caption: string;
}

export interface RenderPlan {
  scenes: RenderScene[];
  settings: VideoSettings;
  width: number;
  height: number;
  musicPath: string | null;
  workDir: string;
  outPath: string;
  watermark: boolean;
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
  // Inputs: one still per scene.
  scenes.forEach((sc) => args.push('-i', sc.imagePath));
  let inputIdx = scenes.length;
  const voiceInputs: { idx: number; startMs: number; tempo: number; maxMs: number }[] = [];
  if (s.voiceEnabled) {
    scenes.forEach((sc, i) => {
      if (sc.voicePath) {
        args.push('-i', sc.voicePath);
        const startMs = entries[i]!.startMs + (i === 0 ? 150 : entries[i]!.transitionMs);
        // Keep each line inside its scene: speed up long lines (max 1.5x), then trim with a fade.
        const available = Math.max(800, entries[i]!.endMs - startMs - 200);
        const tempo = sc.voiceDurationMs && sc.voiceDurationMs > available ? Math.min(1.5, sc.voiceDurationMs / available) : 1;
        voiceInputs.push({ idx: inputIdx++, startMs, tempo, maxMs: available });
      }
    });
  }
  let musicIdx: number | null = null;
  if (plan.musicPath) {
    args.push('-stream_loop', '-1', '-i', plan.musicPath);
    musicIdx = inputIdx++;
  }

  // Video: per-scene motion, then an xfade chain.
  const matchday = s.look === 'matchday';
  // The matchday poster moves gently so the sticker stays whole; its slash wipe covers a plain fade.
  const zoom = matchday ? 1.06 : 1.18;
  const upW = Math.round((W * 1.5) / 2) * 2;
  const upH = Math.round((H * 1.5) / 2) * 2;
  scenes.forEach((sc, i) => {
    const frames = Math.max(1, Math.round((sc.durationMs / 1000) * FPS));
    filters.push(`[${i}:v]scale=${upW}:${upH}:force_original_aspect_ratio=increase,crop=${upW}:${upH},setsar=1,${motionFilter(sc.motion, frames, W, H, zoom)},format=yuv420p,setpts=PTS-STARTPTS[v${i}]`);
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
  if (voiceLabels.length) filters.push(`${voiceLabels.join('')}amix=inputs=${voiceLabels.length}:normalize=0:dropout_transition=0,apad[vox]`);
  if (musicIdx !== null) {
    filters.push(`[${musicIdx}:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${totalSec},volume=${s.musicVolume.toFixed(2)},afade=t=out:st=${Math.max(0, totalMs / 1000 - 1.5).toFixed(3)}:d=1.5[mus]`);
  }
  if (voiceLabels.length && musicIdx !== null) {
    filters.push('[vox]asplit=2[vox1][vox2]');
    filters.push('[mus][vox1]sidechaincompress=threshold=0.04:ratio=6:attack=15:release=350[duck]');
    filters.push(`[duck][vox2]amix=inputs=2:normalize=0:duration=first,atrim=0:${totalSec}[aout]`);
  } else if (voiceLabels.length) {
    filters.push(`[vox]atrim=0:${totalSec}[aout]`);
  } else if (musicIdx !== null) {
    filters.push('[mus]anull[aout]');
  } else {
    filters.push(`anullsrc=r=44100:cl=stereo,atrim=0:${totalSec}[aout]`);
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

export function captionCues(scenes: Pick<RenderScene, 'durationMs' | 'transition' | 'caption'>[]): CaptionCue[] {
  const { entries } = layout(scenes);
  return scenes.map((sc, i) => ({
    startMs: entries[i]!.startMs + Math.round(entries[i]!.transitionMs / 2),
    endMs: entries[i]!.endMs - (i === scenes.length - 1 ? 0 : 120),
    text: sc.caption,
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
      ? buildMatchdayAss(cues, plan.settings, plan.width, plan.height, plan.watermark, plan.brand, layout(plan.scenes))
      : buildAss(cues, plan.settings, plan.width, plan.height, plan.watermark);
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
