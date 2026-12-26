import type { Transition } from './constants';
import type { VideoLanguage } from './languages';
import {
  type CaptionLook,
  type ClipEffect,
  type ClipMark,
  type ClipSound,
  type ComedyLevel,
  type CommentaryStyle,
  lengthOnMs,
  type MashupMode,
  type Moment,
  type RecordingRole,
  type SourceType,
  type StoryRole,
  type TimelineClipInput,
  type VoicePlan,
} from './mashup';
import { suggestFor, varied } from './mashup-effects';
import type { FormatPace, PlanFormat, StoryArc } from './mashup-formats';
import { brightness, contrast, embarrassing, energy, FAMILY, isKnown, isPeople, lengthOf, similarity, strength } from './mashup-moments';

/**
 * The order of a video: which moment stands where, and what for. The three modes and the
 * eight story arcs of the formats each build their own; lengths and words come after.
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
  language: VideoLanguage;
  /** Another number, another arrangement of the same moments. */
  seed: number;
  /** Tells the story its way instead of the mode's. */
  format?: PlanFormat | null;
  voices?: VoicePlan;
  style?: CommentaryStyle;
}
/** Why a clip stands where it stands. */
export type ClipReason = 'opening' | 'alike' | 'contrast' | 'surprise' | 'running_joke' | 'own_words' | 'closing' | 'again' | 'quiet' | 'build_up' | 'your_turn' | 'counting' | 'meanwhile';
export type PlannedClip = TimelineClipInput & { momentId: string; reason: ClipReason };

/** A place in the video before its length and words are settled. */
export interface Slot {
  m: Moment;
  wantMs: number;
  transition: Transition;
  role: StoryRole;
  reason: ClipReason;
  speed: 0.5 | 0.75 | 1 | 1.5 | 2;
  effect: ClipEffect;
  sound: ClipSound;
  mark: ClipMark;
  replay: boolean;
  look: CaptionLook;
  caption: string;
  say: string;
  by: 'a' | 'b';
  /** The creator's own words: cut last. */
  own?: boolean;
  /** The two clips of a pair stay or go together. */
  pair?: number;
  /** A repeat (a teaser, an instant replay, the running joke): the first to go when time is short. */
  extra?: boolean;
}
export const slot = (m: Moment, wantMs: number, role: StoryRole, reason: ClipReason, over: Partial<Slot> = {}): Slot => ({
  m, wantMs, role, reason, transition: 'cut', speed: 1, effect: 'none', sound: 'none', mark: 'none', replay: false, look: 'plain', caption: '', say: '', by: 'a', ...over,
});
/** The longest a slot can run on its moment. */
export const roomOf = (s: Pick<Slot, 'm' | 'speed' | 'effect'>) => lengthOnMs(s, lengthOf(s.m));

/** What every part of the planner works with. */
export interface Story {
  input: PlanInput;
  format: PlanFormat | null;
  /** How long a clip of this story usually is. */
  typicalMs: number;
  tricks: boolean;
  /** What a moment is worth in this story: its strength, and more when it is what the format looks for. */
  worth: (m: Moment) => number;
  r: () => number;
}

const MODE_MS: Record<MashupMode, number> = { similar: 2800, opposite: 3000, chaotic: 1700 };
const ARC_MS: Record<StoryArc, number> = { setup_punchline: 3000, expectation_reality: 2700, buildup_unexpected: 2300, comparison: 2700, escalation: 2400, roast_battle: 3400, countdown: 3000, meanwhile: 2500 };
const PACE: Record<FormatPace, number> = { calm: 1.15, brisk: 1, frantic: 0.65 };

export function storyOf(input: PlanInput, r: () => number): Story {
  const format = input.format ?? null;
  return {
    input,
    format,
    typicalMs: format ? ARC_MS[format.arc] * PACE[format.pace] : MODE_MS[input.mode],
    tricks: format ? format.effects !== 'none' : input.comedy >= 2,
    worth: (m) => strength(m) + (format?.favours.includes(m.category) ? 0.45 : 0),
    r,
  };
}

