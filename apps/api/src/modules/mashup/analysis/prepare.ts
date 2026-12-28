import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MIN_SOURCE_MS } from '@sceneai/shared';
import { env } from '../../../config/env';
import { ProviderError } from '../../ai/types';
import { runFfmpeg, runFfmpegLong } from '../../media/ffmpeg';

/**
 * The containers a video may come in, as ffprobe names them, and the demuxer that reads
 * each: MP4 and MOV, WebM (what browsers record), AVI. Nothing else is opened, above all
 * no playlists or lists of files, which could make FFmpeg read other things.
 */
const DEMUXERS: Record<string, string> = { 'mov,mp4,m4a,3gp,3g2,mj2': 'mov', 'matroska,webm': 'matroska', avi: 'avi' };
const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi';

/** The file itself is the problem: said to its owner, not tried again. */
export const unusable = (message: string, why = 'source unusable') => new ProviderError(why, 'mashup', false, message);

/** Frames a second and size of the small pictures the analysis looks at, and its sound's rate. */
export const SIGNAL = { fps: 5, width: 64, height: 36, rate: 16_000 } as const;
/** Long edge and short edge of a prepared video: Full HD, whichever way it is held. */
const LONG = 1920;
const SHORT = 1080;
/** How loud a prepared video's louder parts are (RMS, dB), so clips from different phones sit together. */
const TARGET_DB = -18;

interface Probe {
  demuxer: string;
  /** Null when the file doesn't say (browsers' own recordings). */
  durationMs: number | null;
  hasSound: boolean;
  /** Displayed size, turned the way it was filmed. */
  width: number;
  height: number;
  /** HDR footage (newer phones) is brought down to ordinary colours. */
  hdr: boolean;
  /** How its colours are to be read when the file doesn't say: as every player does, by its size. */
  matrix: 'bt709' | null;
}

function output(bin: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    p.stdout.on('data', (d: Buffer) => (stdout = (stdout + d.toString()).slice(-60_000)));
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout });
    });
  });
}

interface RawProbe {
  format?: { format_name?: string; duration?: string };
  streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; sample_aspect_ratio?: string; color_space?: string; color_transfer?: string; disposition?: { attached_pic?: number }; side_data_list?: { rotation?: number }[] }[];
}

