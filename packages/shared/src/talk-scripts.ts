/**
 * Conversations acted out: from a talk track (who says what, when) to a scene the engine
 * plays. The speaker gestures, the listener looks, then reacts; the camera goes to whoever
 * speaks; after the last word the fan laughs and the rival takes it badly. Original
 * cartoon people only, in the same places as the fan scenes.
 */
import type { Speaker, TalkScene } from './constants';
import type { CamKey, SimEffect, SimFace, SimKey, SimPose, SimScene } from './sim';
import { talkEnd, type TalkTrack } from './talk';

export interface Seat {
  x: number;
  y: number;
  s: number;
}
interface Stage {
  base: Pick<SimScene, 'setting' | 'tv'>;
  outfit: 'fan' | 'suit';
  stool?: boolean;
  hero: Seat;
  villain: Seat;
  /** What each does once the talking is over. */
  win: SimPose;
  lose: SimPose;
  /** The rival is drinking when the last joke lands. */
  coffee?: boolean;
  effects?: SimEffect[];
}

const STAGES: Record<TalkScene, Stage> = {
  buna_watch: {
    base: { setting: 'cafe', tv: { x: 420, y: 110, w: 400, h: 225, moment: 'screamer', beat: 1, at: 0.2 } },
    outfit: 'fan',
    stool: true,
    hero: { x: 292, y: 905, s: 1.5 },
    villain: { x: 748, y: 905, s: 1.5 },
    win: 'sitCheer',
    lose: 'sitFacepalm',
    coffee: true,
  },
  sofa_scream: {
    base: { setting: 'living', tv: { x: 20, y: 330, w: 240, h: 135, moment: 'penalty_miss', beat: 1, at: 0.3, wall: false } },
    outfit: 'fan',
    hero: { x: 335, y: 842, s: 1.5 },
    villain: { x: 665, y: 842, s: 1.5 },
    win: 'sitCheer',
    lose: 'sitFacepalm',
  },
  pundit_desk: {
    base: { setting: 'studio', tv: { x: 300, y: 200, w: 400, h: 225, moment: 'own_goal', beat: 1, at: 0.2 } },
    outfit: 'suit',
    hero: { x: 300, y: 900, s: 1.5 },
    villain: { x: 700, y: 900, s: 1.5 },
    win: 'point',
    lose: 'facepalm',
  },
  minibus_ride: {
    base: { setting: 'bus' },
    outfit: 'fan',
    hero: { x: 300, y: 905, s: 1.45 },
    villain: { x: 700, y: 905, s: 1.45 },
    win: 'sitCheer',
    lose: 'sitFacepalm',
    effects: [{ kind: 'sound', sound: 'honk', t: 0.05, dur: 0.1, gain: 0.35 }],
  },
};

/** How long a change of pose takes, and a camera move (seconds). */
export const MOVE = 0.22;
const PAN = 0.45;

/** Poses held for spans of time, as keyframes: each blends into the next in MOVE seconds. */
export function acted(seat: Seat, flip: boolean, spans: { at: number; pose: SimPose; face: SimFace; hold?: SimKey['hold'] }[], move = MOVE): SimKey[] {
  const keys: SimKey[] = [];
  let last = -1;
  const push = (t: number, s: (typeof spans)[number]) => {
    const at = Math.max(t, last + 0.001);
    keys.push({ t: at, x: seat.x, y: seat.y, s: seat.s, flip, pose: s.pose, face: s.face, ...(s.hold ? { hold: s.hold } : {}) });
    last = at;
  };
  spans.forEach((s, i) => {
    push(i ? s.at : 0, s);
    const next = spans[i + 1];
    if (next && next.at - move > last) push(next.at - move, s);
  });
  return keys;
}

/** A speaker's face while they say a line: read from how it ends. */
const speakingFace = (text: string, who: Speaker): SimFace => (/[!！]\s*$/.test(text) ? (who === 'hero' ? 'happy' : 'shock') : /[?？፧]\s*$/.test(text) ? 'neutral' : 'smug');

/** The conversation in `track`, played in one of the talking places for `length` seconds. */
export function talkScene(place: TalkScene, track: TalkTrack, length: number): SimScene {
  const stage = STAGES[place];
  const end = talkEnd(track);
  const act = (who: Speaker) => {
    const cup = who === 'villain' && stage.coffee ? ('cup' as const) : undefined;
    const spans: Parameters<typeof acted>[2] = [{ at: 0, pose: 'sit', face: who === 'villain' ? 'smug' : 'neutral', hold: cup }];
    track.lines.forEach((l, i) => {
      if (l.speaker === who) {
        spans.push({ at: l.from, pose: 'sitTalk', face: speakingFace(l.text, who) });
        return;
      }
      // Listens, then the line sinks in.
      spans.push({ at: l.from, pose: 'sit', face: 'neutral', hold: cup });
      const last = i === track.lines.length - 1;
      const sinks = l.from + (l.to - l.from) * 0.7;
      if (!last || who === 'hero') spans.push({ at: sinks, pose: who === 'villain' ? 'sitTense' : 'sit', face: who === 'villain' ? 'shock' : 'smug', hold: who === 'villain' ? undefined : cup });
    });
    // The punchline: ours laughs, theirs takes it badly.
    if (end + 0.1 < length) spans.push({ at: end + 0.1, pose: who === 'hero' ? stage.win : stage.lose, face: who === 'hero' ? 'happy' : 'despair' });
    return spans;
  };
  const lastLine = track.lines[track.lines.length - 1];
  const effects = [...(stage.effects ?? [])];
  if (stage.coffee && lastLine?.speaker === 'hero' && end + 0.3 < length) effects.push({ kind: 'spray', t: end + 0.05, dur: 0.9, x: stage.villain.x - 24, y: stage.villain.y - 205, dir: -1, colour: '#5A3A22' });

  // The camera: both of them, then whoever speaks (the other still in the frame), then both again.
  const middle = (stage.hero.x + stage.villain.x) / 2;
  // Their heads just below the frame's middle, whatever the place: the bubble gets the room above.
  const cy = stage.hero.y - 192 * stage.hero.s + 8;
  const both = { zoom: 1.28, cx: middle, cy };
  const camera: CamKey[] = [{ t: 0, ...both }];
  const go = (t: number, to: Omit<CamKey, 't'>) => {
    const before = camera[camera.length - 1]!;
    const start = Math.max(before.t + 0.001, t - 0.1);
    camera.push({ ...before, t: start }, { ...to, t: Math.max(start + 0.001, t - 0.1 + PAN) });
  };
  let shown: Speaker | null = null;
  for (const l of track.lines) {
    if (l.speaker === shown) continue;
    shown = l.speaker;
    go(l.from, { zoom: 1.66, cx: middle + (stage[l.speaker].x - middle) * 0.34, cy });
  }
  if (end + 0.4 < length) go(end + 0.1, both);

  return {
    ...stage.base,
    talk: track,
    actors: [
      { role: 'hero', cast: 0, speaker: 'hero', braids: track.braids?.includes('hero'), outfit: stage.outfit, ...(stage.stool ? { seat: 'stool' as const } : {}), keys: acted(stage.hero, false, act('hero')) },
      { role: 'villain', cast: 3, speaker: 'villain', braids: track.braids?.includes('villain'), outfit: stage.outfit, ...(stage.stool ? { seat: 'stool' as const } : {}), keys: acted(stage.villain, true, act('villain')) },
    ],
    effects,
    camera,
  };
}
