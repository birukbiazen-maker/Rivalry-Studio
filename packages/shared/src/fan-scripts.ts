import type { ChantTrack } from './chant';
import { chantScene } from './chant-scripts';
import { type AnimatedScene, type FanScene, isChantScene, isFanScene, isTalkScene } from './constants';
import { MOMENT_BEAT_MS, MOMENT_SCENES } from './moment-scripts';
import type { SimScene } from './sim';
import type { ShootoutPart } from './shootout';
import { SHOOTOUT_PART_MS, shootoutPosterT, shootoutScene } from './shootout-scene';
import type { TalkTrack } from './talk';
import { talkScene } from './talk-scripts';

/**
 * Fan scenes: animated scenes off the pitch, one scene each. Fans of the video's
 * club ("hero") and of the rival ("villain") watch, argue, travel and celebrate;
 * original cartoon people only. The hero side's cast 0 is the fan's player here too
 * (their celebration and the close-up camera follow it). Times in seconds.
 */
export const FAN_SCENE_MS = 3400;

export const FAN_SCENE_SCRIPTS: Record<FanScene, SimScene> = {
  // A coffee house: both clubs' fans round the jebena; the TV plays the screamer. Ours leap up; theirs spits his coffee.
  buna_watch: {
    setting: 'cafe',
    tv: { x: 420, y: 110, w: 400, h: 225, moment: 'screamer', beat: 1, at: 0.2 },
    actors: [
      { role: 'hero', cast: 0, outfit: 'fan', seat: 'stool', keys: [{ t: 0, x: 220, y: 900, s: 1.35, pose: 'sitTense', face: 'neutral' }, { t: 1.2, x: 220, y: 900, s: 1.35, pose: 'sitTense', face: 'shock' }, { t: 1.4, x: 220, y: 900, s: 1.35, pose: 'sitCheer', face: 'happy' }, { t: 1.9, x: 230, y: 905, s: 1.35, pose: 'celebrate', face: 'happy' }] },
      { role: 'hero', cast: 2, outfit: 'fan', seat: 'stool', keys: [{ t: 0, x: 380, y: 905, s: 1.3, pose: 'sit', face: 'neutral' }, { t: 1.25, x: 380, y: 905, s: 1.3, pose: 'sit', face: 'shock' }, { t: 1.45, x: 380, y: 905, s: 1.3, pose: 'sitCheer', face: 'happy' }, { t: 2.1, x: 390, y: 905, s: 1.3, pose: 'dance', face: 'happy' }] },
      { role: 'villain', cast: 3, outfit: 'fan', seat: 'stool', keys: [{ t: 0, x: 790, y: 905, s: 1.35, pose: 'sit', face: 'smug', flip: true, hold: 'cup' }, { t: 1.2, x: 790, y: 905, s: 1.35, pose: 'sit', face: 'smug', flip: true, hold: 'cup' }, { t: 1.35, x: 790, y: 905, s: 1.35, pose: 'sit', face: 'shock', flip: true, hold: 'cup' }, { t: 2, x: 790, y: 905, s: 1.35, pose: 'sitFacepalm', face: 'despair', flip: true }] },
    ],
    effects: [{ kind: 'spray', t: 1.35, dur: 0.9, x: 770, y: 640, dir: -1, colour: '#5A3A22' }],
    camera: [{ t: 0, zoom: 1.05, cx: 520, cy: 560 }, { t: 1.3, zoom: 1.1, cx: 520, cy: 620 }, { t: 3.4, zoom: 1.18, cx: 500, cy: 660 }],
  },
  // The living room: the TV shows their penalty sailing over; ours leaps off the sofa, popcorn everywhere.
  sofa_scream: {
    setting: 'living',
    tv: { x: 20, y: 330, w: 240, h: 135, moment: 'penalty_miss', beat: 1, at: 0.3, wall: false },
    actors: [
      { role: 'hero', cast: 0, outfit: 'fan', keys: [{ t: 0, x: 440, y: 830, s: 1.35, pose: 'sitTense', face: 'neutral', flip: true }, { t: 1.8, x: 440, y: 830, s: 1.35, pose: 'sitTense', face: 'shock', flip: true, hold: 'popcorn' }, { t: 1.95, x: 440, y: 830, s: 1.35, pose: 'celebrate', face: 'happy', flip: true }] },
      { role: 'villain', cast: 3, outfit: 'fan', keys: [{ t: 0, x: 640, y: 830, s: 1.35, pose: 'sit', face: 'smug', flip: true }, { t: 1.9, x: 640, y: 830, s: 1.35, pose: 'sit', face: 'shock', flip: true }, { t: 2.2, x: 645, y: 840, s: 1.35, pose: 'sitFacepalm', face: 'despair', flip: true }] },
    ],
    effects: [{ kind: 'spray', t: 1.95, dur: 1.1, x: 420, y: 600, dir: 1, colour: '#FFF3B0' }],
    camera: [{ t: 0, zoom: 1.1, cx: 430, cy: 600 }, { t: 3.4, zoom: 1.2, cx: 470, cy: 640 }],
  },
  // The studio: the big screen replays their own goal; our pundit points and laughs, theirs shrugs and gives up.
  pundit_desk: {
    setting: 'studio',
    tv: { x: 300, y: 200, w: 400, h: 225, moment: 'own_goal', beat: 1, at: 0.2 },
    actors: [
      { role: 'hero', cast: 0, outfit: 'suit', keys: [{ t: 0, x: 300, y: 900, s: 1.5, pose: 'sitTalk', face: 'smug' }, { t: 1.4, x: 300, y: 900, s: 1.5, pose: 'sitTalk', face: 'shock' }, { t: 1.7, x: 300, y: 900, s: 1.5, pose: 'point', face: 'happy' }] },
      { role: 'villain', cast: 3, outfit: 'suit', keys: [{ t: 0, x: 700, y: 900, s: 1.5, pose: 'sitTalk', face: 'smug', flip: true }, { t: 1.45, x: 700, y: 900, s: 1.5, pose: 'sit', face: 'shock', flip: true }, { t: 1.9, x: 700, y: 900, s: 1.5, pose: 'shrug', face: 'shock', flip: true }, { t: 2.7, x: 700, y: 900, s: 1.5, pose: 'facepalm', face: 'despair', flip: true }] },
    ],
    camera: [{ t: 0, zoom: 1.08, cx: 500, cy: 560 }, { t: 1.6, zoom: 1.12, cx: 500, cy: 580 }, { t: 3.4, zoom: 1.18, cx: 510, cy: 600 }],
  },
  // In the stands: the drummer on the beat, scarves high, a giant flag rippling over the end.
  terrace_drums: {
    setting: 'terrace',
    actors: [
      { role: 'hero', cast: 0, outfit: 'fan', keys: [{ t: 0, x: 250, y: 930, s: 1.45, pose: 'drum', face: 'happy' }] },
      { role: 'hero', cast: 2, outfit: 'fan', keys: [{ t: 0, x: 520, y: 920, s: 1.4, pose: 'scarfUp', face: 'happy' }] },
      { role: 'hero', cast: 1, outfit: 'fan', keys: [{ t: 0, x: 770, y: 925, s: 1.4, pose: 'flagWave', face: 'happy', flip: true }] },
    ],
    // The crowd under the drum, so every stroke is heard.
    effects: [{ kind: 'sound', sound: 'roar', gain: 0.45, t: 0.05, dur: 0.1 }, { kind: 'sound', sound: 'roar', gain: 0.45, t: 2.2, dur: 0.1 }],
    camera: [{ t: 0, zoom: 1, cx: 500, cy: 500 }, { t: 3.4, zoom: 1.15, cx: 500, cy: 600 }],
  },
  // On the road: a minibus packed with our fans, scarves out of every window, horn going.
  minibus_ride: {
    setting: 'road',
    actors: [],
    vehicle: { keys: [{ t: 0, x: 1450 }, { t: 1.6, x: 600 }, { t: 2.4, x: 470 }, { t: 3.4, x: -420 }], y: 880, s: 1, riders: [0, 2, 1] },
    effects: [
      // Horn first, on its own; then the fans' cheer as the bus goes by.
      { kind: 'sound', sound: 'honk', t: 1.1, dur: 0.1 },
      { kind: 'sound', sound: 'honk', t: 1.6, dur: 0.1 },
      { kind: 'sound', sound: 'cheer', t: 2.2, dur: 0.1 },
      { kind: 'note', t: 1.2, dur: 1.6, x: 380, y: 420, r: 90, colour: '#C6F432' },
      { kind: 'note', t: 1.5, dur: 1.5, x: 640, y: 380, r: 80, colour: '#FFFFFF' },
    ],
    camera: [{ t: 0, zoom: 1.05, cx: 620, cy: 600 }, { t: 1.8, zoom: 1.08, cx: 520, cy: 620 }, { t: 3.4, zoom: 1.05, cx: 420, cy: 600 }],
  },
  // The street after the win: dancing under the bunting, flags up, confetti; one of theirs slinks past.
  street_party: {
    setting: 'street',
    actors: [
      { role: 'villain', cast: 3, outfit: 'fan', keys: [{ t: 0, x: 1120, y: 790, s: 1.1, pose: 'walk', face: 'despair', flip: true }, { t: 3.4, x: 640, y: 790, s: 1.1, pose: 'walk', face: 'despair', flip: true }] },
      { role: 'hero', cast: 0, outfit: 'fan', keys: [{ t: 0, x: 320, y: 910, s: 1.45, pose: 'dance', face: 'happy' }] },
      { role: 'hero', cast: 2, outfit: 'fan', keys: [{ t: 0, x: 560, y: 890, s: 1.4, pose: 'flagWave', face: 'happy' }] },
      { role: 'hero', cast: 1, outfit: 'fan', keys: [{ t: 0, x: 790, y: 915, s: 1.45, pose: 'celebrate', face: 'happy', flip: true }] },
    ],
    effects: [
      { kind: 'confetti', t: 0, dur: 3.4 },
      { kind: 'sound', sound: 'cheer', t: 0.1, dur: 0.1 },
      { kind: 'sound', sound: 'honk', t: 1.4, dur: 0.1 },
    ],
    camera: [{ t: 0, zoom: 1.05, cx: 500, cy: 600 }, { t: 3.4, zoom: 1.12, cx: 480, cy: 640 }],
  },
};

