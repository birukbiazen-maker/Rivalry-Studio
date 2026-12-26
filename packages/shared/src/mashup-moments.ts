import type { Emotion, Moment, MomentCategory } from './mashup';

/** What a moment is worth, and how two of them relate. Everything the planner decides starts here. */

/** Somebody said what it shows (an AI that watched it, or the creator), and is fairly sure. */
export const isKnown = (m: Pick<Moment, 'evidence' | 'confidence' | 'category'>) => m.evidence !== 'signals' && m.confidence >= 50 && m.category !== 'other';
export const lengthOf = (m: Pick<Moment, 'startMs' | 'endMs'>) => m.endMs - m.startMs;

export const FAMILY: Record<MomentCategory, string> = {
  goal: 'attack', miss: 'attack', penalty: 'attack', skill: 'attack', save: 'defence', tackle: 'defence', foul: 'defence', mistake: 'mishap', funny_movement: 'mishap', unexpected: 'mishap',
  celebration: 'people', player_reaction: 'people', coach_reaction: 'people', fan_reaction: 'people', referee: 'people', talking: 'people', other: 'other',
};
const pairs = <T extends string>(list: [T, T][]) => new Set(list.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
const OPPOSITE_EVENTS = pairs<MomentCategory>([
  ['goal', 'miss'], ['goal', 'save'], ['goal', 'mistake'], ['penalty', 'miss'], ['penalty', 'save'], ['skill', 'mistake'], ['skill', 'funny_movement'], ['skill', 'foul'],
  ['save', 'mistake'], ['tackle', 'foul'], ['celebration', 'miss'], ['celebration', 'mistake'], ['celebration', 'coach_reaction'], ['celebration', 'player_reaction'], ['celebration', 'referee'], ['talking', 'mistake'], ['talking', 'miss'],
]);
const OPPOSITE_MOODS = pairs<Emotion>([
  ['joy', 'despair'], ['joy', 'anger'], ['joy', 'shock'], ['pride', 'despair'], ['pride', 'shock'], ['pride', 'confusion'], ['calm', 'anger'], ['calm', 'shock'], ['calm', 'tension'],
]);
const BRIGHT: Partial<Record<MomentCategory, number>> = { goal: 1, skill: 1, celebration: 1, save: 0.6, penalty: 0.4, talking: 0.3, miss: -1, mistake: -1, foul: -0.7, funny_movement: -0.6, unexpected: -0.5, player_reaction: -0.4, coach_reaction: -0.4, referee: -0.3 };
const BRIGHT_MOOD: Partial<Record<Emotion, number>> = { joy: 1, pride: 0.9, calm: 0.1, tension: 0, confusion: -0.6, shock: -0.6, anger: -0.7, despair: -1 };

const words = (m: Moment) => new Set([...m.tags, ...m.description.split(/[^\p{L}\p{N}]+/u)].map((w) => w.toLowerCase()).filter((w) => w.length > 3));
function shared(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return null;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / Math.min(a.size, b.size);
}

/** How differently two moments look and sound, 0–1. */
function distance(a: Moment, b: Moment) {
  const d = (['loudness', 'motion', 'pitch', 'burst'] as const).map((k) => Math.abs(a.signals[k] - b.signals[k]));
  return Math.min(1, Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length) * 1.4);
}

function weigh(parts: ([weight: number, value: number] | null)[]) {
  const known = parts.filter((p) => p !== null);
  return known.reduce((s, [w, v]) => s + w * v, 0) / known.reduce((s, [w]) => s + w, 0);
}

/** How alike two moments are, 0–1: what happens, the mood, the words about them, how they look and sound. Unknowns don't count. */
export function similarity(a: Moment, b: Moment): number {
  const labelled = a.category !== 'other' && b.category !== 'other';
  const moods = a.emotion !== 'unknown' && b.emotion !== 'unknown';
  const w = shared(words(a), words(b));
  return weigh([
    labelled ? [0.4, a.category === b.category ? 1 : FAMILY[a.category] === FAMILY[b.category] ? 0.5 : 0] : null,
    moods ? [0.15, a.emotion === b.emotion ? 1 : 0] : null,
    w === null ? null : [0.15, w],
    [0.3, 1 - distance(a, b)],
  ]);
}

