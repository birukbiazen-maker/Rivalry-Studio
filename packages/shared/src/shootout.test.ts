import { describe, expect, it } from 'vitest';
import {
  callFromMs,
  createShootoutSchema,
  isClose,
  isSaved,
  sceneSimulationSchema,
  SHOOTOUT_KICKS,
  SHOOTOUT_SPOTS,
  shootoutEndPart,
  shootoutHighlights,
  shootoutKickParts,
  type ShootoutPicks,
  shootoutScene,
  type ShootoutSpot,
  shootoutState,
  shootoutWaiting,
  SHOT_AT,
  simActorAt,
  simFrameSvg,
  simPlaylist,
  simSoundCues,
  wordsFromMs,
} from './index';

const L: ShootoutSpot = 'low_left';
const R: ShootoutSpot = 'low_right';
const five = (s: ShootoutSpot) => Array<ShootoutSpot>(5).fill(s);
/** The challenger always shoots and dives left; `goals` decides which of the friend's answers beat that. */
const first = { shots: five(L), dives: five(L) };
/** Answers in order: a dive for the challenger's shot, then a shot. `saved`: did they save it; `scored`: did they score. */
const answers = (rounds: [saved: boolean, scored: boolean][]) => rounds.flatMap(([saved, scored]): ShootoutSpot[] => [saved ? L : R, scored ? R : L]);
const picks = (firstAnswers: ShootoutSpot[], second: ShootoutPicks['second'] = null, secondAnswers: ShootoutSpot[] = []): ShootoutPicks => ({ first, firstAnswers, second, secondAnswers });

describe('penalty shootout rules', () => {
  it('saves a shot only at the very spot it goes to', () => {
    for (const shot of SHOOTOUT_SPOTS) for (const dive of SHOOTOUT_SPOTS) expect(isSaved(shot, dive)).toBe(shot === dive);
    expect(isClose('low_left', 'high_left')).toBe(true);
    expect(isClose('high_right', 'low_right')).toBe(true);
    expect(isClose('low_left', 'low_left')).toBe(false);
    expect(isClose('low_left', 'high_right')).toBe(false);
    expect(isClose('middle', 'low_left')).toBe(false);
    expect(isClose('low_left', 'middle')).toBe(false);
  });

  it('starts with the friend diving for the challenger’s first shot', () => {
    expect(shootoutState(picks([]))).toEqual({ kicks: [], challenger: 0, friend: 0, stage: 'answer', turn: 'friend', winner: null });
    const s = shootoutState(picks([R]));
    expect(s.kicks).toEqual([{ n: 0, by: 'challenger', shot: L, dive: R, goal: true }]);
    expect(s).toMatchObject({ challenger: 1, friend: 0, stage: 'answer', turn: 'friend' });
    expect(shootoutState(picks([R, R])).kicks[1]).toEqual({ n: 1, by: 'friend', shot: R, dive: L, goal: true });
  });

  it('is over as soon as one of them can’t be caught', () => {
    // Three saved and three scored: 0–3 with two kicks each to come.
    const three = answers([[true, true], [true, true], [true, true]]);
    const over = shootoutState(picks(three));
    expect(over).toMatchObject({ stage: 'over', winner: 'friend', challenger: 0, friend: 3 });
    expect(over.kicks).toHaveLength(6);
    // One kick earlier, 0–2 with three to come for the challenger… two after this one: still open.
    expect(shootoutState(picks(three.slice(0, 5))).stage).toBe('answer');
    // Answers after the end change nothing.
    expect(shootoutState(picks([...three, R, R]))).toEqual(over);
  });

  it('goes the full five when it is close, and the last kick settles it', () => {
    const s = shootoutState(picks(answers([[false, true], [false, true], [false, true], [false, true], [false, false]])));
    expect(s).toMatchObject({ stage: 'over', winner: 'challenger', challenger: 5, friend: 4 });
    expect(s.kicks).toHaveLength(10);
  });

  it('level after five: the friend seals five more, then the challenger answers', () => {
    const level = answers(Array.from({ length: 5 }, () => [false, true] as [boolean, boolean]));
    expect(shootoutState(picks(level))).toMatchObject({ stage: 'seal', turn: 'friend', challenger: 5, friend: 5, winner: null });
    const second = { shots: five(R), dives: five(R) };
    expect(shootoutState(picks(level, second))).toMatchObject({ stage: 'answer', turn: 'challenger' });
    // The challenger shoots right, where the friend's keeper goes: saved. Then dives left: the friend scores.
    const one = shootoutState(picks(level, second, [R]));
    expect(one.kicks[10]).toEqual({ n: 10, by: 'challenger', shot: R, dive: R, goal: false });
    expect(one).toMatchObject({ stage: 'answer', turn: 'challenger' });
    expect(shootoutState(picks(level, second, [R, L]))).toMatchObject({ stage: 'over', winner: 'friend', challenger: 5, friend: 6 });
    // Both score: another round.
    expect(shootoutState(picks(level, second, [L, L]))).toMatchObject({ stage: 'answer', turn: 'challenger', challenger: 6, friend: 6 });
    // Level to the very end: a draw.
    expect(shootoutState(picks(level, second, Array<ShootoutSpot>(10).fill(L)))).toMatchObject({ stage: 'over', winner: null, challenger: 10, friend: 10 });
  });

  it('agrees with itself however the picks fall: one winner, never more kicks than there are', () => {
    let seed = 7;
    const any = (): ShootoutSpot => SHOOTOUT_SPOTS[(seed = (seed * 48271) % 2147483647) % 5]!;
    const many = (n: number) => Array.from({ length: n }, any);
    const ends = { challenger: 0, friend: 0, draw: 0 };
    for (let i = 0; i < 2000; i++) {
      const p = { first: { shots: many(5), dives: many(5) }, firstAnswers: many(10), second: { shots: many(5), dives: many(5) }, secondAnswers: many(10) };
      const s = shootoutState(p);
      expect(s.stage).toBe('over');
      expect(s.kicks.length).toBeLessThanOrEqual(20);
      expect(s.kicks.filter((k) => k.goal && k.by === 'challenger')).toHaveLength(s.challenger);
      expect(s.winner).toBe(s.challenger === s.friend ? null : s.challenger > s.friend ? 'challenger' : 'friend');
      ends[s.winner ?? 'draw']++;
    }
    // Neither side has the better of it, and draws are rare.
    expect(Math.abs(ends.challenger - ends.friend)).toBeLessThan(200);
    expect(ends.draw).toBeLessThan(200);
  });

  it('takes five shots and five dives, nothing else', () => {
    expect(createShootoutSchema.safeParse({ picks: first }).success).toBe(true);
    expect(createShootoutSchema.safeParse({ picks: { shots: five(L).slice(1), dives: five(L) } }).success).toBe(false);
    expect(createShootoutSchema.safeParse({ picks: { shots: [...five(L).slice(1), 'over_the_bar'], dives: five(L) } }).success).toBe(false);
  });
});

