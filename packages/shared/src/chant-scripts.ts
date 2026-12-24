/**
 * Chants acted out: from a chant's track (which word on which beat, which claps) to a scene
 * the engine plays, in the stand or in the street. The creator's fan leads with a megaphone,
 * a drummer keeps the beat, the others answer with fists up and clap over their heads; when
 * it is over, everybody jumps. Original cartoon people only.
 */
import type { ChantTrack } from './chant';
import type { ChantPart, ChantScene } from './constants';
import type { CamKey, SimActor, SimEffect, SimFace, SimPose, SimScene } from './sim';
import { acted, type Seat } from './talk-scripts';

interface Extra extends Seat {
  cast: number;
  braids?: boolean;
  flip?: boolean;
  /** What they do at the end, instead of jumping. */
  finish?: SimPose;
}
interface Stage {
  setting: SimScene['setting'];
  leader: Seat;
  drummer: Extra;
  crowd: Extra[];
  /** Someone in the rival's colours walks past, not enjoying it. */
  passer?: { y: number; s: number };
  wide: Omit<CamKey, 't'>;
  close: Omit<CamKey, 't'>;
}

const STAGES: Record<ChantScene, Stage> = {
  // In the stand, thousands behind them (the setting draws them, in the same rhythm).
  terrace_drums: {
    setting: 'terrace',
    leader: { x: 505, y: 935, s: 1.55 },
    drummer: { x: 215, y: 935, s: 1.45, cast: 1 },
    crowd: [{ x: 795, y: 935, s: 1.45, cast: 2, braids: true, flip: true, finish: 'scarfUp' }],
    wide: { zoom: 1.04, cx: 500, cy: 560 },
    close: { zoom: 1.42, cx: 510, cy: 690 },
  },
  // In the street, a crowd of friends under the bunting.
  street_party: {
    setting: 'street',
    leader: { x: 505, y: 940, s: 1.5 },
    drummer: { x: 200, y: 930, s: 1.4, cast: 1 },
    crowd: [
      { x: 90, y: 815, s: 1.1, cast: 3 },
      { x: 350, y: 812, s: 1.1, cast: 2, braids: true },
      { x: 655, y: 812, s: 1.1, cast: 1, flip: true },
      { x: 910, y: 815, s: 1.1, cast: 3, braids: true, flip: true },
      { x: 805, y: 930, s: 1.4, cast: 2, flip: true, finish: 'flagWave' },
    ],
    passer: { y: 765, s: 0.95 },
    wide: { zoom: 1.04, cx: 500, cy: 600 },
    close: { zoom: 1.4, cx: 510, cy: 700 },
  },
};

type Spans = Parameters<typeof acted>[2];

/** What someone in the crowd does through the chant: listens, shouts with a fist up, claps, and jumps at the end. */
function crowdSpans(track: ChantTrack, length: number, finish: SimPose): Spans {
  const spans: Spans = [{ at: 0, pose: 'stand', face: 'happy' }];
  const to = (at: number, pose: SimPose, face: SimFace = 'happy') => {
    if (spans[spans.length - 1]!.pose !== pose) spans.push({ at: Math.max(at, spans[spans.length - 1]!.at + 0.01), pose, face });
  };
  // The arms are up and open just before the first clap of a run.
  const ready = 0.35 * track.step;
  const events = [
    ...track.lines.map((l) => ({ at: l.from, pose: (l.by === 'crowd' ? 'fist' : 'stand') as SimPose })),
    ...track.claps.map((c) => ({ at: c - ready, pose: 'clap' as SimPose })),
  ].sort((a, b) => a.at - b.at);
  for (const e of events) to(e.at, e.pose);
  if (track.end + 0.1 < length) to(track.end, finish);
  return spans;
}

/** The leader calls through the megaphone, and holds it up while the others answer. */
function leaderSpans(track: ChantTrack, length: number): Spans {
  const spans: Spans = [{ at: 0, pose: 'lead', face: 'happy' }];
  for (const l of track.lines) {
    const pose = l.by === 'leader' ? 'call' : 'lead';
    if (spans[spans.length - 1]!.pose !== pose) spans.push({ at: Math.max(0.01, l.from - 0.06), pose, face: 'happy' });
    if (pose === 'call') spans.push({ at: l.to, pose: 'lead', face: 'happy' });
  }
  if (track.end + 0.1 < length) spans.push({ at: track.end, pose: 'celebrate', face: 'happy' });
  return spans;
}

/** The chant in `track`, played in the stand or the street for `length` seconds. */
export function chantScene(place: ChantScene, track: ChantTrack, length: number): SimScene {
  const stage = STAGES[place];
  // Quick changes, so arms are where they should be on the beat.
  const move = Math.min(0.2, track.step * 0.35);
  const one = (who: Extra, spans: Spans, chants: ChantPart = 'crowd'): SimActor => ({ role: 'hero', cast: who.cast, chants, outfit: 'fan', ...(who.braids ? { braids: true } : {}), keys: acted(who, !!who.flip, spans, move) });
  const actors: SimActor[] = [
    ...stage.crowd.map((c) => one(c, crowdSpans(track, length, c.finish ?? 'celebrate'))),
    one(stage.drummer, [{ at: 0, pose: 'drum', face: 'happy' }]),
    one({ ...stage.leader, cast: 0 }, leaderSpans(track, length), 'leader'),
  ];
  if (stage.passer) {
    const { y, s } = stage.passer;
    actors.unshift({ role: 'villain', cast: 3, outfit: 'fan', keys: [{ t: 0, x: 1150, y, s, pose: 'walk', face: 'despair', flip: true }, { t: length, x: Math.max(-150, 1150 - 115 * length), y, s, pose: 'walk', face: 'despair', flip: true }] });
  }

  // The camera: on the leader for a call, on everyone for the answer and the claps.
  const camera: CamKey[] = [{ t: 0, ...stage.wide }];
  const go = (t: number, to: Omit<CamKey, 't'>) => {
    const before = camera[camera.length - 1]!;
    if (before.zoom === to.zoom && before.cx === to.cx) return;
    const start = Math.max(before.t + 0.001, t - 0.12);
    camera.push({ ...before, t: start }, { ...to, t: start + 0.3 });
  };
  for (const l of track.lines) go(l.from, l.by === 'leader' ? stage.close : stage.wide);
  go(track.end, stage.wide);
  // Holds there, breathing with the beat, rather than pushing in for ever.
  camera.push({ ...stage.wide, t: Math.max(length, camera[camera.length - 1]!.t + 0.001) });

  const effects: SimEffect[] = track.end < length ? [{ kind: 'confetti', t: track.end, dur: Math.max(0.2, length - track.end) }] : [];
  return { setting: stage.setting, chant: track, actors, effects, camera };
}