/* ------------------------------------------------------------- choosing */

type Sides = [Moment[], Moment[]];
/** Pairs by how well they go together, each moment once, every source used if it can be. With `sides`, always one from each. */
function pairUp(moments: Moment[], count: number, relation: (a: Moment, b: Moment) => number, st: Story, sides: Sides | null = null): [Moment, Moment][] {
  const both = sides ? sides[0].flatMap((a) => sides[1].map((b) => [a, b] as const)) : moments.flatMap((a, i) => moments.slice(i + 1).map((b) => [a, b] as const));
  const all = both.map(([a, b]) => ({ a, b, score: relation(a, b) + 0.35 * (st.worth(a) + st.worth(b)) + (a.sourceId !== b.sourceId ? 0.25 : 0) + 0.12 * st.r() }));
  const out: [Moment, Moment][] = [];
  const used = new Set<string>();
  const seen = new Set<string>();
  while (out.length < count) {
    let best: (typeof all)[number] | null = null;
    let top = -Infinity;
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

/** The best `count` by `score`, from different sources as far as possible. */
function choose(from: Moment[], count: number, score: (m: Moment) => number, r: () => number): Moment[] {
  const left = new Map(from.map((m) => [m, score(m) + 0.1 * r()]));
  const seen = new Set<string>();
  const out: Moment[] = [];
  while (left.size && out.length < count) {
    const [best] = [...left].reduce((a, b) => (b[1] + (seen.has(b[0].sourceId) ? 0 : 0.2) > a[1] + (seen.has(a[0].sourceId) ? 0 : 0.2) ? b : a));
    left.delete(best);
    seen.add(best.sourceId);
    out.push(best);
  }
  return out;
}

/** A strong pair to open with, the strongest to end on, the rest growing between them. */
function dramatic<T>(items: T[], worth: (t: T) => number): T[] {
  const up = [...items].sort((a, b) => worth(a) - worth(b));
  return up.length < 3 ? up : [up[up.length - 2]!, ...up.slice(0, -2), up[up.length - 1]!];
}
const rising = (items: Moment[], st: Story) => [...items].sort((a, b) => st.worth(a) - st.worth(b));

/** The moments a format is about, and those nobody has named; all of them when there are too few. */
function wanted(main: Moment[], st: Story): Moment[] {
  const favours = st.format?.favours ?? [];
  const on = favours.length ? main.filter((m) => favours.includes(m.category) || !isKnown(m)) : main;
  return on.length >= Math.min(4, main.length) ? on : main;
}

/** Who stands against whom, or null when there is nobody on one of the sides. */
function sidesOf(main: Moment[], st: Story): Sides | null {
  const first = st.input.sources.find((s) => main.some((m) => m.sourceId === s.id))?.id;
  const on = st.format?.sides === 'people' ? isPeople : st.format?.sides === 'videos' ? (m: Moment) => m.sourceId === first : null;
  if (!on) return null;
  const sides: Sides = [main.filter(on), main.filter((m) => !on(m))];
  return sides[0].length && sides[1].length ? sides : null;
}

/** What leads up to a moment: calm, and best of all the same match just before. */
function leadUp(to: Moment, from: Iterable<Moment>, st: Story): Moment | null {
  let best: Moment | null = null;
  let top = -Infinity;
  for (const m of from) {
    const before = m.sourceId === to.sourceId && m.endMs <= to.startMs + 200;
    const score = 0.6 * (1 - energy(m)) + (before ? 0.5 : 0) - (FAMILY[m.category] === 'mishap' ? 0.3 : 0) + 0.1 * st.r();
    if (score > top) [best, top] = [m, score];
  }
  return best;
}

/** The same again, slowly. */
const again = (m: Moment, st: Story, over: Partial<Slot> = {}) => slot(m, st.typicalMs * 0.85, 'punchline', 'again', { speed: 0.5, replay: true, extra: true, ...over });

/* ------------------------------------------------------ the three modes */

function alikeSlots(main: Moment[], n: number, st: Story): Slot[] {
  const { input } = st;
  const order = new Map(input.sources.map((s, i) => [s.id, i]));
  const chosen = dramatic(pairUp(main, Math.max(1, Math.floor(n / 2)), similarity, st), ([a, b]) => strength(a) + strength(b));
  return chosen.flatMap(([a, b], i) => {
    const last = i === chosen.length - 1;
    // The two sources keep their sides through the video; the last pair ends on the funnier one.
    const [x, y] = last ? (strength(a) <= strength(b) ? [a, b] : [b, a]) : (order.get(a.sourceId) ?? 0) <= (order.get(b.sourceId) ?? 0) ? [a, b] : [b, a];
    return [
      slot(x, st.typicalMs, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : 'alike', { transition: 'slide', pair: i }),
      // A straight cut from one to the other: the eye sees the same thing twice.
      slot(y, st.typicalMs, last ? 'punchline' : 'twist', 'alike', { pair: i, sound: st.tricks ? 'pop' : 'none', effect: last && st.tricks ? 'zoom' : 'none' }),
    ];
  });
}

function contrastSlots(main: Moment[], n: number, st: Story): Slot[] {
  const chosen = dramatic(pairUp(main, Math.max(1, Math.floor(n / 2)), contrast, st), ([a, b]) => contrast(a, b) + strength(a) + strength(b));
  return chosen.flatMap(([a, b], i) => {
    const last = i === chosen.length - 1;
    const [hope, reality] = brightness(a) >= brightness(b) ? [a, b] : [b, a];
    return [
      slot(hope, st.typicalMs * 0.9, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : 'contrast', { transition: 'fade', pair: i }),
      slot(reality, st.typicalMs * 1.1, last ? 'punchline' : 'twist', 'contrast', {
        transition: 'wipe',
        pair: i,
        sound: st.tricks ? (last ? 'groan' : 'boing') : 'none',
        effect: last ? (st.tricks ? 'freeze' : 'none') : st.input.comedy === 3 ? 'zoom' : 'none',
      }),
    ];
  });
}

const CHAOS_SOUNDS: ClipSound[] = ['whistle', 'boing', 'honk', 'pop', 'drum'];

function chaosSlots(main: Moment[], n: number, st: Story): Slot[] {
  const { r, tricks, typicalMs } = st;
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
  const out = [slot(hook, typicalMs * 1.4, 'hook', 'opening')];
  middle.forEach((m, i) => {
    // Shorter and shorter towards the end.
    const at = (i + 1) / total;
    out.push(
      slot(m, typicalMs * (1.25 - 0.55 * at), i === middle.length - 1 ? 'twist' : 'build', 'surprise', {
        transition: i % 4 === 3 ? 'zoom' : 'cut',
        speed: tricks && i % 3 === 1 ? 1.5 : 1,
        effect: tricks && i % 3 === 0 ? 'zoom' : 'none',
        sound: tricks && (i % 2 === 0 || st.input.comedy === 3) ? CHAOS_SOUNDS[Math.floor(r() * CHAOS_SOUNDS.length)]! : 'none',
      }),
    );
  });
  // The running joke: the opening again, for a second, when nobody expects it.
  if (tricks && middle.length >= 4) out.splice(Math.ceil(out.length * 0.6), 0, slot(hook, 1100, 'build', 'running_joke', { effect: 'zoom', sound: 'boing', extra: true }));
  out.push(slot(last, typicalMs * 1.6, 'punchline', 'closing', { effect: tricks ? 'freeze' : 'none', sound: tricks ? 'drum' : 'none' }));
  return out;
}

/* ------------------------------------------------------ the eight arcs */

type Arc = (main: Moment[], n: number, st: Story) => Slot[];
/** The halves of a pair, one after the other. */
function halves(pairs: [Moment, Moment][], st: Story, reason: ClipReason, between: [Transition, Transition]): Slot[] {
  return pairs.flatMap(([a, b], i) => {
    const last = i === pairs.length - 1;
    return [
      slot(a, st.typicalMs * 0.95, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : reason, { transition: between[0], pair: i }),
      slot(b, st.typicalMs * 1.05, last ? 'punchline' : 'twist', reason, { transition: between[1], pair: i }),
    ];
  });
}

const ARCS: Record<StoryArc, Arc> = {
  /** Something calm, then what it was leading to, then the best one again slowly. */
  setup_punchline: (main, n, st) => {
    const jokes = rising(choose(wanted(main, st), Math.max(1, Math.min(Math.round(n / 2.4), Math.ceil(main.length / 2))), (m) => st.worth(m) + 0.3 * embarrassing(m), st.r), st);
    const left = new Set(main.filter((m) => !jokes.includes(m)));
    return jokes.flatMap((punch, i) => {
      const last = i === jokes.length - 1;
      const setup = leadUp(punch, left, st);
      if (setup) left.delete(setup);
      return [
        ...(setup ? [slot(setup, st.typicalMs * 0.9, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : 'quiet', { pair: i })] : []),
        slot(punch, st.typicalMs * 1.1, last ? 'punchline' : 'twist', 'surprise', { pair: i }),
        ...(last && st.tricks ? [again(punch, st)] : []),
      ];
    });
  },

  /** Hope, then what came of it. */
  expectation_reality: (main, n, st) => {
    const sides = sidesOf(main, st);
    // With sides, the first is always the hopeful one: our goal against their miss, never the other way round if it can be helped.
    const relation = sides ? (a: Moment, b: Moment) => contrast(a, b) + 0.8 * Math.max(-1, Math.min(1, (brightness(a) - brightness(b)) / 2)) : contrast;
    const chosen = dramatic(pairUp(main, Math.max(1, Math.floor(n / 2)), relation, st, sides), ([a, b]) => relation(a, b) + st.worth(a) + st.worth(b));
    return halves(sides ? chosen : chosen.map(([a, b]) => (brightness(a) >= brightness(b) ? [a, b] : [b, a])), st, 'contrast', ['fade', 'wipe']);
  },

  /** Ordinary, still ordinary, and then not. */
  buildup_unexpected: (main, n, st) => {
    const count = Math.max(1, Math.min(Math.round(n / 3), Math.ceil(main.length / 3)));
    const bursts = rising(choose(wanted(main, st), count, (m) => st.worth(m) + 0.5 * m.signals.burst, st.r), st);
    const left = new Set(main.filter((m) => !bursts.includes(m)));
    return bursts.flatMap((burst, i) => {
      const last = i === bursts.length - 1;
      const calm: Moment[] = [];
      while (calm.length < 2 && left.size > bursts.length - 1 - i) {
        const m = leadUp(burst, left, st)!;
        left.delete(m);
        calm.push(m);
      }
      calm.sort((a, b) => (a.sourceId === b.sourceId ? a.startMs - b.startMs : energy(a) - energy(b)));
      return [
        ...calm.map((m, k) => slot(m, st.typicalMs * (k === 0 ? 1.1 : 0.9), i + k === 0 ? 'hook' : k === 0 ? 'setup' : 'build', i + k === 0 ? 'opening' : 'build_up', { transition: k === 0 ? 'fade' : 'cut', effect: k > 0 && st.tricks ? 'zoom' : 'none', pair: i })),
        slot(burst, st.typicalMs * 1.1, last ? 'punchline' : 'twist', 'surprise', { pair: i }),
      ];
    });
  },

  /** The same from both, again and again, until they are not the same at all. */
  comparison: (main, n, st) => {
    const sides = sidesOf(main, st);
    const count = Math.max(1, Math.floor(n / 2));
    const [end] = pairUp(main, 1, contrast, st, sides);
    if (!end) return [];
    const rest = main.filter((m) => !end.includes(m));
    const left = sides?.map((s) => s.filter((m) => rest.includes(m))) as Sides | undefined;
    const alike = count > 1 ? pairUp(rest, count - 1, similarity, st, left?.[0].length && left[1].length ? left : null) : [];
    const order = new Map(st.input.sources.map((s, i) => [s.id, i]));
    const pairs = [...alike.map(([a, b]): [Moment, Moment] => (sides || (order.get(a.sourceId) ?? 0) <= (order.get(b.sourceId) ?? 0) ? [a, b] : [b, a])), sides || brightness(end[0]) >= brightness(end[1]) ? end : ([end[1], end[0]] as [Moment, Moment])];
    return halves(pairs, st, 'alike', ['slide', 'cut']).map((s, i, all) => (i >= all.length - 2 && all.length > 2 ? { ...s, reason: 'contrast' } : s));
  },

  /** Each one worse than the last, and quicker. */
  escalation: (main, n, st) => {
    const picks = rising(choose(wanted(main, st), n, st.worth, st.r), st);
    // Fewer moments than there is time for: the last ones are shown again.
    const twice = st.format?.effects === 'lots' ? picks.slice(Math.max(1, 2 * picks.length - n)).filter((m) => suggestFor(m).replay) : [];
    return picks.flatMap((m, i) => {
      const last = i === picks.length - 1;
      return [
        slot(m, st.typicalMs * (last ? 1.6 : 1.3 - 0.6 * (i / picks.length)), i === 0 ? 'hook' : last ? 'punchline' : i === picks.length - 2 ? 'twist' : 'build', i === 0 ? 'opening' : last ? 'closing' : 'counting'),
        ...(twice.includes(m) ? [again(m, st, { role: last ? 'punchline' : 'build' })] : []),
      ];
    });
  },

  /** One says something about the others' clip, the other answers over theirs, and somebody has to judge. */
  roast_battle: (main, n, st) => {
    const sides = sidesOf(main, st) ?? ([main.filter((_, i) => i % 2 === 0), main.filter((_, i) => i % 2 === 1)] as Sides);
    const rounds = Math.max(1, Math.min(Math.round((n - 1) / 2), sides[0].length, sides[1].length));
    const [ours, theirs] = sides.map((s) => rising(choose(s, rounds, (m) => st.worth(m) + 0.3 * embarrassing(m), st.r), st)) as Sides;
    const out = theirs.flatMap((their, i) => [
      slot(their, st.typicalMs, i === 0 ? 'hook' : 'setup', i === 0 ? 'opening' : 'your_turn', { transition: i === 0 ? 'cut' : 'zoom', pair: i }),
      slot(ours[i]!, st.typicalMs, 'twist', 'your_turn', { transition: 'slide', pair: i }),
    ]);
    const used = new Set([...ours, ...theirs]);
    const judge = choose(main.filter((m) => !used.has(m)), 1, st.worth, st.r)[0];
    return [...out, judge ? slot(judge, st.typicalMs * 1.1, 'punchline', 'closing', { transition: 'fade' }) : again(rising([...used], st).at(-1)!, st, { extra: false, reason: 'closing' })];
  },

  /** From bad to worst, the worst twice. */
  countdown: (main, n, st) => {
    const picks = rising(choose(wanted(main, st), Math.min(10, n), st.worth, st.r), st);
    const worst = picks.at(-1)!;
    return [
      ...picks.map((m, i) => slot(m, st.typicalMs * (m === worst ? 1.2 : 1), i === 0 ? 'hook' : m === worst ? 'punchline' : i === picks.length - 2 ? 'twist' : 'build', i === 0 ? 'opening' : 'counting', { transition: i === 0 ? 'cut' : 'slide' })),
      ...(st.tricks ? [again(worst, st)] : []),
    ];
  },

  /** One match goes on, and elsewhere people have other problems. */
  meanwhile: (main, n, st) => {
    const by = new Map<string, Moment[]>();
    for (const m of main) by.set(m.sourceId, [...(by.get(m.sourceId) ?? []), m]);
    const pull = (list: Moment[]) => list.map((m) => strength(m) - (isPeople(m) ? 0.3 : 0)).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
    const thread = [...by.values()].reduce((a, b) => (pull(b) > pull(a) ? b : a));
    // One video only: what isn't like the rest of it is the interruption.
    const others = by.size > 1 ? main.filter((m) => !thread.includes(m)) : choose(main, Math.floor(main.length / 2), (m) => st.worth(m) + (isPeople(m) ? 0.5 : 0), st.r);
    const story = thread.filter((m) => !others.includes(m));
    const k = Math.max(1, Math.min(Math.floor(n / 2), story.length, others.length));
    const main_ = choose(story, k, (m) => strength(m), st.r).sort((a, b) => a.startMs - b.startMs);
    const aside = rising(choose(others, k, st.worth, st.r), st);
    return main_.flatMap((m, i) => {
      const last = i === main_.length - 1;
      return [
        slot(m, st.typicalMs, i === 0 ? 'hook' : 'build', i === 0 ? 'opening' : 'surprise', { transition: i === 0 ? 'cut' : 'wipe', pair: i }),
        slot(aside[i]!, st.typicalMs * (last ? 1.2 : 1), last ? 'punchline' : 'twist', 'meanwhile', { transition: 'wipe', pair: i }),
      ];
    });
  },
};

/** Everybody who came is in it: a video left out takes a quiet place of one that is there more than once, on its own side. */
function everyone(slots: Slot[], main: Moment[], st: Story): Slot[] {
  const sides = sidesOf(main, st);
  const side = (m: Moment) => (sides ? sides[0].includes(m) : true);
  const count = (id: string) => slots.filter((s) => s.m.sourceId === id && !s.extra).length;
  for (const id of new Set(main.map((m) => m.sourceId))) {
    if (count(id)) continue;
    const place = slots.filter((s) => !s.extra && ['setup', 'build', 'hook'].includes(s.role) && count(s.m.sourceId) > 1 && main.some((m) => m.sourceId === id && side(m) === side(s.m))).sort((a, b) => st.worth(a.m) - st.worth(b.m))[0];
    if (place) place.m = choose(main.filter((m) => m.sourceId === id && side(m) === side(place.m)), 1, (m) => 1 - energy(m), st.r)[0]!;
  }
  return slots;
}

/** The order of the video, from two moments or more. */
export function orderOf(main: Moment[], n: number, st: Story): Slot[] {
  if (st.format) return everyone(ARCS[st.format.arc](main, n, st), main, st);
  return (st.input.mode === 'similar' ? alikeSlots : st.input.mode === 'opposite' ? contrastSlots : chaosSlots)(main, n, st);
}

/* -------------------------------------------------------- the effects */

/** Gives the clips that count (or, in a format that wants lots, all of them) the effects that suit what happens in them. */
export function dress(slots: Slot[], st: Story): void {
  const film = slots.filter((s) => !s.own);
  film.forEach((s, i) => {
    if (s.extra) return;
    const want = varied(suggestFor(s.m), film.slice(0, i).map((b) => b.effect), isKnown(s.m));
    if (!st.format) {
      // The modes have their own tricks; one played on a moment somebody labelled fits what is in it.
      if (!isKnown(s.m)) return;
      if (s.effect !== 'none' && want.effect !== 'none') Object.assign(s, { effect: want.effect, mark: want.mark });
      if (s.sound !== 'none' && want.sound !== 'none') s.sound = want.sound;
      return;
    }
    const counts = s.role === 'twist' || s.role === 'punchline' || i === film.length - 1;
    if (st.format.effects === 'none' || !(counts || st.format.effects === 'lots')) return;
    // A light video keeps to what is gentle: no jolts, no noises.
    if (st.input.comedy === 1) s.effect = want.effect === 'slowmo' ? 'slowmo' : 'zoom';
    else Object.assign(s, { effect: want.effect === 'none' && counts ? 'zoom' : want.effect, sound: want.sound, mark: want.mark });
  });
}
