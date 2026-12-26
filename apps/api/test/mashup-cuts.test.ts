import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cameraAt, computeTimeline, framing, hitAtMs, type Language, movingMs, ownLevelAt, PLAIN_CLIP, type Spot, type TimelineClip } from '@sceneai/shared';
import { cameraExpr } from '../src/modules/mashup/camera';
import { composeMashup, cutClip, joinClipSound } from '../src/modules/mashup/compose';
import { captionCues, layout } from '../src/modules/render/renderer';
import { streams } from './mashup-measure';

/** How bright the picture is at a place (in shares of the frame), at a time. */
function brightness(file: string, at: number, x: number, y: number) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(3), '-i', file, '-frames:v', '1', '-vf', `crop=16:16:${Math.round((640 * x) / 2) * 2 - 8}:${Math.round((360 * y) / 2) * 2 - 8},scale=1:1:flags=area,format=gray`, '-f', 'rawvideo', '-']);
  return out[0]!;
}

/** The strongest tone (Hz) in a stretch of a file's sound, and how loud it is (0 to 1). */
function tone(file: string, from: number, long: number) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', from.toFixed(3), '-t', long.toFixed(3), '-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
  const xs = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % 2)));
  let crossings = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i - 1]! < 0 !== xs[i]! < 0) crossings++;
  const rms = Math.sqrt(xs.reduce((n, x) => n + (x / 32768) ** 2, 0) / Math.max(1, xs.length));
  return { hz: (crossings / 2 / xs.length) * 8000, rms };
}
const clip = (over: Partial<TimelineClip> = {}): TimelineClip => ({ ...PLAIN_CLIP, id: 'c', sourceId: 's', momentId: null, fromMs: 500, durationMs: 3000, ...over });

describe('the camera', () => {
  /** FFmpeg's arithmetic, for its expressions. */
  const evaluate = (expr: string, on: number) =>
    Function('on', 'clip', 'gt', 'max', 'exp', 'sin', 'PI', `return ${expr}`)(on, (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)), (a: number, b: number) => (a > b ? 1 : 0), Math.max, Math.exp, Math.sin, Math.PI) as number;

  it('moves in the render exactly as in the preview, for every effect', () => {
    const spots: Spot[] = [{ x: 0.5, y: 0.5 }, { x: 0.12, y: 0.3 }, { x: 0.95, y: 0.9 }];
    for (const effect of ['zoom', 'punch', 'slowmo', 'shake', 'freeze'] as const)
      for (const spot of spots) {
        const c = clip({ effect, spot, durationMs: 3400 });
        const e = cameraExpr(c, spot)!;
        for (let on = 1; on <= 102; on += 1) {
          const want = cameraAt(c, ((on - 1) * 1000) / 30, spot);
          expect(evaluate(e.size, on)).toBeCloseTo(want.size, 3);
          expect(evaluate(e.left, on)).toBeCloseTo(want.left, 3);
          expect(evaluate(e.top, on)).toBeCloseTo(want.top, 3);
        }
      }
    // Nothing to move: no filter at all.
    expect(cameraExpr(clip(), spots[0]!)).toBeNull();
    expect(cameraExpr(clip({ effect: 'freeze' }), spots[0]!)).toBeNull();
  });
});