describe('penalty shootout on screen', () => {
  const state = shootoutState(picks(answers([[false, true], [true, false], [false, true], [false, true], [false, false]])));
  const parts = shootoutKickParts(state.kicks, 'friend');

  it('shows each kick from the viewer’s side, with the marks before it', () => {
    expect(parts[0]).toMatchObject({ by: 'villain', hero: [], villain: [] });
    expect(parts[1]).toMatchObject({ by: 'hero', hero: [], villain: [true] });
    expect(parts[4]).toMatchObject({ by: 'villain', hero: [true, false], villain: [true, false] });
    const end = shootoutEndPart(state.kicks, 'friend', state.winner);
    expect(end).toMatchObject({ kind: 'end', winner: 'villain' });
    expect(end.hero).toHaveLength(SHOOTOUT_KICKS);
    expect(shootoutEndPart(state.kicks, 'challenger', state.winner)).toMatchObject({ winner: 'hero' });
  });

  it('keeps the deciding kick and the saves when there isn’t room for every kick', () => {
    const three = shootoutHighlights(parts, 3);
    expect(three).toHaveLength(3);
    expect(three.at(-1)).toBe(parts.at(-1));
    // Kicks 3 and 4 (counted from 1) were both saved, in the second round.
    expect(three.slice(0, 2)).toEqual([parts[2], parts[3]]);
    expect(shootoutHighlights(parts, 20)).toBe(parts);
  });

  it('puts the keeper’s hands on every ball they save, and lands every other one in the goal', () => {
    for (const shot of SHOOTOUT_SPOTS)
      for (const dive of SHOOTOUT_SPOTS) {
        const scene = shootoutScene({ kind: 'kick', by: 'hero', shot, dive, hero: [], villain: [] }, 3);
        const at = scene.shootout!.at;
        const ball = scene.ball!.find((b) => b.t === at)!;
        const keeper = simActorAt(scene.actors[1]!, at);
        if (shot === dive) {
          expect(scene.shootout!.net).toBeUndefined();
          expect(Math.abs(ball.x - keeper.x), `${shot} reach`).toBeLessThan(200);
        } else expect([ball.x, ball.y]).toEqual(SHOT_AT[shot]);
      }
  });

  it('fits the scene it is given, short or long, and is heard: the strike, then the net or the gloves', () => {
    for (const ms of [1800, 2400, 3400, 5000]) {
      const goal = simPlaylist({ moment: 'penalty_miss', beat: 1, shootout: parts[0] }, ms);
      expect(goal).toHaveLength(1);
      const cues = simSoundCues(goal[0]!.scene, ms / 1000);
      const kick = cues.find((c) => c.kind === 'kick')!;
      const net = cues.find((c) => c.kind === 'net')!;
      expect(net.t).toBeGreaterThan(kick.t);
      expect(ms / 1000 - net.t, `${ms}: time to see it`).toBeGreaterThan(0.85);
      expect(cues.some((c) => c.kind === 'thud')).toBe(false);
      const saved = simSoundCues(simPlaylist({ moment: 'penalty_miss', beat: 1, shootout: parts[2] }, ms)[0]!.scene, ms / 1000);
      expect(saved.some((c) => c.kind === 'thud')).toBe(true);
      expect(saved.some((c) => c.kind === 'net')).toBe(false);
    }
  });

  const brand = { home: '#E30613', away: '#034694', homeLabel: null, awayLabel: null, language: 'en' as const };
  const frame = (scene: ReturnType<typeof shootoutScene>, T: number, language: 'en' | 'am' = 'en', names: { hero: string | null; villain: string | null } | null = { hero: 'Abel', villain: 'ሳራ' }) =>
    simFrameSvg(scene, T, 1080, 1920, { ...brand, language }, 's', { names });

  it('says GOAL or SAVED only once the ball is there, in the viewer’s language, and marks the board', () => {
    const goal = shootoutScene(parts[1]!, 3);
    const at = goal.shootout!.at;
    expect(frame(goal, at - 0.05)).not.toContain('GOAL!');
    expect(frame(goal, at + 0.6)).toContain('GOAL!');
    expect(frame(goal, at + 0.6, 'am')).toContain('ጎል!');
    expect(frame(shootoutScene(parts[2]!, 3), at + 0.6)).toContain('SAVED!');
    expect(frame(goal, at + 0.6)).toContain('Abel');
    expect(frame(goal, at + 0.6)).toContain('ሳራ');
    expect(frame(goal, at + 0.6)).toContain('SIMULATION');
  });

  it('keeps a kick’s caption and commentary back until the ball is there', () => {
    const kick = { moment: 'penalty', beat: 0, camera: 'match', shootout: { kind: 'kick', by: 'hero', shot: L, dive: R, hero: [null], villain: [] } } as unknown as Parameters<typeof simPlaylist>[0];
    for (const ms of [1500, 1900, 2400, 3400, 6000]) {
      const [part] = simPlaylist(kick, ms, null);
      expect(Math.abs(wordsFromMs(kick, ms) - part!.scene.shootout!.at * 1000)).toBeLessThan(1);
    }
    expect(wordsFromMs({ shootout: { kind: 'end', winner: 'hero', hero: [], villain: [] } }, 3400)).toBe(0);
    expect(wordsFromMs({}, 3400)).toBe(0);
    expect(wordsFromMs(null, 3400)).toBe(0);
    // Called as it lands, on into the next run-up; a long one starts sooner, to be said in full.
    expect(callFromMs(1220, 1500, 2400, 1220)).toBe(1220);
    expect(callFromMs(1220, 1500, 2400, 0)).toBe(900);
    expect(callFromMs(1220, 5000, 2400, 0)).toBe(0);
  });

  it('names the winner, or says it is level; someone who left is only a friend', () => {
    const end = shootoutScene({ kind: 'end', winner: 'villain', hero: [true], villain: [true, true] });
    expect(frame(end, 1.5)).toContain('ሳራ WINS!');
    expect(frame(end, 1.5, 'en', { hero: 'Abel', villain: null })).toContain('FRIEND WINS!');
    expect(frame(end, 1.5, 'am', { hero: 'Abel', villain: null })).toContain('አሸናፊ፦ ጓደኛ');
    expect(frame(shootoutScene({ kind: 'end', winner: null, hero: [], villain: [] }), 1.5)).toContain('ALL LEVEL!');
  });

  it('waits for a pick without giving anything away', () => {
    const waiting = frame(shootoutWaiting('hero', { hero: [true], villain: [] }), 4);
    expect(waiting).not.toMatch(/GOAL!|SAVED!/);
    expect(waiting).toContain('Abel');
  });

  it('is kept with a scene, and dropped by scenes that never had one', () => {
    const sim = { moment: 'penalty_miss', beat: 1, camera: 'match', shootout: parts[3] };
    expect(sceneSimulationSchema.parse(sim)).toEqual(sim);
    expect(sceneSimulationSchema.parse({ moment: 'penalty_miss', beat: 1 })).toEqual({ moment: 'penalty_miss', beat: 1, camera: 'match' });
    expect(sceneSimulationSchema.safeParse({ ...sim, shootout: { kind: 'kick', by: 'hero' } }).success).toBe(false);
  });
});
