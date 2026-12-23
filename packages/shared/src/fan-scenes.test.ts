import { describe, expect, it } from 'vitest';
import { ANIMATED_SCENES, FAN_SCENES, isFanScene, PITCH_MOMENTS, SIM_CAMERAS } from './constants';
import { FAN_SCENE_MS, FAN_SCENE_SCRIPTS, simSceneMs, simSceneOf } from './fan-scripts';
import { lookBrand } from './look';
import { MOMENT_BEAT_MS, MOMENT_SCENES } from './moment-scripts';
import { simFrameSvg } from './sim';
import { SETTING_FILL } from './sim-world';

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
