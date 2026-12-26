import type { VideoLanguage } from './languages';
import { type ComedyLevel, type CommentaryStyle, FREEZE_MS, type LineSpeaker, lengthOnMs, MAX_CLIP_MS, MIN_CLIP_MS, type Moment, PLAIN_CLIP, sourceSpanMs, type TimelineClip, type TimelineClipInput } from './mashup';
import { CATEGORY_LINES, CHAOS_LINES, RECORDING_LINES } from './mashup-captions';
import { heartAt, suggestFor } from './mashup-effects';
import { CATEGORY_SAY, ROASTS, STYLE_LINES } from './mashup-lines';
import { isKnown, windowIn } from './mashup-moments';
import { styleOf } from './commentary';

/** What can be done to a timeline by hand. Every one gives back clips that stay inside their sources. */

/** Edits snap to a twentieth of a second: finer than a hand on a phone, coarser than noise. */
const STEP = 50;
const snap = (ms: number) => Math.round(ms / STEP) * STEP;
const between = (v: number, low: number, high: number) => Math.min(Math.max(v, low), Math.max(low, high));

type Cut = Pick<TimelineClipInput, 'fromMs' | 'durationMs' | 'speed' | 'effect'>;
/** The longest a clip can run from where it starts. */
const roomFrom = (c: Cut, fromMs: number, sourceMs: number) => Math.min(MAX_CLIP_MS, lengthOnMs(c, sourceMs - fromMs));

/** Moves a clip's start by `ms` on the video's clock; its end stays on the same picture. */
export function trimStart<T extends Cut>(c: T, ms: number): T {
  const end = clipEndMs(c);
  const next = { ...c, durationMs: between(c.durationMs - snap(ms), MIN_CLIP_MS, Math.min(MAX_CLIP_MS, lengthOnMs(c, end))) };
  return { ...next, fromMs: Math.max(0, end - sourceSpanMs(next)) };
}

/** Moves a clip's end by `ms`. */
export function trimEnd<T extends Cut>(c: T, ms: number, sourceMs: number): T {
  return { ...c, durationMs: between(snap(c.durationMs + ms), MIN_CLIP_MS, roomFrom(c, c.fromMs, sourceMs)) };
}

/** Shows another stretch of the same source, just as long. */
export function slip<T extends Cut>(c: T, fromMs: number, sourceMs: number): T {
  return { ...c, fromMs: between(Math.round(fromMs), 0, sourceMs - sourceSpanMs(c)) };
}

/** Another speed or effect, from the same place: shortened if the source doesn't reach that far. */
export function restyle<T extends Cut>(c: T, change: Partial<Pick<Cut, 'speed' | 'effect'>>, sourceMs: number): T {
  const next = { ...c, ...change };
  // A freeze needs a second of moving picture before it holds.
  const least = next.effect === 'freeze' ? MIN_CLIP_MS + FREEZE_MS : MIN_CLIP_MS;
  const room = roomFrom(next, next.fromMs, sourceMs);
  const durationMs = between(Math.max(c.durationMs, least), MIN_CLIP_MS, room);
  return slip({ ...next, durationMs }, next.fromMs, sourceMs);
}

/** Puts another moment in a clip's place: the place keeps its length, its look and its words. */
export function swapMoment<T extends TimelineClipInput>(c: T, m: Pick<Moment, 'id' | 'sourceId' | 'startMs' | 'endMs' | 'peakMs' | 'focus'>, sourceMs: number): T {
  const span = Math.min(sourceSpanMs(c), sourceMs);
  const next = { ...c, sourceId: m.sourceId, momentId: m.id, spot: m.focus ?? null, mark: m.focus ? c.mark : ('none' as const), fromMs: between(windowIn(m, span, heartAt(c.effect, c.mark)), 0, sourceMs - span) };
  return { ...next, durationMs: between(c.durationMs, MIN_CLIP_MS, roomFrom(next, next.fromMs, sourceMs)) };
}

/** How long a clip added by hand runs, when its moment is long enough. */
const ADDED_MS = 3500;

export function clipOfMoment(m: Pick<Moment, 'id' | 'sourceId' | 'startMs' | 'endMs' | 'peakMs' | 'focus'>, sourceMs: number): TimelineClipInput {
  const durationMs = between(snap(Math.min(m.endMs - m.startMs, ADDED_MS)), MIN_CLIP_MS, sourceMs);
  return { ...PLAIN_CLIP, spot: m.focus, sourceId: m.sourceId, momentId: m.id, fromMs: between(windowIn(m, durationMs), 0, sourceMs - durationMs), durationMs };
}

