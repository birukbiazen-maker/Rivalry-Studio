/**
 * The penalty shootout: two friends, five kicks each. One seals their shots and dives in
 * advance, the other answers them kick by kick, so neither sees what is coming. There is no
 * luck in it: the keeper saves a shot by going to exactly the spot it is aimed at.
 *
 * Level after five each, it goes to sudden death the other way round: the second fan seals
 * five more and the first answers them. Level after those too, it stays a draw.
 */
import { z } from 'zod';
import { ASPECT_RATIO_KEYS, type AspectRatio, LANGUAGES } from './constants';

/** Where a shot goes and where a keeper dives, as seen on the screen (from behind the shooter). */
export const SHOOTOUT_SPOTS = ['low_left', 'high_left', 'middle', 'high_right', 'low_right'] as const;
export type ShootoutSpot = (typeof SHOOTOUT_SPOTS)[number];
/** Kicks each in the shootout, and again in sudden death. */
export const SHOOTOUT_KICKS = 5;
/** How long a shootout nobody touches stays open. */
export const SHOOTOUT_OPEN_DAYS = 14;
export const SHOOTOUT_NAME_MAX = 24;

export const shootoutSpotSchema = z.enum(SHOOTOUT_SPOTS);
const five = z.array(shootoutSpotSchema).length(SHOOTOUT_KICKS);
/** What one fan seals in advance: five shots and five dives. */
export const sealedPicksSchema = z.object({ shots: five, dives: five });
export type SealedPicks = z.infer<typeof sealedPicksSchema>;

export const createShootoutSchema = z.object({
  picks: sealedPicksSchema,
  /** Someone on SceneAi to send it to; without one, only the link does. */
  friendId: z.string().min(1).max(64).nullish(),
  /** The shootout this is the rematch of: it goes to the other fan in it. */
  rematchOf: z.string().min(1).max(64).nullish(),
});
export type CreateShootoutInput = z.infer<typeof createShootoutSchema>;
export const joinShootoutSchema = z.object({
  /** What a visitor without an account wants to be called. */
  name: z.string().trim().max(SHOOTOUT_NAME_MAX).regex(/^[^\p{C}<>]*$/u, 'Use letters and numbers').nullish(),
});
export type JoinShootoutInput = z.infer<typeof joinShootoutSchema>;
export const shootoutKickSchema = z.object({
  /** Which kick this answers, counted from 0: asking twice answers it once. */
  n: z.number().int().min(0).max(SHOOTOUT_KICKS * 4 - 1),
  spot: shootoutSpotSchema,
});
export type ShootoutKickInput = z.infer<typeof shootoutKickSchema>;

/** What the video of a finished shootout is to be: its language and shape. */
export const shootoutVideoSchema = z.object({ language: z.enum(LANGUAGES), aspectRatio: z.enum(ASPECT_RATIO_KEYS as [AspectRatio, ...AspectRatio[]]).default('9:16') });
export type ShootoutVideoInput = z.infer<typeof shootoutVideoSchema>;

export type ShootoutSide = 'challenger' | 'friend';
export const otherSide = (s: ShootoutSide): ShootoutSide => (s === 'challenger' ? 'friend' : 'challenger');

/** Saved: the keeper went to that very spot. Close: the right side, at the wrong height. */
export const isSaved = (shot: ShootoutSpot, dive: ShootoutSpot) => shot === dive;
const sideOf = (s: ShootoutSpot) => (s === 'middle' ? 0 : s.endsWith('left') ? -1 : 1);
export const isClose = (shot: ShootoutSpot, dive: ShootoutSpot) => shot !== dive && shot !== 'middle' && sideOf(shot) === sideOf(dive);

/** One kick that has been taken. */
export interface ShootoutKick {
  n: number;
  /** Who shot (the other one was in goal). */
  by: ShootoutSide;
  shot: ShootoutSpot;
  dive: ShootoutSpot;
  goal: boolean;
}

/** Everything picked so far. The challenger seals `first`; the friend answers it, then seals `second`, which the challenger answers. */
export interface ShootoutPicks {
  first: SealedPicks;
  firstAnswers: ShootoutSpot[];
  second: SealedPicks | null;
  secondAnswers: ShootoutSpot[];
}

export interface ShootoutState {
  kicks: ShootoutKick[];
  challenger: number;
  friend: number;
  /** answer: `turn` picks the next kick; seal: level, so `turn` seals five more; over: `winner` won, or nobody (a draw). */
  stage: 'answer' | 'seal' | 'over';
  turn: ShootoutSide | null;
  winner: ShootoutSide | null;
}

