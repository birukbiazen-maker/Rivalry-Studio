import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { type LookBrand, type SimFrameOptions, type SimPart, simPartAt, type SimScene, simFrameSvg } from '@sceneai/shared';
import { env } from '../../config/env';
import { svgToRgba } from '../media/raster';

export interface SimClipJob {
  /** One script, or a playlist of them (a moment's beats one after another, see simPlaylist). */
  scene?: SimScene;
  parts?: SimPart[];
  durationMs: number;
  /** The clip's size: the sticker's hole (matchday) or the whole frame (classic). */
  W: number;
  H: number;
  brand: LookBrand;
  seed: string;
  outPath: string;
  fps?: number;
  /** The creator's choices: their fan, their player's number and celebration, the banner, and the camera. */
  options?: SimFrameOptions;
}

/**
 * Draws a simulated scene frame by frame and streams the raw pixels to FFmpeg, which
 * encodes the clip. Drawing is synchronous CPU work: call it through `renderSimClip`,
 * which runs it on a worker thread.
 */
export async function encodeSimClip(job: SimClipJob) {
  const fps = job.fps ?? 30;
  const frames = Math.max(1, Math.round((job.durationMs / 1000) * fps));
  const ff = spawn(env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${job.W}x${job.H}`, '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', job.outPath], { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  ff.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
  const exited = new Promise<void>((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`simulation clip: ffmpeg exited ${code}: ${stderr.trim()}`))));
  });
  // A failed write (FFmpeg gone) surfaces through `exited`.
  ff.stdin.on('error', () => {});
  const closed = new Promise<void>((resolve) => ff.once('close', () => resolve()));
  try {
    for (let f = 0; f < frames && ff.exitCode === null; f++) {
      const { scene, t } = job.parts?.length ? simPartAt(job.parts, f / fps) : { scene: job.scene!, t: f / fps };
      if (!ff.stdin.write(svgToRgba(simFrameSvg(scene, t, job.W, job.H, job.brand, job.seed, job.options)))) {
        await Promise.race([new Promise<void>((resolve) => ff.stdin.once('drain', () => resolve())), closed]);
      }
    }
  } finally {
    ff.stdin.end();
  }
  await exited;
}

/** The compiled worker; absent when running from TypeScript sources (tests), which draw in-process. */
const WORKER_FILE = path.join(__dirname, 'sim-clip.worker.js');

/**
 * Renders a simulation clip on its own worker thread, so drawing never blocks the
 * render worker's event loop (queue heartbeats, progress, cancellation) and several
 * clips draw in parallel on separate cores.
 */
export function renderSimClip(job: SimClipJob): Promise<void> {
  if (!existsSync(WORKER_FILE)) return encodeSimClip(job);
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_FILE, { workerData: job });
    let settled = false;
    worker.once('message', (msg: { ok: true } | { ok: false; error: string }) => {
      settled = true;
      if (msg.ok) resolve();
      else reject(new Error(msg.error));
    });
    worker.once('error', (err) => {
      settled = true;
      reject(err);
    });
    worker.once('exit', (code) => {
      if (!settled) reject(new Error(`simulation clip worker exited ${code}`));
    });
  });
}
