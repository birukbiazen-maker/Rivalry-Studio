import type { Transition } from './constants';
import { sayMs } from './commentary';
import {
  clampClip,
  clipsTotalMs,
  FREEZE_MS,
  type LineSpeaker,
  type MashupMode,
  MAX_CLIP_CAPTION,
  MAX_CLIPS,
  MAX_SAY,
  MIN_CLIP_MS,
  type Moment,
  movingMs,
  paceOf,
  type RecordingRole,
  type StoryRole,
} from './mashup';
import { heartAt } from './mashup-effects';
import { contrast, lengthOf, random, reactionFit, similarity, strength, windowIn } from './mashup-moments';
import { dress, orderOf, type PlanInput, type PlannedClip, type PlanSource, roomOf, slot, type Slot, type Story, storyOf } from './mashup-slots';
import { type OwnTake, writeCaptions, writeLines } from './mashup-words';

/**
 * Which moments go together, and in what order. The three modes pull in different
 * directions over the same moments: Similar puts the most alike side by side, Opposite the
 * least alike as expectation and reality, Chaotic keeps changing the subject, faster and
 * faster, and comes back to a running joke. A comedy format tells its own story instead.
 * Used as it is when no AI writes the plan, and as the draft the AI starts from when one does.
 */

/** Places a reaction after what it answers best: not between the two halves of a pair, and not twice after the same. */
function reactions(takes: { id: string; count: number }[], stretches: Moment[], slots: Slot[]): { m: Moment; after: Slot | undefined }[] {
  const out: { m: Moment; after: Slot | undefined }[] = [];
  for (const { id, count } of takes)
    for (let k = 0; k < count; k++) {
      let best: { m: Moment; after: Slot | undefined } | null = null;
      let top = -Infinity;
      for (const m of stretches.filter((x) => x.sourceId === id && !out.some((o) => o.m === x)))
        for (const after of slots.filter((s) => !s.extra || s.replay)) {
          const next = slots[slots.indexOf(after) + 1];
          const score = reactionFit(m, after.m) + 0.3 * strength(m) + lengthOf(m) / 60_000 - ((after.pair !== undefined && next?.pair === after.pair) || next?.m === after.m ? 0.25 : 0) - (out.some((o) => o.after === after) ? 1 : 0);
          if (score > top) [best, top] = [{ m, after }, score];
        }
      if (best) out.push(best);
    }
  return out;
}

/** The creator's own recordings, each where it does its job. */
function placeRecordings(slots: Slot[], own: (OwnTake & { count: number })[], stretches: Moment[], wantMs: number): { slots: Slot[]; own: OwnTake[] } {
  const out = [...slots];
  const make = (m: Moment, role: StoryRole) => slot(m, Math.min(lengthOf(m), wantMs), role, 'own_words', { own: true });
  const of = (role: RecordingRole) => own.filter((o) => o.role === role).map((o) => o.m);
  const answers = reactions(own.filter((o) => o.role === 'reaction').map((o) => ({ id: o.m.sourceId, count: o.count })), stretches, slots);
  for (const { m, after } of answers) out.splice(after ? out.indexOf(after) + 1 : out.length, 0, make(m, 'reaction'));
  of('roast').forEach((m) => out.splice(Math.max(1, out.length - 1), 0, make(m, 'twist')));
  of('commentary').forEach((m, i) => out.splice(Math.min(out.length, 2 + i * 3), 0, make(m, 'build')));
  of('outro').forEach((m) => out.push(make(m, 'outro')));
  of('intro').reverse().forEach((m) => out.unshift(make(m, 'intro')));
  return { slots: out, own: [...own.filter((o) => o.role !== 'reaction'), ...answers.map(({ m }) => ({ m, role: 'reaction' as const }))] };
}