/** Plays every pick made so far. The challenger's kick comes first in each round. */
export function shootoutState(p: ShootoutPicks): ShootoutState {
  const kicks: ShootoutKick[] = [];
  const score = { challenger: 0, friend: 0 };
  const done = (stage: ShootoutState['stage'], turn: ShootoutSide | null, winner: ShootoutSide | null = null): ShootoutState => ({ kicks, ...score, stage, turn, winner });
  const leader = (): ShootoutSide | null => (score.challenger === score.friend ? null : score.challenger > score.friend ? 'challenger' : 'friend');

  /** One set of five each: `answering` picks live against what the other sealed. Null when it was played to its end, level. */
  const set = (sealed: SealedPicks, answers: ShootoutSpot[], answering: ShootoutSide, from: number, over: (inSet: number) => boolean): ShootoutState | null => {
    for (let i = 0; i < SHOOTOUT_KICKS * 2; i++) {
      const by: ShootoutSide = i % 2 === 0 ? 'challenger' : 'friend';
      const answer = answers[i];
      if (!answer) return done('answer', answering);
      const round = Math.floor(i / 2);
      const [shot, dive] = by === answering ? [answer, sealed.dives[round]!] : [sealed.shots[round]!, answer];
      const goal = !isSaved(shot, dive);
      if (goal) score[by]++;
      kicks.push({ n: from + i, by, shot, dive, goal });
      if (over(i + 1)) return done('over', null, leader());
    }
    return null;
  };

  // Over as soon as one of them can't be caught any more.
  const settled = (taken: number) => {
    const left = { challenger: SHOOTOUT_KICKS - Math.ceil(taken / 2), friend: SHOOTOUT_KICKS - Math.floor(taken / 2) };
    return score.challenger > score.friend + left.friend || score.friend > score.challenger + left.challenger;
  };
  const five = set(p.first, p.firstAnswers, 'friend', 0, settled);
  if (five) return five;
  if (!p.second) return done('seal', 'friend');
  // Sudden death: over after the first round only one of them scores in.
  const more = set(p.second, p.secondAnswers, 'challenger', SHOOTOUT_KICKS * 2, (taken) => taken % 2 === 0 && !!leader());
  return more ?? done('over', null, null);
}

/* ------------------------------------------------------------------ on screen */

const marks = z.array(z.boolean()).max(SHOOTOUT_KICKS * 2);
/**
 * One part of a shootout as an animation: a kick, or how it ended. `hero` is the fan whose
 * video or screen it is. The marks are each side's kicks before this one: scored or not.
 */
export const shootoutPartSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('kick'), by: z.enum(['hero', 'villain']), shot: shootoutSpotSchema, dive: shootoutSpotSchema, hero: marks, villain: marks }),
  z.object({ kind: z.literal('end'), winner: z.enum(['hero', 'villain']).nullable(), hero: marks, villain: marks }),
]);
export type ShootoutPart = z.infer<typeof shootoutPartSchema>;
export type ShootoutKickPart = Extract<ShootoutPart, { kind: 'kick' }>;

/** The kicks as one of the two sees them, each with the marks before it. */
export function shootoutKickParts(kicks: ShootoutKick[], me: ShootoutSide): ShootoutKickPart[] {
  const hero: boolean[] = [];
  const villain: boolean[] = [];
  return kicks.map((k) => {
    const part: ShootoutKickPart = { kind: 'kick', by: k.by === me ? 'hero' : 'villain', shot: k.shot, dive: k.dive, hero: [...hero], villain: [...villain] };
    (k.by === me ? hero : villain).push(k.goal);
    return part;
  });
}

/** How it ended, as one of the two sees it. */
export function shootoutEndPart(kicks: ShootoutKick[], me: ShootoutSide, winner: ShootoutSide | null): ShootoutPart {
  const of = (side: ShootoutSide) => kicks.filter((k) => k.by === side).map((k) => k.goal);
  return { kind: 'end', winner: winner === null ? null : winner === me ? 'hero' : 'villain', hero: of(me), villain: of(otherSide(me)) };
}

/**
 * The kicks worth showing when there isn't room for all of them: the one that settled it,
 * then every save, then the latest goals. In the order they were taken.
 */
export function shootoutHighlights(parts: ShootoutKickPart[], max: number): ShootoutKickPart[] {
  if (parts.length <= max) return parts;
  const worth = (p: ShootoutKickPart, i: number) => (i === parts.length - 1 ? 1000 : isSaved(p.shot, p.dive) ? 500 : 0) + i;
  const kept = new Set(parts.map((p, i) => ({ i, w: worth(p, i) })).sort((a, b) => b.w - a.w).slice(0, Math.max(1, max)).map((x) => x.i));
  return parts.filter((_, i) => kept.has(i));
}
