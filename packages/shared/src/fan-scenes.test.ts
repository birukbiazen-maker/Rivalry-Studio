import { describe, expect, it } from 'vitest';
import { ANIMATED_SCENES, FAN_SCENES, isFanScene, PITCH_MOMENTS, SIM_CAMERAS } from './constants';
import { FAN_SCENE_MS, FAN_SCENE_SCRIPTS, simPartAt, simPlaylist, simSceneMs, simSceneOf } from './fan-scripts';
import { lookBrand } from './look';
import { MOMENT_BEAT_MS, MOMENT_SCENES } from './moment-scripts';
import { simFrameSvg, type SimScene } from './sim';
import { BANNER_SPOTS, SETTING_FILL } from './sim-world';

const brand = lookBrand({ shortName: 'SGE', primaryColor: '#F2B705', secondaryColor: '#B3121B' }, { shortName: 'BUN', primaryColor: '#6B3E26', secondaryColor: '#F2C14E' }, 'en');
const len = FAN_SCENE_MS / 1000;
const frame = (m: (typeof FAN_SCENES)[number], t: number, opts = {}) => simFrameSvg(FAN_SCENE_SCRIPTS[m], t, 540, 960, brand, 'seed', opts);

describe('fan scenes (off the pitch)', () => {
  it.each(FAN_SCENES)('%s moves: its frames change through the scene', (m) => {
    const frames = Array.from({ length: 7 }, (_, i) => frame(m, (len * i) / 6));
    for (let i = 1; i < frames.length; i++) expect(frames[i]).not.toBe(frames[i - 1]);
  });

  it.each(FAN_SCENES)('%s is badged SIMULATION once, in its own setting’s colours, with nothing missing', (m) => {
    const svg = frame(m, 2.2);
    expect(svg.match(/SIMULATION/g)).toHaveLength(1);
    expect(svg).not.toMatch(/undefined|NaN|<image|href=/);
    const setting = FAN_SCENE_SCRIPTS[m].setting!;
    expect(setting).not.toBe('stadium');
    for (const colour of SETTING_FILL[setting]) expect(svg).toContain(`fill="${colour}"`);
  });

  it('plays a real pitch moment on the TV, starting when the TV says, without its badge', () => {
    const tv = FAN_SCENE_SCRIPTS.buna_watch.tv!;
    const inner = (t: number) => frame('buna_watch', t).match(/<svg xmlns[^>]*x="[\d.]+" y="[\d.]+"[\s\S]*?<\/svg>/)![0];
    // Before the TV starts, its picture holds the moment's first frame; then it plays.
    expect(inner(0)).toBe(inner(tv.at / 2));
    expect(inner(tv.at + 0.5)).not.toBe(inner(tv.at + 1));
    // It is the same engine drawing the same moment.
    const alone = simFrameSvg(MOMENT_SCENES[tv.moment][tv.beat], 0.5, tv.w, tv.h, brand, 'seed:tv', { badge: false });
    expect(inner(tv.at + 0.5).replace(/^<svg [^>]*>/, '')).toBe(alone.replace(/^<svg [^>]*>/, ''));
  });

  it('dresses fans in club shirts and pundits in suits: no shirt numbers off the pitch', () => {
    // The fan's number belongs on a kit; fans and pundits wear none, even when one is chosen
    // (the players on a TV do: there it is a match).
    const room = (svg: string) => svg.replace(/<svg xmlns[^>]*x="[\d.]+" y="[\d.]+"[\s\S]*?<\/svg>/, '');
    for (const m of FAN_SCENES) expect(room(frame(m, 2, { heroNumber: 23 }))).not.toMatch(/>23</);
    expect(frame('pundit_desk', 2, { heroNumber: 23 })).toMatch(/>23</);
    // Each pundit wears a tie in their own club's colour.
    const desk = frame('pundit_desk', 1);
    expect(desk).toMatch(new RegExp(`<path d="M-6 -136[^"]*" fill="${brand.home}"`));
    expect(desk).toMatch(new RegExp(`<path d="M-6 -136[^"]*" fill="${brand.away}"`));
  });

  it('never fades with an opacity attribute: resvg crashes on some faded layers, so shapes use fill and stroke opacity', () => {
    for (const m of FAN_SCENES) for (let i = 0; i <= 8; i++) for (const camera of SIM_CAMERAS) expect(frame(m, (len * i) / 8, { camera })).not.toContain(' opacity="');
    for (const m of PITCH_MOMENTS) for (const b of [0, 1, 2] as const) for (let i = 0; i <= 4; i++) expect(simFrameSvg(MOMENT_SCENES[m][b], (MOMENT_BEAT_MS[b] / 1000) * (i / 4), 540, 960, brand, 's')).not.toContain(' opacity="');
  });

  it('hangs the fan’s banner once in every scene (on the pitch too), behind every person, and nowhere without one', () => {
    const banner = 'data:image/png;base64,iVBORw0KGgo=';
    const scenes: [string, SimScene, number][] = [
      ...FAN_SCENES.map((m) => [m, FAN_SCENE_SCRIPTS[m], m === 'minibus_ride' ? 1.9 : 2.2] as [string, SimScene, number]),
      ...PITCH_MOMENTS.map((m) => [m, MOMENT_SCENES[m][0], 0.5] as [string, SimScene, number]),
    ];
    for (const [name, scene, t] of scenes) {
      const svg = simFrameSvg(scene, t, 540, 960, brand, 'seed', { banner });
      expect(svg.match(/<image /g), name).toHaveLength(1); // not on the TV inside the scene either
      expect(svg, name).toContain(`<image href="${banner}"`);
      // Drawn before (so behind) every person: players and fans, and the minibus riders.
      const firstPerson = Math.min(...[svg.indexOf('cy="-178"'), svg.indexOf('cy="-200"')].filter((i) => i >= 0));
      expect(svg.indexOf('<image '), name).toBeLessThan(firstPerson);
      expect(simFrameSvg(scene, t, 540, 960, brand, 'seed'), name).not.toContain('<image');
    }
  });

  it('shows the whole banner: its frame takes the picture’s shape inside each spot (a screen letterboxes it)', () => {
    const box = (svg: string) => {
      const m = /<image href="[^"]*" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" preserveAspectRatio="xMidYMid (\w+)"/.exec(svg)!;
      return { x: +m[1]!, y: +m[2]!, w: +m[3]!, h: +m[4]!, fit: m[5] };
    };
    for (const aspect of [800 / 300, 1, 0.6]) {
      for (const m of ['buna_watch', 'sofa_scream', 'terrace_drums', 'street_party'] as const) {
        const b = box(frame(m, 2.2, { banner: { href: '/b.png', aspect } }));
        expect(b.w / b.h, `${m} ${aspect}`).toBeCloseTo(aspect, 1);
        const spot = BANNER_SPOTS[FAN_SCENE_SCRIPTS[m].setting as keyof typeof BANNER_SPOTS];
        expect(b.x).toBeGreaterThanOrEqual(spot.x - 0.1);
        expect(b.x + b.w).toBeLessThanOrEqual(spot.x + spot.w + 0.1);
        expect(b.y + b.h).toBeLessThanOrEqual(spot.y + spot.h + 0.1);
      }
      const screen = box(frame('pundit_desk', 2.2, { banner: { href: '/b.png', aspect } }));
      const { x, y, w, h } = BANNER_SPOTS.studio;
      expect(screen).toEqual({ x, y, w, h, fit: 'meet' }); // the screen keeps its shape
    }
    // With no shape known, the picture fills (and is cropped to) the spot.
    const { x, y, w, h } = BANNER_SPOTS.street;
    expect(box(frame('street_party', 2.2, { banner: '/b.png' }))).toEqual({ x, y, w, h, fit: 'slice' });
  });

  it('draws only an embedded PNG or JPEG, or a web address, as a banner', () => {
    const at = (banner: string) => frame('street_party', 2, { banner });
    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html,<b>x</b>', 'https://x.test/a.png" onload="alert(1)', ''])
      expect(at(bad), bad).not.toContain('<image');
    expect(at('/api/media/abc?exp=1&sig=2')).toContain('<image href="/api/media/abc?exp=1&amp;sig=2"');
    expect(at('https://cdn.example.com/b.jpg')).toContain('<image href="https://cdn.example.com/b.jpg"');
  });

  it('fills a long scene with the moment’s next beats, and never repeats what the next scene shows', () => {
    const plan = (moment: 'screamer' | 'buna_watch', beat: 0 | 1 | 2, ms: number, next?: { moment: 'screamer'; beat: 0 | 1 | 2 }) =>
      simPlaylist({ moment, beat }, ms, next).map((p) => [p.beat, +p.start.toFixed(2), +p.end.toFixed(2)]);
    // The strike, then the reaction, to the scene's last second.
    expect(plan('screamer', 1, 6000)).toEqual([[1, 0, 2.6], [2, 2.6, 6]]);
    // From the set-up: all three beats.
    expect(plan('screamer', 0, 9000)).toEqual([[0, 0, 3], [1, 3, 5.6], [2, 5.6, 9]]);
    // Less than a second left: the beat holds (the camera keeps moving) rather than a scrap of the next.
    expect(plan('screamer', 1, 3000)).toEqual([[1, 0, 3]]);
    // The next scene is the reaction already (an added pitch moment): don't play it twice.
    expect(plan('screamer', 1, 6000, { moment: 'screamer', beat: 2 })).toEqual([[1, 0, 6]]);
    expect(plan('screamer', 0, 9000, { moment: 'screamer', beat: 1 })).toEqual([[0, 0, 9]]);
    // A fan scene plays once.
    expect(plan('buna_watch', 0, 8000)).toEqual([[0, 0, 8]]);
    // Which part plays when.
    const parts = simPlaylist({ moment: 'screamer', beat: 1 }, 6000);
    expect(simPartAt(parts, 1)).toEqual({ scene: MOMENT_SCENES.screamer[1], t: 1 });
    expect(simPartAt(parts, 4)).toEqual({ scene: MOMENT_SCENES.screamer[2], t: 4 - 2.6 });
  });

  it('keeps the camera moving after a script ends, gently and only so far', () => {
    const end = len; // buna_watch's last camera key is at its end
    const zoomOf = (svg: string) => Number(/translate\(500 500\) scale\(([\d.]+)\)/.exec(svg)![1]);
    const at = (t: number) => zoomOf(frame('buna_watch', t));
    expect(at(end + 1)).toBeGreaterThan(at(end));
    expect(at(end + 2)).toBeGreaterThan(at(end + 1));
    expect(at(end + 20) / at(end)).toBeLessThanOrEqual(1.15 + 1e-6); // capped
  });

  it('knows which script and length each animated scene plays', () => {
    expect(ANIMATED_SCENES).toHaveLength(PITCH_MOMENTS.length + FAN_SCENES.length);
    expect(FAN_SCENES.every(isFanScene)).toBe(true);
    expect(PITCH_MOMENTS.some(isFanScene)).toBe(false);
    expect(simSceneOf({ moment: 'street_party', beat: 0 })).toBe(FAN_SCENE_SCRIPTS.street_party);
    expect(simSceneOf({ moment: 'nutmeg', beat: 2 })).toBe(MOMENT_SCENES.nutmeg[2]);
    expect(simSceneMs({ moment: 'minibus_ride', beat: 0 })).toBe(FAN_SCENE_MS);
    expect(simSceneMs({ moment: 'tackle', beat: 1 })).toBe(MOMENT_BEAT_MS[1]);
  });
});
