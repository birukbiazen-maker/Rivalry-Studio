import { spawn } from 'node:child_process';
import { env } from '../../config/env';

/** Runs FFmpeg to completion (quiet, overwriting); rejects with its last words on failure or after `timeoutMs`. */
export function runFfmpeg(args: string[], timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-1000)));
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${err.trim()}`));
    });
  });
}

export class FfmpegStopped extends Error {}

/**
 * Runs FFmpeg on something long: reports how far its output has got (ms) and asks, as it
 * goes, whether to stop. Rejects with FfmpegStopped when told to.
 */
export function runFfmpegLong(args: string[], opts: { timeoutMs: number; onTime?: (ms: number) => void; stop?: () => Promise<boolean> }): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    let stopped = false;
    let asking = false;
    p.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-2000)));
    p.stdout.on('data', (d: Buffer) => {
      const m = /out_time_(?:us|ms)=(\d+)/.exec(d.toString());
      if (m) opts.onTime?.(Number(m[1]) / 1000);
    });
    const timer = setTimeout(() => p.kill('SIGKILL'), opts.timeoutMs);
    const watch = setInterval(() => {
      if (!opts.stop || asking) return;
      asking = true;
      void opts
        .stop()
        .then((yes) => {
          if (yes) {
            stopped = true;
            p.kill('SIGKILL');
          }
        })
        .catch(() => undefined)
        .finally(() => (asking = false));
    }, 2000);
    const over = () => {
      clearTimeout(timer);
      clearInterval(watch);
    };
    p.on('error', (e) => {
      over();
      reject(e);
    });
    p.on('close', (code, signal) => {
      over();
      if (code === 0) resolve();
      else if (stopped) reject(new FfmpegStopped('stopped'));
      else reject(new Error(signal ? `ffmpeg killed (${signal})` : `ffmpeg exited ${code}: ${err.trim()}`));
    });
  });
}
