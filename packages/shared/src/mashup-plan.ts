import type { Language, Transition } from './constants';
import { AGAIN_LINES, CATEGORY_LINES, CHAOS_ENDINGS, CHAOS_LINES, OPPOSITE_PAIRS, RECORDING_LINES, SIMILAR_PAIRS } from './mashup-captions';
import {
  clampClip,
  type ClipEffect,
  type ClipSound,
  clipsTotalMs,
  type ComedyLevel,
  type Emotion,
  FREEZE_MS,
  type MashupMode,
  MAX_CLIP_CAPTION,
  MAX_CLIPS,
  MIN_CLIP_MS,
  type Moment,
  type MomentCategory,
  movingMs,
  type RecordingRole,
  type SourceType,
  type StoryRole,
  type TimelineClipInput,
} from './mashup';

/**
 * Which moments go together, and in what order. The three modes pull in different
 * directions over the same moments: Similar puts the most alike side by side, Opposite the
 * least alike as expectation and reality, Chaotic keeps changing the subject, faster and
 * faster, and comes back to a running joke. Used as it is when no AI writes the plan, and
 * as the draft the AI starts from when one does.
 */

export interface PlanSource {
  id: string;
  type: SourceType;
  role: RecordingRole | null;
  durationMs: number;
}
export interface PlanInput {
  moments: Moment[];
  sources: PlanSource[];
  mode: MashupMode;
  comedy: ComedyLevel;
  targetMs: number;
  language: Language;
  /** Another number, another arrangement of the same moments. */
  seed: number;
}
/** Why a clip stands where it stands. */
export type ClipReason = 'opening' | 'alike' | 'contrast' | 'surprise' | 'running_joke' | 'own_words' | 'closing' | 'again';
export type PlannedClip = TimelineClipInput & { momentId: string; reason: ClipReason };

/* ------------------------------------------------ how moments relate */

