import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cutClip } from '../src/modules/mashup/compose';
import { streams } from './mashup-measure';

/** How bright the picture is at a place (in shares of the frame), at a time. */
function brightness(file: string, at: number, x: number, y: number) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(3), '-i', file, '-frames:v', '1', '-vf', `crop=16:16:${Math.round((640 * x) / 2) * 2 - 8}:${Math.round((360 * y) / 2) * 2 - 8},scale=1:1:flags=area,format=gray`, '-f', 'rawvideo', '-']);
  return out[0]!;
}

describe('cutting a clip', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-cuts-'));
    // Two white marks on black: one in the very middle, one three quarters across.
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=30:d=4', '-vf', 'drawbox=x=304:y=164:w=32:h=32:color=white:t=fill,drawbox=x=464:y=164:w=32:h=32:color=white:t=fill', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', `${dir}/marks.mp4`]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const cut = async (effect: 'none' | 'zoom' | 'freeze', name: string) => {
    const out = path.join(dir, `${name}.mp4`);
    await cutClip({ source: `${dir}/marks.mp4`, hasSound: false, clip: { fromMs: 500, durationMs: 3000, speed: 1, effect, volume: 1, fit: 'fill' }, W: 640, H: 360, out, sound: `${out}.wav` });
    return out;
  };

  it('zooms into the middle of the picture, by as much as the preview does', async () => {
    const file = await cut('zoom', 'zoom');
    expect(streams(file)).toMatchObject({ width: 640, height: 360 });
    // It starts as it is…
    expect(brightness(file, 0.03, 0.5, 0.5)).toBeGreaterThan(200);
    expect(brightness(file, 0.03, 0.75, 0.5)).toBeGreaterThan(200);
    // …and ends 1.3 times as big: the middle hasn't moved, and what was a quarter away is 0.325 away.
    expect(brightness(file, 2.9, 0.5, 0.5)).toBeGreaterThan(200);
    expect(brightness(file, 2.9, 0.825, 0.5)).toBeGreaterThan(200);
    expect(brightness(file, 2.9, 0.75, 0.5)).toBeLessThan(40);
  });

  it('leaves the picture alone without one', async () => {
    const file = await cut('none', 'plain');
    for (const at of [0.03, 2.9]) expect(brightness(file, at, 0.75, 0.5)).toBeGreaterThan(200);
  });
});