/** What a scene is to play: an animation and its beat, or a part of a shootout in their place. */
export interface SimChoice {
  moment: AnimatedScene;
  beat: 0 | 1 | 2;
  shootout?: ShootoutPart | null;
}

/** The script an animated scene plays: a fan scene, a pitch moment's beat, or a part of a shootout. */
export function simSceneOf(sim: SimChoice): SimScene {
  if (sim.shootout) return shootoutScene(sim.shootout);
  return isFanScene(sim.moment) ? FAN_SCENE_SCRIPTS[sim.moment] : MOMENT_SCENES[sim.moment][sim.beat];
}

/** When in each beat its still picture is taken (seconds): posters and the editor's timeline. Fan scenes at their peak. */
const POSTER_T: [number, number, number] = [1.8, 0.95, 1.4];
export const posterT = (sim: SimChoice): number => (sim.shootout ? shootoutPosterT(sim.shootout) : isFanScene(sim.moment) ? 2.2 : POSTER_T[sim.beat]);

/** How long an animated scene runs, in milliseconds. */
export function simSceneMs(sim: SimChoice): number {
  if (sim.shootout) return SHOOTOUT_PART_MS;
  return isFanScene(sim.moment) ? FAN_SCENE_MS : MOMENT_BEAT_MS[sim.beat];
}