const FAMILY: Record<MomentCategory, string> = {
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

const energy = (m: Moment) => 0.5 * m.signals.loudness + 0.3 * m.signals.burst + 0.2 * m.signals.motion;
/** How much a moment has going for it, 0–1. */
export const strength = (m: Moment) => 0.55 * (m.comedy / 100) + 0.3 * energy(m) + 0.15 * (m.confidence / 100);
/** Which of two opposites is the hope, and which the reality. */
function brightness(m: Moment) {
  const said = (BRIGHT[m.category] ?? 0) + (BRIGHT_MOOD[m.emotion] ?? 0);
  return said || 0.5 * m.signals.loudness + 0.5 * m.signals.pitch;
}
/** What a reaction is best put after: funny, and better still embarrassing. */
const embarrassing = (m: Moment) => strength(m) + (['mistake', 'miss', 'funny_movement', 'unexpected', 'foul'].includes(m.category) ? 0.4 : 0);

function random(seed: number) {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------ the plan */

/** A place in the video before its length and words are settled. */
interface Slot {
  m: Moment;
  wantMs: number;
  transition: Transition;
  role: StoryRole;
  reason: ClipReason;
  speed: 0.5 | 0.75 | 1 | 1.5 | 2;
  effect: ClipEffect;
  sound: ClipSound;
  caption: string;
  /** The creator's own words: cut last. */
  own?: boolean;
  /** The two clips of a pair stay or go together. */
  pair?: number;
}
const slot = (m: Moment, wantMs: number, role: StoryRole, reason: ClipReason, over: Partial<Slot> = {}): Slot => ({ m, wantMs, role, reason, transition: 'cut', speed: 1, effect: 'none', sound: 'none', caption: '', ...over });
const lengthOf = (m: Moment) => m.endMs - m.startMs;
/** The longest a slot can run on its moment. */
const roomOf = (s: Pick<Slot, 'm' | 'speed' | 'effect'>) => Math.floor(lengthOf(s.m) / s.speed) + (s.effect === 'freeze' ? FREEZE_MS : 0);

/** The stretch of a moment a clip shows: around its heart, a little more before than after. */
export function windowIn(m: Pick<Moment, 'startMs' | 'endMs' | 'peakMs'>, spanMs: number): number {
  const from = m.peakMs - spanMs * 0.6;
  return Math.max(0, Math.round(Math.min(Math.max(from, m.startMs), Math.max(m.startMs, m.endMs - spanMs))));
}

/** Pairs by how well they go together, each moment once, every source used if it can be. */
function pairUp(moments: Moment[], count: number, relation: (a: Moment, b: Moment) => number, r: () => number): [Moment, Moment][] {
  const all: { a: Moment; b: Moment; score: number }[] = [];
  for (let i = 0; i < moments.length; i++)
    for (let j = i + 1; j < moments.length; j++) {
      const [a, b] = [moments[i]!, moments[j]!];
      all.push({ a, b, score: relation(a, b) + 0.35 * (strength(a) + strength(b)) + (a.sourceId !== b.sourceId ? 0.25 : 0) + 0.12 * r() });
    }
  const out: [Moment, Moment][] = [];
  const used = new Set<string>();
  const seen = new Set<string>();
  while (out.length < count) {
    let best: (typeof all)[number] | null = null;
    let top = -1;
    for (const p of all) {
      if (used.has(p.a.id) || used.has(p.b.id)) continue;
      const score = p.score + (seen.has(p.a.sourceId) ? 0 : 0.2) + (seen.has(p.b.sourceId) ? 0 : 0.2);
      if (score > top) [best, top] = [p, score];
    }
    if (!best) break;
    out.push([best.a, best.b]);
    for (const m of [best.a, best.b]) {
      used.add(m.id);
      seen.add(m.sourceId);
    }
  }
  return out;
}

/** A strong pair to open with, the strongest to end on, the rest growing between them. */
function dramatic<T>(items: T[], worth: (t: T) => number): T[] {
  const up = [...items].sort((a, b) => worth(a) - worth(b));
  return up.length < 3 ? up : [up[up.length - 2]!, ...up.slice(0, -2), up[up.length - 1]!];
}

const TYPICAL_MS: Record<MashupMode, number> = { similar: 2800, opposite: 3000, chaotic: 1700 };

function alikeSlots(main: Moment[], n: number, input: PlanInput, r: () => number): Slot[] {
  const order = new Map(input.sources.map((s, i) => [s.id, i]));
  const chosen = dramatic(pairUp(main, Math.max(1, Math.floor(n / 2)), similarity, r), ([a, b]) => strength(a) + strength(b));
  return chosen.flatMap(([a, b], i) => {
    const last = i === chosen.length - 1;
    // The two sources keep their sides through the video; the last pair ends on the funnier one.
    const [x, y] = last ? (strength(a) <= strength(b) ? [a, b] : [b, a]) : (order.get(a.sourceId) ?? 0) <= (order.get(b.sourceId) ?? 0) ? [a, b] : [b, a];
    return [
      slot(x, TYPICAL_MS.similar, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : 'alike', { transition: 'slide', pair: i }),
      // A straight cut from one to the other: the eye sees the same thing twice.
      slot(y, TYPICAL_MS.similar, last ? 'punchline' : 'twist', 'alike', { pair: i, sound: input.comedy >= 2 ? 'pop' : 'none', effect: last && input.comedy >= 2 ? 'zoom' : 'none' }),
    ];
  });
}

function contrastSlots(main: Moment[], n: number, input: PlanInput, r: () => number): Slot[] {
  const chosen = dramatic(pairUp(main, Math.max(1, Math.floor(n / 2)), contrast, r), ([a, b]) => contrast(a, b) + strength(a) + strength(b));
  return chosen.flatMap(([a, b], i) => {
    const last = i === chosen.length - 1;
    const [hope, reality] = brightness(a) >= brightness(b) ? [a, b] : [b, a];
    return [
      slot(hope, TYPICAL_MS.opposite * 0.9, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : 'contrast', { transition: 'fade', pair: i }),
      slot(reality, TYPICAL_MS.opposite * 1.1, last ? 'punchline' : 'twist', 'contrast', {
        transition: 'wipe',
        pair: i,
        sound: input.comedy >= 2 ? (last ? 'groan' : 'boing') : 'none',
        effect: last ? (input.comedy >= 2 ? 'freeze' : 'none') : input.comedy === 3 ? 'zoom' : 'none',
      }),
    ];
  });
}

const CHAOS_SOUNDS: ClipSound[] = ['whistle', 'boing', 'honk', 'pop', 'drum'];

function chaosSlots(main: Moment[], n: number, input: PlanInput, r: () => number): Slot[] {
  const byStrength = [...main].sort((a, b) => strength(b) - strength(a));
  // Ends on a quiet, funny one after all the noise; opens on the strongest of the rest.
  const last = main.length > 2 ? [...main].sort((a, b) => b.comedy / 100 + 0.5 * (1 - b.signals.loudness) - (a.comedy / 100 + 0.5 * (1 - a.signals.loudness)))[0]! : byStrength[1]!;
  const hook = byStrength.find((m) => m !== last)!;
  const left = new Set(main.filter((m) => m !== last && m !== hook));
  const seen = new Set([hook.sourceId, last.sourceId]);
  const middle: Moment[] = [];
  let prev = hook;
  while (left.size && middle.length < n - 2) {
    const next = [...left]
      .map((m) => ({ m, score: 0.4 * strength(m) + 0.6 * (1 - similarity(prev, m)) + (m.sourceId !== prev.sourceId ? 0.35 : 0) + (seen.has(m.sourceId) ? 0 : 0.3) + 0.2 * r() }))
      .reduce((a, b) => (b.score > a.score ? b : a)).m;
    left.delete(next);
    middle.push(next);
    seen.add(next.sourceId);
    prev = next;
  }
  const total = middle.length + 2;
  const tricks = input.comedy >= 2;
  const out = [slot(hook, TYPICAL_MS.chaotic * 1.4, 'hook', 'opening')];
  middle.forEach((m, i) => {
    // Shorter and shorter towards the end.
    const at = (i + 1) / total;
    out.push(
      slot(m, TYPICAL_MS.chaotic * (1.25 - 0.55 * at), i === middle.length - 1 ? 'twist' : 'build', 'surprise', {
        transition: i % 4 === 3 ? 'zoom' : 'cut',
        speed: tricks && i % 3 === 1 ? 1.5 : 1,
        effect: tricks && i % 3 === 0 ? 'zoom' : 'none',
        sound: tricks && (i % 2 === 0 || input.comedy === 3) ? CHAOS_SOUNDS[Math.floor(r() * CHAOS_SOUNDS.length)]! : 'none',
      }),
    );
  });
  // The running joke: the opening again, for a second, when nobody expects it.
  if (tricks && middle.length >= 4) out.splice(Math.ceil(out.length * 0.6), 0, slot(hook, 1100, 'build', 'running_joke', { effect: 'zoom', sound: 'boing' }));
  out.push(slot(last, TYPICAL_MS.chaotic * 1.6, 'punchline', 'closing', { effect: tricks ? 'freeze' : 'none', sound: tricks ? 'drum' : 'none' }));
  return out;
}

/** The creator's own recordings, each where it does its job. */
function placeRecordings(slots: Slot[], own: { m: Moment; role: RecordingRole }[], wantMs: number): Slot[] {
  const out = [...slots];
  const make = (o: (typeof own)[number], role: StoryRole) => slot(o.m, Math.min(lengthOf(o.m), wantMs), role, 'own_words', { own: true });
  const of = (role: RecordingRole) => own.filter((o) => o.role === role);
  // A reaction comes right after what it reacts to: the most embarrassing moment first.
  const targets = slots.filter((s) => s.reason !== 'running_joke').sort((a, b) => embarrassing(b.m) - embarrassing(a.m));
  of('reaction').forEach((o, i) => {
    const after = targets[i % Math.max(1, targets.length)];
    out.splice(after ? out.indexOf(after) + 1 : out.length, 0, make(o, 'reaction'));
  });
  of('roast').forEach((o) => out.splice(Math.max(1, out.length - 1), 0, make(o, 'twist')));
  of('commentary').forEach((o, i) => out.splice(Math.min(out.length, 2 + i * 3), 0, make(o, 'build')));
  of('outro').forEach((o) => out.push(make(o, 'outro')));
  of('intro').reverse().forEach((o) => out.unshift(make(o, 'intro')));
  return out;
}

/** Settles the lengths: the video as long as asked for, no clip past its moment. Drops the weakest clips when there are too many. */
function settle(slots: Slot[], targetMs: number, keep: number): (Slot & { durationMs: number })[] {
  const list = slots.map((s) => ({ ...s, durationMs: Math.round(Math.min(s.wantMs, roomOf(s))) }));
  const floor = (s: (typeof list)[number]) => Math.min(roomOf(s), s.effect === 'freeze' ? MIN_CLIP_MS + FREEZE_MS : MIN_CLIP_MS);
  const least = () => clipsTotalMs(list.map((s) => ({ ...s, durationMs: floor(s) })));
  while (list.length > keep && least() > targetMs) {
    const film = list.filter((s) => !s.own);
    const [first, last] = [film[0], film[film.length - 1]];
    const inner = film.filter((s) => s !== first && s !== last && (s.pair === undefined || (s.pair !== first!.pair && s.pair !== last!.pair)));
    const out = inner.length ? inner.reduce((a, b) => (strength(b.m) < strength(a.m) ? b : a)) : list.find((s) => s.own);
    if (!out) break;
    for (const s of list.filter((x) => x === out || (out.pair !== undefined && x.pair === out.pair))) list.splice(list.indexOf(s), 1);
  }
  for (let round = 0; round < 12; round++) {
    const over = clipsTotalMs(list) - targetMs;
    if (Math.abs(over) < 30) break;
    // Too long: everything gives a little (one's own words last). Too short: whoever has room takes more.
    const movable = list.filter((s) => (over > 0 ? s.durationMs > floor(s) && !(s.own && round < 6) : s.durationMs < roomOf(s) && s.reason !== 'running_joke'));
    if (!movable.length) {
      if (over > 0 && round < 6) continue;
      break;
    }
    const sum = movable.reduce((n, s) => n + s.durationMs, 0);
    for (const s of movable) s.durationMs = Math.round(Math.min(roomOf(s), Math.max(floor(s), s.durationMs - (over * s.durationMs) / sum)));
  }
  return list;
}

/** Hands out each caption once, sharp ones only at their comedy level. */
function captioner(input: PlanInput, r: () => number) {
  const { language, comedy } = input;
  const used = new Set<string>();
  const draw = <T extends readonly [ComedyLevel, string, ...string[]]>(list: readonly T[] | undefined): T | null => {
    const left = (list ?? []).filter((x) => x[0] <= comedy && !used.has(x[1]));
    if (!left.length) return null;
    // Prefer the level asked for over milder ones.
    const best = left.filter((x) => x[0] === comedy);
    const from = best.length && r() < 0.65 ? best : left;
    const one = from[Math.floor(r() * from.length)]!;
    used.add(one[1]);
    return one;
  };
  return {
    pair: () => {
      const p = draw(input.mode === 'opposite' ? OPPOSITE_PAIRS[language] : SIMILAR_PAIRS[language]);
      return p ? ([p[1], p[2]] as const) : null;
    },
    about: (m: Moment) => (m.evidence === 'signals' || m.confidence < 50 ? null : (draw(CATEGORY_LINES[language][m.category])?.[1] ?? null)),
    chaos: () => draw(CHAOS_LINES[language])?.[1] ?? '',
    ending: () => draw(CHAOS_ENDINGS[language])?.[1] ?? '',
    recording: (role: RecordingRole) => draw(RECORDING_LINES[language][role])?.[1] ?? '',
  };
}

/** Words that were said, short enough to read as a caption. */
const spoken = (m: Moment) => (m.transcript.trim().length <= MAX_CLIP_CAPTION ? m.transcript.trim() : '');

function writeCaptions(slots: Slot[], own: { m: Moment; role: RecordingRole }[], input: PlanInput, r: () => number) {
  const say = captioner(input, r);
  const role = new Map(own.map((o) => [o.m.id, o.role]));
  const film = slots.filter((s) => !role.has(s.m.id));
  if (input.mode === 'chaotic') {
    film.forEach((s, i) => {
      const last = i === film.length - 1;
      if (s.reason === 'running_joke') return;
      // Not every clip talks: at the light level every other one is left alone.
      s.caption = say.about(s.m) ?? (last ? say.ending() : input.comedy > 1 || i % 2 === 0 ? say.chaos() : '');
    });
  } else {
    const ids = [...new Set(film.map((s) => s.pair))];
    ids.forEach((id, i) => {
      const [a, b] = film.filter((s) => s.pair === id);
      const p = say.pair();
      if (p && a && b) [a.caption, b.caption] = p;
      // The last word goes to what is known about the last clip.
      if (b && i === ids.length - 1) b.caption = (input.comedy >= 2 ? say.about(b.m) : null) ?? b.caption;
    });
  }
  for (const s of slots) {
    const as = role.get(s.m.id);
    if (as) s.caption = spoken(s.m) || say.recording(as);
  }
}

/** The whole plan, or an empty list when there is nothing to cut from. */
export function planMashup(input: PlanInput): PlannedClip[] {
  const r = random(input.seed);
  const source = new Map(input.sources.map((s) => [s.id, s]));
  const usable = input.moments.filter((m) => !m.hidden && source.has(m.sourceId) && lengthOf(m) >= MIN_CLIP_MS);
  if (!usable.length) return [];
  const isOwn = (m: Moment) => source.get(m.sourceId)!.type === 'recording';
  const film = usable.filter((m) => !isOwn(m));
  // One stretch of each recording: the creator chose what it is for. (Only recordings: then they are the film.)
  const own = film.length
    ? input.sources.flatMap((s) => {
        const best = usable.filter((m) => m.sourceId === s.id && isOwn(m)).sort((a, b) => strength(b) + lengthOf(b) / 20_000 - (strength(a) + lengthOf(a) / 20_000))[0];
        return best ? [{ m: best, role: s.role ?? ('reaction' as const) }] : [];
      })
    : [];
  const main = film.length ? film : usable;
  const ownMs = own.length ? Math.min(6000, Math.max(1200, (input.targetMs * 0.45) / own.length)) : 0;
  const filmMs = Math.max(input.targetMs * 0.4, input.targetMs - own.reduce((n, o) => n + Math.min(lengthOf(o.m), ownMs), 0));
  const n = Math.min(MAX_CLIPS - own.length, Math.max(2, Math.round(filmMs / (TYPICAL_MS[input.mode] * (input.mode === 'chaotic' && input.comedy === 3 ? 0.85 : 1)))));

  let slots: Slot[];
  if (main.length === 1) {
    // One moment: shown, then shown again slowly.
    const m = main[0]!;
    slots = [slot(m, 5000, 'hook', 'opening', { caption: AGAIN_LINES[input.language][0] }), slot(m, 6000, 'punchline', 'again', { speed: 0.5, effect: 'zoom', caption: AGAIN_LINES[input.language][1] })];
  } else slots = (input.mode === 'similar' ? alikeSlots : input.mode === 'opposite' ? contrastSlots : chaosSlots)(main, n, input, r);

  const settled = settle(placeRecordings(slots, own, ownMs), input.targetMs, Math.min(2 + own.length, slots.length + own.length));
  if (main.length > 1) writeCaptions(settled, own, input, r);
  else writeCaptions(settled.filter((s) => s.own), own, input, r);
  return finish(settled, source);
}

/** Settled places as clips, each cut around its moment's heart. */
function finish(settled: (Slot & { durationMs: number })[], source: Map<string, PlanSource>): PlannedClip[] {
  return settled.map((s, i) => {
    const span = Math.round(movingMs({ durationMs: s.durationMs, effect: s.effect }) * s.speed);
    const clip: PlannedClip = {
      sourceId: s.m.sourceId,
      momentId: s.m.id,
      fromMs: windowIn(s.m, span),
      durationMs: Math.max(MIN_CLIP_MS, s.durationMs),
      caption: s.caption,
      transition: i === 0 ? 'cut' : s.transition,
      speed: s.speed,
      effect: s.effect,
      sound: s.sound,
      volume: 1,
      fit: 'fill',
      role: s.role,
      reason: s.reason,
    };
    return clampClip(clip, source.get(s.m.sourceId)!.durationMs);
  });
}

/** What a writer (an AI) decided about one clip: which moment, for what, for how long, and the words on it. */
export interface PlanPick {
  momentId: string;
  role: StoryRole;
  caption: string;
  seconds: number;
}

/**
 * A writer's order and words, made into clips the same way as the app's own plan: the
 * lengths settled to the video's, the mode's transitions and tricks, the creator's own
 * recordings kept whole for longest. Moments it doesn't know are left out.
 */
export function planFrom(input: PlanInput, picks: PlanPick[], tricks: PlannedClip[]): PlannedClip[] {
  const source = new Map(input.sources.map((s) => [s.id, s]));
  const moments = new Map(input.moments.filter((m) => !m.hidden && source.has(m.sourceId)).map((m) => [m.id, m]));
  const known = picks.flatMap((p) => (moments.has(p.momentId) ? [{ ...p, m: moments.get(p.momentId)! }] : [])).slice(0, MAX_CLIPS);
  const last = known.length - 1;
  const slots = known.map(({ m, role, caption, seconds }, i) => {
    const own = source.get(m.sourceId)!.type === 'recording';
    // The tricks the app's own plan gives this moment, or one in the same part of the story.
    const like = own ? undefined : (tricks.find((t) => t.momentId === m.id) ?? tricks.find((t) => t.role === role));
    const between: Transition = input.mode === 'chaotic' || own ? 'cut' : input.mode === 'similar' ? (role === 'setup' ? 'slide' : 'cut') : role === 'twist' || role === 'punchline' ? 'wipe' : 'fade';
    return slot(m, Math.min(8, Math.max(1, seconds)) * 1000, role, own ? 'own_words' : i === last ? 'closing' : 'surprise', {
      caption: caption.slice(0, MAX_CLIP_CAPTION),
      transition: like?.transition ?? between,
      speed: like?.speed ?? 1,
      effect: i === last && input.comedy >= 2 && !own ? 'freeze' : (like?.effect ?? 'none'),
      sound: like?.sound ?? 'none',
      own,
    });
  });
  return finish(settle(slots, input.targetMs, Math.min(2, slots.length)), source);
}

/**
 * Other moments for a clip's place, the best first: judged against the clip before it, the
 * way the mode puts clips together. Ones already in the video come last.
 */
export function alternatives(clips: { momentId: string | null }[], index: number, moments: Moment[], mode: MashupMode): Moment[] {
  const now = clips[index]?.momentId ?? null;
  const used = new Set(clips.map((c) => c.momentId));
  const before = moments.find((m) => m.id === clips[index - 1]?.momentId) ?? null;
  const fit = (m: Moment) => {
    const with_ = !before ? 0 : mode === 'similar' ? similarity(before, m) : mode === 'opposite' ? contrast(before, m) : 1 - similarity(before, m);
    return with_ + 0.5 * strength(m) + (before && before.sourceId !== m.sourceId ? 0.2 : 0) - (used.has(m.id) ? 10 : 0);
  };
  return moments.filter((m) => m.id !== now && !m.hidden).sort((a, b) => fit(b) - fit(a));
}