/** How opposite two moments are, 0–1: a goal and a miss, joy and despair, a roar and a silence. */
export function contrast(a: Moment, b: Moment): number {
  const labelled = a.category !== 'other' && b.category !== 'other';
  const moods = a.emotion !== 'unknown' && b.emotion !== 'unknown';
  return weigh([
    labelled ? [0.4, OPPOSITE_EVENTS.has(`${a.category}|${b.category}`) ? 1 : a.category === b.category ? 0 : 0.3] : null,
    moods ? [0.25, OPPOSITE_MOODS.has(`${a.emotion}|${b.emotion}`) ? 1 : a.emotion === b.emotion ? 0 : 0.3] : null,
    [0.35, distance(a, b)],
  ]);
}

/** How much goes on in it, 0–1. */
export const energy = (m: Moment) => 0.5 * m.signals.loudness + 0.3 * m.signals.burst + 0.2 * m.signals.motion;
/** How much a moment has going for it, 0–1. */
export const strength = (m: Moment) => 0.55 * (m.comedy / 100) + 0.3 * energy(m) + 0.15 * (m.confidence / 100);
/** Which of two opposites is the hope, and which the reality. */
export function brightness(m: Moment) {
  const said = (BRIGHT[m.category] ?? 0) + (BRIGHT_MOOD[m.emotion] ?? 0);
  return said || 0.5 * m.signals.loudness + 0.5 * m.signals.pitch;
}
/** What a reaction is best put after: funny, and better still embarrassing. */
export const embarrassing = (m: Moment) => strength(m) + (['mistake', 'miss', 'funny_movement', 'unexpected', 'foul'].includes(m.category) ? 0.4 : 0);

/** Numbers from 0 to 1 that look random and are the same for the same seed. */
export function random(seed: number) {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The stretch of a moment a clip shows: with its heart `at` this share of it, a little after the middle unless said otherwise. */
export function windowIn(m: Pick<Moment, 'startMs' | 'endMs' | 'peakMs'>, spanMs: number, at = 0.6): number {
  const from = m.peakMs - spanMs * at;
  return Math.max(0, Math.round(Math.min(Math.max(from, m.startMs), Math.max(m.startMs, m.endMs - spanMs))));
}

/** A close look at somebody: said so, or little grass in the picture. */
export const isPeople = (m: Moment) => (m.category === 'other' ? m.signals.pitch < 0.25 : FAMILY[m.category] === 'people');

const GLAD: Emotion[] = ['joy', 'pride'];
const HURT: Emotion[] = ['despair', 'shock', 'anger', 'confusion'];
const LAUGHABLE: MomentCategory[] = ['mistake', 'funny_movement', 'unexpected', 'miss'];
/**
 * How well a reaction answers what was just seen, 0–1: a laugh after a slip, a cheer after a
 * goal, a groan after a miss; a shout after noise and a silence after silence; or words about
 * the same thing. Before all that, something worth reacting to.
 */
export function reactionFit(reaction: Moment, to: Moment): number {
  const glad = GLAD.includes(reaction.emotion);
  const hurt = HURT.includes(reaction.emotion);
  const mood = glad
    ? to.category === 'goal' || to.category === 'celebration' || to.category === 'skill' || to.category === 'save' || LAUGHABLE.includes(to.category) ? 1 : 0.2
    : hurt
      ? ['miss', 'mistake', 'foul', 'referee', 'unexpected', 'penalty'].includes(to.category) || HURT.includes(to.emotion) ? 1 : 0.1
      : null;
  const heard = new Set(reaction.transcript.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
  const about = shared(heard, words(to));
  const fit = weigh([[0.45, Math.min(1, embarrassing(to) / 1.2)], mood === null || to.category === 'other' ? null : [0.35, mood], [0.2, 1 - Math.abs(energy(reaction) - energy(to))]]);
  return about ? Math.min(1, fit + 0.3 * Math.min(1, about * 2)) : fit;
}