describe('cutting a clip', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-cuts-'));
    // Two white marks on black: one in the very middle, one three quarters across.
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=30:d=4', '-vf', 'drawbox=x=304:y=164:w=32:h=32:color=white:t=fill,drawbox=x=464:y=164:w=32:h=32:color=white:t=fill', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', `${dir}/marks.mp4`]);
    // White for the first 1.5 s and black after, with an even tone.
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=white:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100:duration=4', '-vf', "drawbox=t=fill:color=black:enable='gte(t,1.5)'", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', `${dir}/clock.mp4`]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const cut = async (name: string, over: Partial<TimelineClip> = {}, o: { source?: string; W?: number; H?: number; language?: Language } = {}) => {
    const out = path.join(dir, `${name}.mp4`);
    const source = { file: `${dir}/${o.source ?? 'marks'}.mp4`, width: 640, height: 360, hasSound: o.source === 'clock' };
    const sound = await cutClip({ source, clip: clip(over), language: o.language ?? 'en', W: o.W ?? 640, H: o.H ?? 360, out, sound: `${out}.wav` });
    return { file: out, sound };
  };

  it('zooms into the middle of the picture, by as much as the preview does', async () => {
    const { file } = await cut('zoom', { effect: 'zoom' });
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
    const { file } = await cut('plain');
    for (const at of [0.03, 2.9]) expect(brightness(file, at, 0.75, 0.5)).toBeGreaterThan(200);
  });

  it('zooms suddenly onto the spot, on the beat', async () => {
    const spot = { x: 0.75, y: 0.5 };
    const c = clip({ effect: 'punch', spot });
    const { file } = await cut('punch', c);
    const hit = hitAtMs(c) / 1000;
    expect(brightness(file, hit - 0.1, 0.75, 0.5)).toBeGreaterThan(200);
    // Right after it, the marked place is as near the middle as the picture's edge allows.
    const cam = cameraAt(c, movingMs(c), framing({ w: 640, h: 360 }, { w: 640, h: 360 }, 'fill', spot).spot);
    const now = (0.75 - cam.left) / cam.size;
    expect(now).toBeLessThan(0.72);
    expect(brightness(file, hit + 0.3, now, 0.5)).toBeGreaterThan(200);
    expect(brightness(file, hit + 0.3, 0.75 + 0.13, 0.5)).toBeLessThan(60);
  });

  it('cuts a tall frame out of a wide picture where the action is', async () => {
    const { file } = await cut('tall', { spot: { x: 0.75, y: 0.5 } }, { W: 202, H: 360 });
    expect(streams(file)).toMatchObject({ width: 202, height: 360 });
    const at = (x: number) => execFileSync('ffmpeg', ['-v', 'error', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', `crop=16:16:${x}:172,scale=1:1:flags=area,format=gray`, '-f', 'rawvideo', '-'])[0]!;
    expect(at(93)).toBeGreaterThan(200);
    expect(at(20)).toBeLessThan(40);
  });

  it('slows down on the way, in the picture and in the sound', async () => {
    // 3 s of clip: 1.35 s at full speed, then at 0.4.
    const c = clip({ effect: 'slowmo', fromMs: 0 });
    const { file, sound } = await cut('slow', c, { source: 'clock' });
    // The source turns black at 1.5 s: 0.15 s after the turn, which take 0.375 s now.
    expect(brightness(file, 1.6, 0.3, 0.3)).toBeGreaterThan(200);
    expect(brightness(file, 1.85, 0.3, 0.3)).toBeLessThan(40);
    expect(streams(file).seconds).toBeCloseTo(3, 1);
    expect(tone(sound!, 0.2, 1).hz).toBeCloseTo(880, -1.5);
    // Like a tape: the voice sinks with it.
    expect(tone(sound!, 1.7, 1).hz).toBeCloseTo(352, -1.5);
  });

  it('draws the mark on the picture as its effect comes, and the replay sign on the glass', async () => {
    const green = (file: string, at: number, x: number, y: number, w: number, h: number) => {
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(3), '-i', file, '-frames:v', '1', '-vf', `crop=${w}:${h}:${x}:${y},format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
      let n = 0;
      for (let i = 0; i < raw.length; i += 3) if (raw[i + 1]! > 180 && raw[i + 2]! < 140 && raw[i]! > 120) n++;
      return n;
    };
    const { file } = await cut('circle', { mark: 'circle', spot: { x: 0.25, y: 0.5 }, replay: true }, { language: 'am' });
    // Not at once, then around the spot and nowhere else.
    expect(green(file, 0.1, 80, 100, 160, 160)).toBe(0);
    expect(green(file, 1, 80, 100, 160, 160)).toBeGreaterThan(300);
    expect(green(file, 1, 340, 60, 280, 280)).toBe(0);
    expect(green(file, 0.1, 0, 0, 120, 50)).toBeGreaterThan(20);
  });

  it('keeps the colours of a clip that has a mark or a sign drawn on it', async () => {
    // Grass, stored the way every prepared video is.
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=0x2f8a3a:s=640x360:r=30:d=4', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv', '-c:v', 'libx264', '-preset', 'ultrafast', `${dir}/grass.mp4`]);
    const colour = (file: string, crop: string) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', '2', '-i', file, '-frames:v', '1', '-vf', `crop=${crop},scale=1:1:flags=area:in_color_matrix=bt709,format=rgb24`, '-f', 'rawvideo', '-'])];
    const off = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(x - b[i]!)));
    for (const fit of ['fill', 'fit'] as const) {
      for (const over of [{ mark: 'circle' }, { mark: 'arrow' }, { replay: true }, { mark: 'circle', replay: true, effect: 'slowmo' }] as const) {
        const { file } = await cut('drawn', { fit, ...over }, { source: 'grass', W: 480, H: 480 });
        const what = `${fit} ${JSON.stringify(over)}`;
        expect(streams(file).matrix, what).toBe('bt709');
        // The middle, which every mark leaves free.
        expect(off(colour(file, '20:20:230:230'), [47, 138, 58]), `${what}: ${colour(file, '20:20:230:230')}`).toBeLessThan(8);
      }
    }
    // And the drawing is as lime as the preview's: on the ring, right of the middle.
    const { file } = await cut('lime', { mark: 'circle' }, { source: 'grass', W: 1280, H: 1280 });
    const ring = colour(file, '6:6:859:637');
    expect(off(ring, [198, 244, 50]), `${ring}`).toBeLessThan(12);
  });

  it('turns a clip’s own sound down while somebody speaks, as the preview does', async () => {
    const { sound } = await cut('own', { fromMs: 0, durationMs: 4000 }, { source: 'clock' });
    const spoken = [{ fromMs: 1500, toMs: 2500 }];
    const out = path.join(dir, 'joined.wav');
    await joinClipSound([{ durationMs: 4000, transition: 'cut' }], [sound], out, spoken);
    const loud = tone(out, 0.5, 0.5).rms;
    for (const [at, long] of [[0.5, 0.5], [1.7, 0.5], [3, 0.5]] as const) expect(tone(out, at, long).rms / loud).toBeCloseTo(ownLevelAt((at + long / 2) * 1000, spoken), 1);
    expect(tone(out, 1.7, 0.5).rms / loud).toBeLessThan(0.4);
  });

  it('starts every clip when the preview does, however many straight cuts there are', async () => {
    const source = { file: `${dir}/clock.mp4`, width: 640, height: 360, hasSound: true };
    const clips = (['cut', 'cut', 'fade', 'cut', 'cut'] as const).map((transition, i) => clip({ id: `${i}`, durationMs: 1000 + 130 * i, fromMs: 100 * i, transition, caption: `Clip ${i}` }));
    const { scenes, clipTrack } = await composeMashup({ clips, sources: new Map([['s', source]]), lines: clips.map(() => null), language: 'en', W: 320, H: 180, dir, soundEffects: false });
    const [made, shown] = [layout(scenes), computeTimeline(clips)];
    expect(made.totalMs).toBe(shown.totalMs);
    expect(made.entries.map((e) => e.startMs)).toEqual(shown.entries.map((e) => e.startMs));
    // The picture and the sound reach over the cut by that one frame.
    const seconds = (file: string) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
    scenes.forEach((s) => expect(seconds(s.imagePath) * 1000).toBeGreaterThan(s.durationMs - 34));
    expect(seconds(clipTrack!) * 1000).toBeCloseTo(shown.totalMs, -1);
    expect(tone(clipTrack!, 0.9, 0.2).rms).toBeGreaterThan(0.8 * tone(clipTrack!, 0.4, 0.2).rms);
    expect(captionCues(scenes).map((c) => c.text)).toEqual(clips.map((c) => c.caption));
  });
});
