import { describe, expect, it } from 'vitest';
import { PITCH_MOMENTS } from './constants';
import { lookBrand, stickerMotion, STICKER_MOTION_EXPR, stickerTilt } from './look';
import { MOMENT_BEAT_MS, MOMENT_SCENES } from './moment-scripts';
import { simFrameSvg, simLength } from './sim';

const brand = lookBrand({ shortName: 'SGE', primaryColor: '#F2B705', secondaryColor: '#B3121B' }, { shortName: 'BUN', primaryColor: '#6B3E26', secondaryColor: '#F2C14E' }, 'en');
const beats = PITCH_MOMENTS.flatMap((m) => ([0, 1, 2] as const).map((b) => [m, b] as const));
/** A frame without the crowd (which always bobs), so what's left is the players, ball, effects and camera. */
const action = (svg: string) => svg.replace(/<circle cx="[\d.]+" cy="[\d.-]+" r="15"[^>]*\/>/g, '').replace(/<path d="M[^"]+"(?: fill="none")? stroke="#[0-9A-Fa-f]{6}" stroke-width="6" stroke-linecap="round"\/>/g, '');

describe('simulation engine', () => {
  it.each(beats)('%s beat %i moves: its frames change through the scene', (m, b) => {
    const scene = MOMENT_SCENES[m][b];
    const len = MOMENT_BEAT_MS[b] / 1000;
    const frames = Array.from({ length: 7 }, (_, i) => action(simFrameSvg(scene, (len * i) / 6, 540, 960, brand, 'seed')));
    // Every frame differs from the one before: nothing in a moment is a still picture.
    for (let i = 1; i < frames.length; i++) expect(frames[i]).not.toBe(frames[i - 1]);
  });

  it('(control) a scene where nothing moves draws the same action in every frame', () => {
    const still = { actors: [{ role: 'hero' as const, cast: 0, keys: [{ t: 0, x: 500, y: 800, pose: 'stand' as const }] }], crowd: [{ t: 0, home: 'idle' as const, away: 'idle' as const }] };
    const a = simFrameSvg(still, 0.2, 540, 960, brand, 'seed');
    const b = simFrameSvg(still, 2.7, 540, 960, brand, 'seed');
    expect(a).not.toBe(b); // the crowd bobs…
    expect(action(a)).toBe(action(b)); // …but the action is still: the check above can tell.
  });

  it.each(beats)('%s beat %i finishes within its scene and always draws cleanly', (m, b) => {
    const scene = MOMENT_SCENES[m][b];
    expect(simLength(scene)).toBeLessThanOrEqual(MOMENT_BEAT_MS[b] / 1000);
    for (let f = 0; f <= (MOMENT_BEAT_MS[b] / 1000) * 30; f += 7) {
      const svg = simFrameSvg(scene, f / 30, 720, 1280, brand, `p-${f}`);
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
      expect(svg).toContain('SIMULATION');
    }
  });

  it('is deterministic: the same moment, time and video draw the same frame (preview = render)', () => {
    const scene = MOMENT_SCENES.screamer[1];
    expect(simFrameSvg(scene, 1.234, 1080, 1920, brand, 'video-1')).toBe(simFrameSvg(scene, 1.234, 1080, 1920, brand, 'video-1'));
    expect(simFrameSvg(scene, 1.234, 1080, 1920, brand, 'video-1')).not.toBe(simFrameSvg(scene, 1.234, 1080, 1920, brand, 'video-2'));
  });

  it('keeps the ball at the dribbler’s feet while they run', () => {
    const scene = MOMENT_SCENES.tackle[0];
    for (const t of [0, 1, 2, 3]) {
      const svg = simFrameSvg(scene, t, 1000, 1000, brand, 'x', { badge: false });
      const ball = /<g transform="translate\(([\d.]+) ([\d.]+)\) rotate/.exec(svg)!;
      // The dribbler runs from x=330 to x=650 over 3 s (eased); the ball stays just in front.
      const u = t / 3;
      const runnerX = 330 + (650 - 330) * (u * u * (3 - 2 * u));
      expect(Number(ball[1])).toBeGreaterThan(runnerX + 30);
      expect(Number(ball[1])).toBeLessThan(runnerX + 70);
    }
  });

  it('says “simulation” in Amharic in an Amharic video', () => {
    expect(simFrameSvg(MOMENT_SCENES.var_offside[1], 2, 1080, 1080, { ...brand, language: 'am' }, 's')).toContain('ምናባዊ ትዕይንት');
  });
});

describe('sticker motion (matchday look)', () => {
  it('pops in, overshoots, settles, then floats gently with the scene’s tilt', () => {
    expect(stickerMotion(0, 0).scale).toBeCloseTo(0.6);
    expect(stickerMotion(0.18, 0).scale).toBeCloseTo(1.1);
    expect(stickerMotion(0.5, 0).scale).toBe(1);
    for (let t = 0; t < 6; t += 0.1) {
      const m = stickerMotion(t, 3);
      expect(Math.abs(m.dx)).toBeLessThanOrEqual(0.0055);
      expect(Math.abs(m.dy)).toBeLessThanOrEqual(0.0065);
      expect(m.tilt).toBe(stickerTilt(3));
    }
    expect(stickerMotion(0.6, 0).dy).not.toBe(stickerMotion(1.6, 0).dy);
  });

  it('gives FFmpeg the same formulas the preview uses', () => {
    // Evaluate the FFmpeg expressions as JavaScript and compare with the preview's numbers.
    const js = (expr: string, t: number) =>
      Function('t', 'PI', 'sin', 'lt', 'if_', `return ${expr.replace(/\bif\(/g, 'if_(')};`)(t, Math.PI, Math.sin, (a: number, b: number) => (a < b ? 1 : 0), (c: number, a: number, b: number) => (c ? a : b)) as number;
    for (const t of [0, 0.1, 0.2, 0.3, 0.5, 1.7, 4.2]) {
      const m = stickerMotion(t, 0);
      expect(js(STICKER_MOTION_EXPR.scale, t)).toBeCloseTo(m.scale, 6);
      expect(js(STICKER_MOTION_EXPR.dx, t)).toBeCloseTo(m.dx, 9);
      expect(js(STICKER_MOTION_EXPR.dy, t)).toBeCloseTo(m.dy, 9);
    }
  });
});