/** Any stretch of a source, not one of its moments: the creator finds the place. */
export function clipOfSource(sourceId: string, sourceMs: number): TimelineClipInput {
  return { ...PLAIN_CLIP, sourceId, momentId: null, fromMs: 0, durationMs: Math.max(MIN_CLIP_MS, Math.min(ADDED_MS, sourceMs)) };
}

/** Moves the item at `from` so that it ends up at `to`. */
export function moveTo<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  const [item] = out.splice(from, 1);
  if (item === undefined) return list;
  out.splice(Math.max(0, Math.min(to, out.length)), 0, item);
  return out;
}

/** What a clip shows at its end: where its picture stops in its source. */
export const clipEndMs = (c: Cut) => c.fromMs + sourceSpanMs(c);

/** Gives a clip what suits its moment: the effect, its sound and its mark, cut so that they strike at the heart of it. */
export function suggested<T extends TimelineClipInput>(c: T, m: Moment, sourceMs: number): T {
  const { effect, sound, mark } = suggestFor(m);
  const next = restyle({ ...c, sound, mark, spot: c.spot ?? m.focus }, { effect, speed: 1 }, sourceMs);
  return slip(next, windowIn(m, sourceSpanMs(next), heartAt(effect, mark)), sourceMs);
}

/** How long an instant replay runs: slowly, over the heart of the moment. */
const REPLAY_MS = 2600;
/** The same again, slowly: put right after its clip. */
export function replayOf(c: TimelineClipInput, m: Pick<Moment, 'startMs' | 'endMs' | 'peakMs'> | null, sourceMs: number): TimelineClipInput {
  const clip = { ...PLAIN_CLIP, sourceId: c.sourceId, momentId: c.momentId, fit: c.fit, spot: c.spot, role: c.role, look: c.look, volume: c.volume, replay: true, speed: 0.5 as const, durationMs: REPLAY_MS, fromMs: 0 };
  // Without a moment, the end of what the clip showed: that is what people want to see again.
  const from = m ? windowIn(m, sourceSpanMs(clip)) : clipEndMs(c) - sourceSpanMs(clip);
  return { ...clip, fromMs: between(from, 0, sourceMs - sourceSpanMs(clip)) };
}

/** Things to say over a clip: about what is seen in it if somebody labelled it, then in the commentator's own way; with two of them, roasts and answers. */
export function sayIdeas(o: { moment: Pick<Moment, 'category' | 'evidence' | 'confidence'> | null; by: LineSpeaker; style: CommentaryStyle; two: boolean; place: 'first' | 'last' | 'inside'; language: VideoLanguage }): string[] {
  const of = STYLE_LINES[o.language][styleOf(o.by, o.style)];
  return [
    ...new Set([
      ...(o.moment && isKnown(o.moment) ? (CATEGORY_SAY[o.language][o.moment.category] ?? []) : []),
      ...(o.place === 'first' ? of.opening : o.place === 'last' ? of.ending : []),
      ...(o.two ? ROASTS[o.language].map((r) => r[o.by === 'a' ? 0 : 1]) : []),
      ...of.any,
    ]),
  ];
}

/** Lines for a clip that already has one: about what is seen in it if somebody labelled it, then ones that suit anything. */
export function captionIdeas(o: { moment: Pick<Moment, 'category' | 'evidence'> | null; own: boolean; comedy: ComedyLevel; language: VideoLanguage }): string[] {
  const upTo = (lines: [ComedyLevel, string][] | undefined) => (lines ?? []).filter(([from]) => from <= o.comedy).map(([, text]) => text);
  const known = o.moment && o.moment.evidence !== 'signals' ? upTo(CATEGORY_LINES[o.language][o.moment.category]) : [];
  return [...new Set([...(o.own ? upTo(RECORDING_LINES[o.language].reaction) : known), ...upTo(CHAOS_LINES[o.language])])];
}

/** Whether two clips are cut alike: what a timeline compares to know if there is anything to save. */
export const sameClips = (a: TimelineClip[], b: TimelineClip[]) => a.length === b.length && a.every((c, i) => c === b[i] || JSON.stringify(c) === JSON.stringify(b[i]));