/** Settles the lengths: the video as long as asked for, no clip past its moment. Drops the repeats and then the weakest clips when there are too many. */
function settle(slots: Slot[], targetMs: number, keep: number): (Slot & { durationMs: number })[] {
  const list = slots.map((s) => ({ ...s, durationMs: Math.round(Math.min(s.wantMs, roomOf(s))) }));
  const floor = (s: (typeof list)[number]) => Math.min(roomOf(s), s.effect === 'freeze' ? MIN_CLIP_MS + FREEZE_MS : MIN_CLIP_MS);
  const least = () => clipsTotalMs(list.map((s) => ({ ...s, durationMs: floor(s) })));
  while (list.length > keep && least() > targetMs) {
    const repeat = list.find((s) => s.extra);
    if (repeat) {
      list.splice(list.indexOf(repeat), 1);
      continue;
    }
    const film = list.filter((s) => !s.own);
    const [first, last] = [film[0], film[film.length - 1]];
    const inner = film.filter((s) => s !== first && s !== last && (s.pair === undefined || (s.pair !== first!.pair && s.pair !== last!.pair)));
    const out = inner.length ? inner.reduce((a, b) => (strength(b.m) < strength(a.m) ? b : a)) : list.find((s) => s.own);
    if (!out) break;
    for (const s of list.filter((x) => x === out || (out.pair !== undefined && x.pair === out.pair))) list.splice(list.indexOf(s), 1);
  }
  for (let round = 0; round < 12; round++) {
    const over = clipsTotalMs(list) - targetMs;
    // Never a millisecond over: the length asked for can be all a plan allows.
    if (over <= 0 && over > -30) break;
    // Too long: everything gives a little (one's own words last). Too short: whoever has room takes more.
    const movable = list.filter((s) => (over > 0 ? s.durationMs > floor(s) && !(s.own && round < 6) : s.durationMs < roomOf(s) && s.reason !== 'running_joke'));
    if (!movable.length) {
      if (over > 0 && round < 6) continue;
      break;
    }
    const sum = movable.reduce((n, s) => n + s.durationMs, 0);
    for (const s of movable) s.durationMs = Math.floor(Math.min(roomOf(s), Math.max(floor(s), s.durationMs - (over * s.durationMs) / sum)));
  }
  return list;
}

/** Room for the format's opening and last word where the first or the last clip already says something else: a taste of the best, and the best again. */
function addWords(slots: Slot[], st: Story): Slot[] {
  const { format: f } = st;
  if (!f || slots.length < 4 || f.arc === 'roast_battle') return slots;
  const labelled = f.arc === 'countdown' || f.arc === 'expectation_reality' || f.arc === 'comparison' || f.arc === 'buildup_unexpected';
  const best = slots.filter((s) => !s.extra).at(-1)!;
  return [
    ...(f.words.opening && labelled ? [slot(best.m, 1300, 'hook', 'opening', { extra: true, effect: 'zoom' })] : []),
    ...slots,
    ...(f.words.ending && labelled && !slots.at(-1)!.extra ? [slot(best.m, st.typicalMs * 0.85, 'outro', 'again', { speed: 0.5, replay: true, extra: true })] : []),
  ];
}

/** The whole plan, or an empty list when there is nothing to cut from. */
export function planMashup(input: PlanInput): PlannedClip[] {
  const r = random(input.seed);
  const st = storyOf(input, r);
  const source = new Map(input.sources.map((s) => [s.id, s]));
  const usable = input.moments.filter((m) => !m.hidden && source.has(m.sourceId) && lengthOf(m) >= MIN_CLIP_MS);
  if (!usable.length) return [];
  const isOwn = (m: Moment) => source.get(m.sourceId)!.type === 'recording';
  const film = usable.filter((m) => !isOwn(m));
  const stretches = usable.filter(isOwn);
  // The best stretch of each recording, and a second one of a reaction in a longer video. (Only recordings: then they are the film.)
  const own = film.length
    ? input.sources.flatMap((s) => {
        const of = stretches.filter((m) => m.sourceId === s.id).sort((a, b) => strength(b) + lengthOf(b) / 20_000 - (strength(a) + lengthOf(a) / 20_000));
        const role = s.role ?? ('reaction' as const);
        return of[0] ? [{ m: of[0], role, count: role === 'reaction' && input.targetMs >= 20_000 ? Math.min(2, of.length) : 1 }] : [];
      })
    : [];
  const main = film.length ? film : usable;
  const takes = own.reduce((n, o) => n + o.count, 0);
  const ownMs = takes ? Math.min(6000, Math.max(1200, (input.targetMs * 0.45) / takes)) : 0;
  const filmMs = Math.max(input.targetMs * 0.4, input.targetMs - own.reduce((n, o) => n + o.count * Math.min(lengthOf(o.m), ownMs), 0));
  const n = Math.min(MAX_CLIPS - takes - 3, Math.max(2, Math.round(filmMs / (st.typicalMs * (!st.format && input.mode === 'chaotic' && input.comedy === 3 ? 0.85 : 1)))));

  // One moment: shown, then shown again slowly.
  const order = main.length > 1 ? orderOf(main, n, st) : [slot(main[0]!, 5000, 'hook', 'opening'), slot(main[0]!, 6000, 'punchline', 'again', { speed: 0.5, effect: 'zoom', replay: true })];
  if (main.length > 1) dress(order, st);
  const placed = placeRecordings(main.length > 1 ? addWords(order, st) : order, own, stretches, ownMs);
  const settled = settle(placed.slots, input.targetMs, Math.min(2 + takes, order.length + takes));
  writeCaptions(settled, placed.own, st);
  writeLines(settled, st);
  return finish(settled, source);
}

