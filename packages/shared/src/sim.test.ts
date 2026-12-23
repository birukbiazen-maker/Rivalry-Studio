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

  it('ends a pass exactly at a moving player’s feet', () => {
    const scene = { actors: [{ role: 'hero' as const, cast: 0, keys: [{ t: 0, x: 200, y: 850, pose: 'run' as const }, { t: 2, x: 600, y: 850, pose: 'run' as const }] }], ball: [{ t: 0, x: 100, y: 800 }, { t: 1, x: 0, y: 0, feet: 0 }] };
    const svg = simFrameSvg(scene, 1, 1000, 1000, brand, 'x', { badge: false });
    const [, bx, by] = /<g transform="translate\(([\d.]+) ([\d.]+)\) rotate/.exec(svg)!.map(Number);
    // Halfway (eased) the runner is at x=400; the ball sits at the front foot, 34 × 1.4 ahead.
    expect(Math.abs(bx! - (400 + 34 * 1.4))).toBeLessThan(8);
    expect(Math.abs(by! - (850 - 12))).toBeLessThan(2);
  });

  it('gives team-mates different shirt numbers, never the keeper’s 1', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const scene = { actors: [0, 1, 2, 3].map((cast) => ({ role: 'hero' as const, cast, keys: [{ t: 0, x: 200 + cast * 200, y: 850, pose: 'stand' as const }] })) };
      const numbers = [...simFrameSvg(scene, 0, 1000, 1000, brand, seed).matchAll(/font-size="26"[^>]*>(\d+)</g)].map((m) => Number(m[1]));
      expect(new Set(numbers).size).toBe(4);
      expect(numbers.every((n) => n >= 2 && n <= 11)).toBe(true);
    }
  });

  it('dresses the referee apart from both clubs and the keepers, with no number', () => {
    const ref = { actors: [{ role: 'referee' as const, cast: 0, keys: [{ t: 0, x: 500, y: 850, pose: 'stand' as const }] }] };
    const shirt = (b: typeof brand) => /<path d="M-24 -150[^"]*" fill="(#[0-9A-F]{6})"/i.exec(simFrameSvg(ref, 0, 1000, 1000, b, 'x'))![1];
    expect(shirt({ ...brand, home: '#EF0107', away: '#F6F3EC' })).toBe('#1B1B1B'); // red and white clubs: black
    expect(shirt({ ...brand, home: '#EF0107', away: '#132257' })).toBe('#FFE500'); // red and navy: black is too close to navy
    expect(shirt({ ...brand, home: '#111111', away: '#FFE500' })).toBe('#16B8B0'); // black and yellow clubs: teal
    expect(shirt(brand)).toBe('#16B8B0'); // gold and brown: black is too close to brown
    expect(simFrameSvg(ref, 0, 1000, 1000, brand, 'x', { badge: false })).not.toMatch(/font-size="26"/); // the badge uses that size too
  });

  it('shows the red card only once it is raised', () => {
    const scene = MOMENT_SCENES.red_card[1];
    expect(simFrameSvg(scene, 0.3, 1000, 1000, brand, 'x')).not.toContain('#E5262B'); // still running in
    expect(simFrameSvg(scene, 1.5, 1000, 1000, brand, 'x')).toContain('fill="#E5262B"');
  });

  it('pops words in, and keeps the match clock fixed on screen while the camera moves', () => {
    expect(simFrameSvg(MOMENT_SCENES.nutmeg[1], 0.2, 1000, 1000, brand, 'x')).not.toContain('OLÉ!');
    expect(simFrameSvg(MOMENT_SCENES.nutmeg[1], 1.2, 1000, 1000, brand, 'x')).toContain('OLÉ!');
    const scene = MOMENT_SCENES.late_winner[1];
    for (const t of [0, 1.3, 2.5]) {
      const svg = simFrameSvg(scene, t, 1000, 1000, brand, 'x');
      // Same place and size at every moment, and outside the camera's group.
      expect(svg).toMatch(/<g transform="translate\(860 70\) scale\(1\.000\)" opacity="1\.00"><text[^>]*>90\+4'<\/text><\/g>/);
      // On screen: it follows straight after the camera's group closes (stadium items are inside it, one per line).
      expect(svg).toContain('</g><g transform="translate(860 70)');
    }
  });

  it('puts the fan’s number on their player; team-mates keep clear of it, keepers keep 1', () => {
    const team = { actors: [2, 0, 1, 3].map((cast) => ({ role: 'hero' as const, cast, keys: [{ t: 0, x: 150 + cast * 220, y: 850, pose: 'stand' as const }] })) };
    for (const heroNumber of [2, 5, 9, 11, 23, 99]) {
      for (const seed of ['a', 'b', 'c']) {
        const numbers = [...simFrameSvg(team, 0, 1000, 1000, brand, seed, { heroNumber }).matchAll(/font-size="26"[^>]*>(\d+)</g)].map((m) => Number(m[1]));
        expect(numbers[1]).toBe(heroNumber); // cast 0, listed second, is the fan's player
        expect(new Set(numbers).size).toBe(4);
      }
    }
    // A save: the fan's player is the keeper, who keeps number 1.
    expect([...simFrameSvg(MOMENT_SCENES.keeper_save[2], 1, 1000, 1000, brand, 'x', { heroNumber: 23 }).matchAll(/font-size="26"[^>]*>(\d+)</g)].map((m) => m[1])).not.toContain('23');
  });

  it('swaps in the fan’s celebration, and only where the player celebrates', () => {
    const reaction = MOMENT_SCENES.screamer[2];
    const auto = simFrameSvg(reaction, 1.2, 1000, 1000, brand, 'x');
    const picks = ['arms_up', 'knee_slide', 'airplane', 'shush', 'dance'] as const;
    const drawn = picks.map((celebration) => simFrameSvg(reaction, 1.2, 1000, 1000, brand, 'x', { celebration }));
    expect(new Set(drawn.slice(1)).size).toBe(4); // four looks different from each other…
    for (const svg of drawn.slice(1)) expect(svg).not.toBe(auto); // …and from the script's own
    // The strike itself is untouched.
    const strike = MOMENT_SCENES.screamer[1];
    expect(simFrameSvg(strike, 0.4, 1000, 1000, brand, 'x', { celebration: 'dance' })).toBe(simFrameSvg(strike, 0.4, 1000, 1000, brand, 'x'));
  });

  it('frames the scene close on the fan’s player, or wide', () => {
    const zoom = (camera?: 'match' | 'close' | 'wide') => Number(/translate\(500 500\) scale\(([\d.]+)\)/.exec(simFrameSvg(MOMENT_SCENES.corner_header[1], 1.1, 1000, 1000, brand, 'x', { camera }))![1]);
    expect(zoom('match')).toBe(zoom());
    expect(zoom('close')).toBeGreaterThan(zoom('match') * 1.2);
    expect(zoom('wide')).toBeLessThan(zoom('match'));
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