/** One part of what an animated scene plays: a script, from `start` to `end` seconds into the scene. */
export interface SimPart {
  scene: SimScene;
  beat: 0 | 1 | 2;
  start: number;
  end: number;
}

/**
 * What an animated scene plays across its whole length, so the action doesn't stop halfway:
 * its beat, then the moment's following beats (the strike after the set-up, the reaction
 * after the strike) while at least a second is left and the next scene isn't already
 * showing them. A fan scene plays once; its people's cycles and the camera keep moving.
 * With a conversation (`talk`) in one of the talking places, the two fans act that out;
 * with a chant (`chant`) in the stand or the street, the crowd does.
 */
export function simPlaylist(sim: SimChoice, durationMs: number, next?: SimChoice | null, talk?: TalkTrack | null, chant?: ChantTrack | null): SimPart[] {
  const total = durationMs / 1000;
  // A kick is timed to its scene: a short one starts with the run-up already on.
  if (sim.shootout) return [{ scene: shootoutScene(sim.shootout, total), beat: 0, start: 0, end: total }];
  if (talk?.lines.length && isTalkScene(sim.moment)) return [{ scene: talkScene(sim.moment, talk, total), beat: 0, start: 0, end: total }];
  if (chant && isChantScene(sim.moment)) return [{ scene: chantScene(sim.moment, chant, total), beat: 0, start: 0, end: total }];
  const parts: SimPart[] = [];
  let t = 0;
  let beat = sim.beat;
  for (;;) {
    parts.push({ scene: simSceneOf({ moment: sim.moment, beat }), beat, start: t, end: 0 });
    t += simSceneMs({ moment: sim.moment, beat }) / 1000;
    const following = beat + 1;
    if (isFanScene(sim.moment) || following > 2 || total - t < 1 || (next && next.moment === sim.moment && next.beat === following)) break;
    beat = following as 0 | 1 | 2;
  }
  parts.forEach((p, i) => (p.end = i + 1 < parts.length ? parts[i + 1]!.start : Math.max(total, p.start)));
  return parts;
}

/** The part playing `T` seconds into the scene, and the time within it. */
export function simPartAt(parts: SimPart[], T: number): { scene: SimScene; t: number } {
  let part = parts[0]!;
  for (const p of parts) if (T >= p.start) part = p;
  return { scene: part.scene, t: T - part.start };
}