/** What is in the file. Throws, in words for its owner, when it is not a video we can use. */
export async function probe(file: string): Promise<Probe> {
  const { code, stdout } = await output(env.FFPROBE_PATH, ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', FORMATS, '-show_format', '-show_streams', '-of', 'json', file], 60_000);
  let info: RawProbe = {};
  try {
    info = JSON.parse(stdout) as RawProbe;
  } catch {
    /* unreadable: refused below */
  }
  const demuxer = DEMUXERS[info.format?.format_name ?? ''];
  if (code !== 0 || !demuxer) throw unusable('We can’t read that file. Upload an MP4, MOV, WebM or AVI video.');
  const video = info.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!video?.width || !video.height) throw unusable('That file has no picture in it. Upload a video.');
  const turned = Math.abs(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  const [n, d] = (video.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const wide = video.width * (n && d ? n / d : 1);
  const seconds = Number(info.format?.duration);
  return {
    demuxer,
    durationMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null,
    hasSound: !!info.streams?.some((s) => s.codec_type === 'audio'),
    width: turned ? video.height : wide,
    height: turned ? wide : video.height,
    hdr: ['smpte2084', 'arib-std-b67'].includes(video.color_transfer ?? ''),
    matrix: ['unknown', undefined].includes(video.color_space) && Math.min(video.width, video.height) >= 720 ? 'bt709' : null,
  };
}

const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
/** The prepared size: never bigger than Full HD, never enlarged. */
export function preparedSize(w: number, h: number) {
  const k = Math.min(1, LONG / Math.max(w, h), SHORT / Math.min(w, h));
  return { width: even(w * k), height: even(h * k) };
}

export interface Prepared {
  file: string;
  width: number;
  height: number;
  durationMs: number;
  hasSound: boolean;
  /** Small RGB pictures, SIGNAL.fps a second, one after another. */
  frames: Buffer;
  /** Mono sound, SIGNAL.rate a second; empty when there is none. */
  sound: Int16Array;
}

/** Below this nobody can be heard, not even in a quiet room. */
const SILENT_DB = -55;
/** Whether a part of a video has any sound worth listening to. */
export const isHeard = (sound: Int16Array, part: { startMs: number; endMs: number }) => (loudnessDb(sound.subarray(Math.floor((part.startMs / 1000) * SIGNAL.rate), Math.ceil((part.endMs / 1000) * SIGNAL.rate))) ?? -Infinity) > SILENT_DB;

/** How loud the louder half of the sound is, in dB, by tenths of a second; null for silence. */
export function loudnessDb(sound: Int16Array, rate: number = SIGNAL.rate): number | null {
  const n = Math.round(rate / 10);
  const levels: number[] = [];
  for (let at = 0; at + n <= sound.length; at += n) {
    let sum = 0;
    for (let i = at; i < at + n; i++) sum += (sound[i]! / 32768) ** 2;
    levels.push(sum / n);
  }
  levels.sort((a, b) => b - a);
  const half = levels.slice(0, Math.max(1, Math.ceil(levels.length / 2)));
  const mean = half.reduce((a, b) => a + b, 0) / half.length;
  return mean > 1e-9 ? 10 * Math.log10(mean) : null;
}

/**
 * Makes one ordinary video of whatever came in: MP4 at a steady 30 frames a second, no
 * bigger than Full HD, upright, with a picture to start from every second (so cutting
 * anywhere is quick), its colours stored the way HD video stores them and its sound at the
 * same loudness as every other source's, and nothing else from the original (no location,
 * no device). Also what the analysis measures.
 */
export async function prepareVideo(input: string, dir: string, opts: { maxMs: number; tooLong: string; onProgress?: (fraction: number) => void; stop?: () => Promise<boolean> }): Promise<Prepared> {
  const p = await probe(input);
  if (p.durationMs && p.durationMs > opts.maxMs + 1000) throw unusable(opts.tooLong, 'too long');
  if (p.durationMs && p.durationMs < MIN_SOURCE_MS) throw unusable('That video is shorter than a second. Add a longer one.', 'too short');
  const { width, height } = preparedSize(p.width, p.height);
  const at = (name: string) => path.join(dir, name);
  // HDR footage has its ordinary white at 203 nits (ITU-R BT.2408): that stays white, and only what shines brighter is pressed together.
  const colours = p.hdr ? 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:param=0.7:desat=0,zscale=t=bt709:m=bt709:r=tv,' : '';
  const read = ['-protocol_whitelist', 'file', '-f', p.demuxer, '-i', input];
  // One second over the limit is read, so a file that didn't say how long it is can be refused.
  const length = ['-t', ((opts.maxMs + 1500) / 1000).toFixed(1)];
  try {
    await runFfmpegLong(
      [
        ...read,
        '-filter_complex',
        `[0:v:0]${colours}scale=${width}:${height}:flags=bicubic${p.matrix && !p.hdr ? `:in_color_matrix=${p.matrix}` : ''}:out_color_matrix=bt709:out_range=tv,setsar=1,fps=30:start_time=0,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv,split=2[v][s];[s]fps=${SIGNAL.fps},scale=${SIGNAL.width}:${SIGNAL.height}:flags=area,format=rgb24[small]`,
        '-map', '[v]', ...length, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-g', '30', '-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-map_chapters', '-1', at('picture.mp4'),
        '-map', '[small]', ...length, '-f', 'rawvideo', at('small.rgb'),
        ...(p.hasSound
          ? [
              '-map', '0:a:0', ...length, '-af', 'aresample=44100:async=1:first_pts=0', '-ac', '2', '-c:a', 'flac', '-map_metadata', '-1', at('sound.flac'),
              '-map', '0:a:0', ...length, '-af', `aresample=${SIGNAL.rate}:async=1:first_pts=0`, '-ac', '1', '-f', 's16le', '-c:a', 'pcm_s16le', at('sound.raw'),
            ]
          : []),
      ],
      { timeoutMs: Math.max(5 * 60_000, opts.maxMs * 3), onTime: (ms) => opts.onProgress?.(Math.min(1, ms / Math.min(opts.maxMs, p.durationMs ?? opts.maxMs))), stop: opts.stop },
    );
  } catch (err) {
    // The file opened but couldn't be read to the end of: broken, or in a format this FFmpeg doesn't know.
    if (err instanceof Error && err.message.startsWith('ffmpeg exited') && !/No space left|Cannot allocate/.test(err.message)) throw unusable('We could not read that video all the way through. Save it again as MP4 and upload that.', err.message);
    throw err;
  }
  const bytes = p.hasSound ? await readFile(at('sound.raw')) : Buffer.alloc(0);
  const sound = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length - (bytes.length % 2)));
  const db = loudnessDb(sound);
  const hasSound = db !== null;
  if (hasSound) {
    const gain = Math.min(12, Math.max(-12, TARGET_DB - db));
    await runFfmpeg(['-nostdin', '-i', at('picture.mp4'), '-i', at('sound.flac'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `volume=${gain.toFixed(1)}dB,alimiter=limit=0.95:level=disabled`, '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart', at('prepared.mp4')], 5 * 60_000);
  } else await runFfmpeg(['-nostdin', '-i', at('picture.mp4'), '-c', 'copy', '-movflags', '+faststart', at('prepared.mp4')], 5 * 60_000);
  const picture = await output(env.FFPROBE_PATH, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', at('prepared.mp4')], 60_000);
  const durationMs = Math.round(Number.parseFloat(picture.stdout) * 1000);
  if (!Number.isFinite(durationMs)) throw unusable('We could not read that video all the way through. Save it again as MP4 and upload that.', 'no duration after preparing');
  if (durationMs < MIN_SOURCE_MS) throw unusable('That video is shorter than a second. Add a longer one.', 'too short');
  if (durationMs > opts.maxMs + 1000) throw unusable(opts.tooLong, 'too long');
  return { file: at('prepared.mp4'), width, height, durationMs, hasSound, frames: await readFile(at('small.rgb')), sound };
}

/** One picture from a prepared video, no wider or taller than `edge`. */
export async function stillAt(video: string, ms: number, edge: number, out: string) {
  await runFfmpeg(['-nostdin', '-ss', (Math.max(0, ms) / 1000).toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=w='min(${edge},iw)':h='min(${edge},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:out_color_matrix=bt601`, '-q:v', '4', out], 30_000);
}

/** The sound of a prepared video, or of a part of it, small enough to send for writing down. */
export async function speechMp3(video: string, out: string, part?: { startMs: number; endMs: number }) {
  const cut = part ? ['-ss', (part.startMs / 1000).toFixed(3), '-t', ((part.endMs - part.startMs) / 1000).toFixed(3)] : [];
  await runFfmpeg(['-nostdin', ...cut, '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '32k', out], 5 * 60_000);
  return readFile(out);
}
