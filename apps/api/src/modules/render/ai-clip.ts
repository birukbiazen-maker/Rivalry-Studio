import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { aiBadgeSvg } from '@rivalry/shared';
import { runFfmpeg } from '../media/ffmpeg';
import { svgToPng } from '../media/raster';

/** Fills W×H with the picture, cropping what overflows (as the video's other scenes do). */
const cover = (W: number, H: number) => `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;

/** A clip's poster: a frame a third of the way in, at the video's frame size. */
export async function clipPosterPng(mp4: Buffer, seconds: number, W: number, H: number): Promise<Buffer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'clip-poster-'));
  try {
    const input = path.join(dir, 'clip.mp4');
    const out = path.join(dir, 'poster.png');
    await writeFile(input, mp4);
    await runFfmpeg(['-ss', (seconds / 3).toFixed(2), '-i', input, '-frames:v', '1', '-vf', cover(W, H), out]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Makes an AI clip one of the video's scenes: fills the frame, runs exactly the scene's
 * length (its last frame holds if the clip is shorter), drops the clip's own sound (the
 * video has its voice-over, music and effects), and carries the AI VIDEO badge where the
 * animations carry theirs.
 */
export async function fitClip(opts: { input: string; out: string; W: number; H: number; durationMs: number; fps: number; language: 'en' | 'am'; badgeBottom: number }) {
  const { W, H } = opts;
  const dur = (opts.durationMs / 1000).toFixed(3);
  const badge = `${opts.out}.badge.png`;
  await writeFile(badge, svgToPng(aiBadgeSvg(W, H, opts.language, opts.badgeBottom)));
  await runFfmpeg([
    '-i', opts.input,
    '-i', badge,
    '-filter_complex', `[0:v]${cover(W, H)},fps=${opts.fps},tpad=stop_mode=clone:stop_duration=${dur},trim=duration=${dur},setpts=PTS-STARTPTS[v];[v][1:v]overlay=0:0,format=yuv420p`,
    '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', opts.out,
  ], 300_000);
}