/** Settled places as clips, each cut around its moment's heart and framed on where it happens. */
function finish(settled: (Slot & { durationMs: number })[], source: Map<string, PlanSource>): PlannedClip[] {
  return settled.map((s, i) => {
    const span = Math.round(movingMs(s) * paceOf(s));
    const clip: PlannedClip = {
      sourceId: s.m.sourceId,
      momentId: s.m.id,
      fromMs: windowIn(s.m, span, heartAt(s.effect, s.mark)),
      durationMs: Math.max(MIN_CLIP_MS, s.durationMs),
      caption: s.caption,
      transition: i === 0 ? 'cut' : s.transition,
      speed: s.speed,
      effect: s.effect,
      sound: s.sound,
      volume: 1,
      fit: 'fill',
      role: s.role,
      spot: s.m.focus,
      mark: s.mark,
      replay: s.replay,
      look: s.look,
      say: s.say,
      by: s.by,
      reason: s.reason,
    };
    return clampClip(clip, source.get(s.m.sourceId)!.durationMs);
  });
}

/** What a writer (an AI) decided about one clip: which moment, for what, for how long, the words on it and the words said over it. */
export interface PlanPick {
  momentId: string;
  role: StoryRole;
  caption: string;
  seconds: number;
  say?: string;
  by?: LineSpeaker;
  /** Shown again, slowly. */
  replay?: boolean;
}

/**
 * A writer's order and words, made into clips the same way as the app's own plan: the
 * lengths settled to the video's, the mode's transitions and tricks, the creator's own
 * recordings kept whole for longest. Moments it doesn't know are left out.
 */
export function planFrom(input: PlanInput, picks: PlanPick[], tricks: PlannedClip[]): PlannedClip[] {
  const st = storyOf(input, random(input.seed));
  const source = new Map(input.sources.map((s) => [s.id, s]));
  const moments = new Map(input.moments.filter((m) => !m.hidden && source.has(m.sourceId)).map((m) => [m.id, m]));
  const known = picks.flatMap((p) => (moments.has(p.momentId) ? [{ ...p, m: moments.get(p.momentId)! }] : [])).slice(0, MAX_CLIPS);
  const last = known.length - 1;
  const speaks = (input.voices ?? 'none') !== 'none';
  const slots = known.map(({ m, role, caption, seconds, say = '', by = 'a', replay = false }, i) => {
    const own = source.get(m.sourceId)!.type === 'recording';
    const shown = replay && !own && known.slice(0, i).some((k) => k.m === m);
    // The tricks the app's own plan gives this moment, or one in the same part of the story.
    const like = own || shown ? undefined : (tricks.find((t) => t.momentId === m.id && !t.replay) ?? tricks.find((t) => t.role === role && !t.replay));
    const between: Transition = shown || own || (!st.format && input.mode === 'chaotic') ? 'cut' : !st.format && input.mode === 'similar' ? (role === 'setup' ? 'slide' : 'cut') : role === 'twist' || role === 'punchline' ? 'wipe' : 'fade';
    const line = speaks && !own ? say.slice(0, MAX_SAY) : '';
    // A clip is at least as long as what is said over it.
    const wantMs = Math.max(Math.min(8, Math.max(1, seconds)) * 1000, line ? Math.min(8000, sayMs(line) + 500) : 0);
    return slot(m, wantMs, role, own ? 'own_words' : shown ? 'again' : i === last ? 'closing' : 'surprise', {
      caption: caption.slice(0, MAX_CLIP_CAPTION),
      transition: like?.transition ?? between,
      speed: shown ? 0.5 : (like?.speed ?? 1),
      effect: shown ? 'none' : !st.format && i === last && input.comedy >= 2 && !own ? 'freeze' : st.format ? 'none' : (like?.effect ?? 'none'),
      sound: st.format ? 'none' : (like?.sound ?? 'none'),
      replay: shown,
      look: st.format && !own && caption ? st.format.look : 'plain',
      say: line,
      by: input.voices === 'two' ? by : 'a',
      own,
    });
  });
  dress(slots.filter((s) => s.reason !== 'again'), st);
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

/** The best places for a recording's stretches in a timeline: which stretch, and after which clip (`index`), the best first. */
export function reactionPlaces(clips: { momentId: string | null; sourceId: string }[], stretches: Moment[], moments: Moment[]): { stretch: Moment; index: number; fit: number }[] {
  const by = new Map(moments.map((m) => [m.id, m]));
  const own = new Set(stretches.map((m) => m.sourceId));
  const used = new Set(clips.map((c) => c.momentId));
  return clips
    .flatMap((c, index) => {
      const to = c.momentId ? by.get(c.momentId) : undefined;
      // Not after one's own face, and not where a reaction already follows.
      if (!to || own.has(c.sourceId)) return [];
      const answered = clips[index + 1] && own.has(clips[index + 1]!.sourceId);
      return stretches.filter((s) => !s.hidden).map((stretch) => ({ stretch, index, fit: reactionFit(stretch, to) + 0.3 * strength(stretch) - (answered ? 1 : 0) - (used.has(stretch.id) ? 0.5 : 0) }));
    })
    .sort((a, b) => b.fit - a.fit);
}
