import type { VideoLanguage } from './languages';
import { isSaid, sayMs } from './commentary';
import {
  type CaptionLook,
  type ClipEffect,
  type ClipMark,
  type ClipSound,
  type ComedyLevel,
  type CommentaryStyle,
  clampClip,
  clipsTotalMs,
  FREEZE_MS,
  type LineSpeaker,
  lengthOnMs,
  type MashupMode,
  MAX_CLIP_CAPTION,
  MAX_CLIP_MS,
  MAX_CLIPS,
  MAX_SAY,
  MIN_CLIP_MS,
  MIN_CLIPS,
  MOMENT_CATEGORIES,
  type Moment,
  sourceSpanMs,
  type TimelineClipInput,
  type VoicePlan,
} from './mashup';
import { CATEGORY_LINES, CHAOS_ENDINGS, CHAOS_LINES, RECORDING_LINES } from './mashup-captions';
import { clipEndMs, clipOfMoment, moveTo, replayOf, restyle, sayIdeas, slip, suggested, swapMoment } from './mashup-edit';
import { heartAt, suggestFor, varied } from './mashup-effects';
import { embarrassing, isKnown, isPeople, lengthOf, random, strength, windowIn } from './mashup-moments';
import { alternatives, reactionPlaces } from './mashup-plan';
import type { PlanSource } from './mashup-slots';
import { HEATED, lineRoom, readyMade, sameIn } from './mashup-words';

/**
 * What can be asked of the editor in one word: "make this funnier", "find a better ending".
 * Each of them is a set of ordinary changes to the timeline, so whatever is asked for can be
 * seen, undone and changed further by hand, and is what gets rendered. The copilot (with an
 * AI, or with the rules in `copilot.ts`) only decides which of these to do.
 *
 * Words a creator or an AI wrote are never replaced here; the app's own ready-made ones are.
 */

/** What a video can end with. */
export const ENDINGS = ['funny', 'reaction', ...MOMENT_CATEGORIES] as const;
export type Ending = (typeof ENDINGS)[number];

/** Changes to one clip. */
export interface ClipChange {
  caption?: string;
  say?: string;
  by?: LineSpeaker;
  effect?: ClipEffect;
  mark?: ClipMark;
  sound?: ClipSound;
  look?: CaptionLook;
  speed?: 0.5 | 0.75 | 1 | 1.5 | 2;
  seconds?: number;
  volume?: number;
}

/** `clip`: the clip's id; null, where it may be, means the whole video, or whichever suits best. */
export type MashupEdit =
  /** The app's own words in another language. Words somebody wrote stay: those take a writer. */
  | { do: 'language'; to: VideoLanguage }
  | { do: 'funnier'; clip: string | null }
  | { do: 'tone'; comedy: ComedyLevel }
  | { do: 'voices'; voices: VoicePlan }
  | { do: 'style'; style: CommentaryStyle }
  | { do: 'ending'; want: Ending; moment?: string }
  | { do: 'replace'; clip: string | null; moment?: string }
  | { do: 'react'; after: string | null }
  | { do: 'shorten'; clip: string | null }
  | { do: 'lengthen'; clip: string | null }
  | { do: 'length'; seconds: number }
  | { do: 'remove'; clip: string }
  | { do: 'move'; clip: string; to: number }
  | { do: 'replay'; clip: string | null }
  /** A given moment, or the best one of a kind. */
  | { do: 'add'; moment: string | null; want?: Ending; to: number | null; caption?: string; say?: string; by?: LineSpeaker }
  | { do: 'change'; clip: string; set: ClipChange };

/** What was done, or why something wasn't: the editor puts it in words. */
export const DONE = [
  'planned', 'language', 'comedy', 'length', 'format', 'mode', 'voices', 'style', 'music', 'captions', 'shape',
  'effects', 'words', 'lines', 'replay', 'ending', 'replaced', 'reaction', 'shortened', 'lengthened', 'removed', 'moved', 'changed', 'added', 'left_out', 'undone',
] as const;
export const NOT_DONE = ['no_recording', 'no_other_moment', 'too_few_clips', 'too_many_clips', 'plan_limit', 'not_enough', 'no_moments', 'nothing_left', 'no_such_clip', 'which_clip', 'own_words', 'no_match', 'no_place', 'not_understood', 'cant_undo', 'ready'] as const;
export type NoteKind = (typeof DONE)[number] | (typeof NOT_DONE)[number];
export interface CopilotNote {
  what: NoteKind;
  /** A number that belongs to it: a clip's place (from 1), a count, seconds. */
  n?: number;
  /** A word that belongs to it: a format's key, a style, what an ending should have had. */
  key?: string;
}
export const isDone = (n: Pick<CopilotNote, 'what'>) => (DONE as readonly string[]).includes(n.what);

export interface EditContext {
  clips: (TimelineClipInput & { id: string })[];
  moments: Moment[];
  sources: PlanSource[];
  mode: MashupMode;
  comedy: ComedyLevel;
  voices: VoicePlan;
  style: CommentaryStyle;
  language: VideoLanguage;
  /** Another number, another choice among equals. */
  seed: number;
  /** The longest the video may be. */
  maxMs: number;
}
export interface Edited {
  clips: TimelineClipInput[];
  /** Whether the timeline is any different. */
  changed: boolean;
  notes: CopilotNote[];
  /** What the edits settle for the next cut too. */
  comedy: ComedyLevel;
  voices: VoicePlan;
  style: CommentaryStyle;
}

type Cut = TimelineClipInput & { key: string };
type Draft = Omit<CopilotNote, 'n'> & { n?: number; at?: string };
const between = (v: number, low: number, high: number) => Math.min(Math.max(v, low), Math.max(low, high));
const REACTIONS = ['player_reaction', 'coach_reaction', 'fan_reaction', 'celebration'];

class Editor {
  private cuts: Cut[];
  private readonly notes: Draft[] = [];
  private readonly r: () => number;
  private readonly moments: Map<string, Moment>;
  private readonly sources: Map<string, PlanSource>;
  /** Moments that may be put into the video. */
  private readonly free: Moment[];
  /** Only recordings: then they are the film. */
  private readonly onlyOwn: boolean;
  private made = 0;
  /** What the edits settle for the next cut too. */
  private comedy: ComedyLevel;
  private voices: VoicePlan;
  private style: CommentaryStyle;
  private language: VideoLanguage;
  /** Words somebody wrote, still in the language the video had before. */
  private left: { key: string; field: 'caption' | 'say'; text: string }[] = [];

  constructor(private readonly o: EditContext) {
    this.comedy = o.comedy;
    this.voices = o.voices;
    this.style = o.style;
    this.language = o.language;
    this.r = random(o.seed);
    this.cuts = o.clips.map((c) => ({ ...c, key: c.id }));
    this.moments = new Map(o.moments.map((m) => [m.id, m]));
    this.sources = new Map(o.sources.map((s) => [s.id, s]));
    this.free = o.moments.filter((m) => !m.hidden && this.sources.has(m.sourceId) && lengthOf(m) >= MIN_CLIP_MS);
    this.onlyOwn = o.sources.every((s) => s.type === 'recording');
  }

  /* ------------------------------------------------------------ helpers */

  private long = (c: Pick<TimelineClipInput, 'sourceId'>) => this.sources.get(c.sourceId)?.durationMs ?? 0;
  private isOwn = (x: Pick<TimelineClipInput, 'sourceId'>) => !this.onlyOwn && this.sources.get(x.sourceId)?.type === 'recording';
  private of = (c: Pick<TimelineClipInput, 'momentId'>) => (c.momentId ? this.moments.get(c.momentId) : undefined);
  private film = () => this.cuts.filter((c) => !this.isOwn(c));
  private any = <T>(list: T[]): T | undefined => list[Math.floor(this.r() * list.length)];
  private key = () => `made${++this.made}`;
  private put = (key: string, next: Partial<Cut>) => {
    this.cuts = this.cuts.map((c) => (c.key === key ? { ...c, ...next } : c));
  };
  private note = (what: NoteKind, over: Omit<Draft, 'what'> = {}) => void this.notes.push({ what, ...over });
  private full() {
    if (this.cuts.length < MAX_CLIPS) return false;
    this.note('too_many_clips', { n: MAX_CLIPS });
    return true;
  }
  private find(id: string): Cut | null {
    const c = this.cuts.find((x) => x.key === id);
    if (!c) this.note('no_such_clip');
    return c ?? null;
  }

  /** A caption that isn't in the video yet: about what is seen if somebody labelled it, as sharp as asked for. */
  private caption(m: Moment | undefined, own: boolean, level: ComedyLevel, last = false): string {
    const l = this.language;
    const used = new Set(this.cuts.map((c) => c.caption));
    const from = (lines: readonly (readonly [ComedyLevel, string])[] | undefined) => {
      const left = (lines ?? []).filter(([at, text]) => at <= level && !used.has(text));
      const best = left.filter(([at]) => at === level);
      return this.any(best.length && this.r() < 0.8 ? best : left)?.[1];
    };
    return (
      (own ? from(RECORDING_LINES[l].reaction) : m && isKnown(m) ? from(CATEGORY_LINES[l][m.category]) : undefined) ??
      (last ? from(CHAOS_ENDINGS[l]) : undefined) ??
      from(CHAOS_LINES[l]) ??
      ''
    );
  }

  /** After a clip got another moment: ready-made words about the old one don't belong to it. */
  private refresh(key: string) {
    const c = this.cuts.find((x) => x.key === key)!;
    const m = this.of(c);
    const stale = (text: string) => {
      const about = readyMade(text)?.about ?? null;
      return about !== null && (!m || about !== m.category || !isKnown(m));
    };
    if (stale(c.caption)) this.put(key, { caption: this.caption(m, this.isOwn(c), this.o.comedy) });
    if (stale(c.say)) this.put(key, { say: this.line(key, true) ?? '' });
  }

  /** Whether a line can be said over a clip before the next one starts, beside everything else that is said. */
  private fits(key: string, line: string) {
    const said = this.cuts.map((x) => (x.key === key ? sayMs(line) : this.isOwn(x) ? x.durationMs : isSaid(x.say) ? sayMs(x.say) : null));
    return lineRoom(this.cuts.map((x) => ({ ...x, own: this.isOwn(x) })), HEATED)(said);
  }

  /** A line for a clip that can be said there, or null. `instead`: in place of the one it has. */
  private line(key: string, instead = false): string | null {
    const i = this.cuts.findIndex((c) => c.key === key);
    const c = this.cuts[i]!;
    const film = this.film();
    const at = film.indexOf(c);
    const fits = lineRoom(this.cuts.map((x) => ({ ...x, own: this.isOwn(x) })), HEATED);
    const said = this.cuts.map((x, k) => (this.isOwn(x) ? x.durationMs : (k === i && instead) || !isSaid(x.say) ? null : sayMs(x.say)));
    const used = new Set(this.cuts.map((x) => x.say));
    const ideas = sayIdeas({ moment: this.of(c) ?? null, by: c.by, style: this.style, two: this.voices === 'two', place: at === 0 ? 'first' : at === film.length - 1 ? 'last' : 'inside', language: this.language });
    const left = ideas.filter((l) => !used.has(l) && fits(said.map((ms, k) => (k === i ? sayMs(l) : ms))));
    // What is true of this very moment comes before what is always true.
    return this.any(left.filter((l) => readyMade(l)?.about)) ?? this.any(left) ?? null;
  }

  private bounds(c: Cut) {
    const m = this.of(c);
    const [from, to] = m ? [Math.min(m.startMs, c.fromMs), Math.max(m.endMs, clipEndMs(c))] : [0, this.long(c)];
    return { m, from, to: Math.min(to, this.long(c)) };
  }
  private least = (c: Cut) => (c.effect === 'freeze' ? MIN_CLIP_MS + FREEZE_MS : MIN_CLIP_MS);
  private most(c: Cut) {
    const { from, to } = this.bounds(c);
    return Math.min(MAX_CLIP_MS, Math.max(c.durationMs, lengthOnMs(c, to - from)));
  }
  /** Another length, around the heart of what the clip shows. */
  private resize(c: Cut, ms: number): Cut {
    const next = { ...c, durationMs: Math.round(between(ms, Math.min(this.least(c), c.durationMs), this.most(c))) };
    if (next.durationMs === c.durationMs) return c;
    const { m, from, to } = this.bounds(c);
    const span = sourceSpanMs(next);
    const at = m ? windowIn({ startMs: from, endMs: to, peakMs: between(m.peakMs, c.fromMs, clipEndMs(c)) }, span, heartAt(c.effect, c.mark)) : c.fromMs + Math.round((sourceSpanMs(c) - span) / 2);
    return clampClip({ ...next, fromMs: Math.round(between(at, 0, this.long(c) - span)) }, this.long(c));
  }

  private total = () => clipsTotalMs(this.cuts);
  /** Makes the video this long, as far as the clips let it. Clips go only when every one is as short as it can be. */
  private fit(targetMs: number): number {
    let gone = 0;
    const shortest = () => clipsTotalMs(this.cuts.map((c) => ({ ...c, durationMs: Math.min(this.least(c), c.durationMs) })));
    while (this.cuts.length > MIN_CLIPS && shortest() > targetMs) {
      const film = this.film();
      const inner = film.slice(1, -1);
      const out = this.cuts.find((c) => c.replay) ?? (inner.length ? inner.reduce((a, b) => (this.worth(b) < this.worth(a) ? b : a)) : this.cuts.find((c) => this.isOwn(c)));
      if (!out) break;
      this.cuts = this.cuts.filter((c) => c !== out);
      gone++;
    }
    for (let round = 0; round < 14; round++) {
      const over = this.total() - targetMs;
      if (over <= 0 && over > -40) break;
      // One's own words give last.
      const movable = this.cuts.filter((c) => (over > 0 ? c.durationMs > this.least(c) && !(this.isOwn(c) && round < 7) : c.durationMs < this.most(c)));
      if (!movable.length) {
        if (over > 0 && round < 7) continue;
        break;
      }
      const sum = movable.reduce((n, c) => n + c.durationMs, 0);
      const next = new Map(movable.map((c) => [c.key, this.resize(c, Math.floor(c.durationMs - (over * c.durationMs) / sum))]));
      this.cuts = this.cuts.map((c) => next.get(c.key) ?? c);
    }
    return gone;
  }
  private worth = (c: Cut) => {
    const m = this.of(c);
    return m ? strength(m) : 0.3;
  };

  private dress(c: Cut, before: ClipEffect[]): Cut {
    const m = this.of(c);
    if (!m || !this.long(c)) return c;
    const want = varied(suggestFor(m), before, isKnown(m));
    const next = restyle({ ...c, sound: want.sound === 'none' ? c.sound : want.sound, mark: want.mark, spot: c.spot ?? m.focus }, { effect: want.effect }, this.long(c));
    return slip(next, windowIn(m, sourceSpanMs(next), heartAt(next.effect, next.mark)), this.long(c));
  }

  /** The last place of the film: a word of goodbye stays behind it. */
  private endAt() {
    const last = this.cuts.at(-1);
    return last && this.isOwn(last) && last.role === 'outro' ? this.cuts.length - 1 : this.cuts.length;
  }

  /* -------------------------------------------------------- what is asked */

  speakIn(to: VideoLanguage) {
    const from = this.language;
    this.language = to;
    this.note('language', { key: to });
    for (const { key } of [...this.cuts]) {
      const c = this.cuts.find((x) => x.key === key)!;
      const caption = sameIn(c.caption, to, from);
      if (caption === null) this.left.push({ key, field: 'caption', text: c.caption });
      else this.put(key, { caption });
      const say = sameIn(c.say, to, from);
      if (say === null) this.left.push({ key, field: 'say', text: c.say });
      // The same joke can take longer to say: then another one that there is time for.
      else if (isSaid(say)) this.put(key, { say: this.fits(key, say) ? say : (this.line(key, true) ?? say) });
    }
  }

  funnier(id: string | null) {
    if (id !== null) {
      const c = this.find(id);
      if (!c) return;
      const m = this.of(c);
      const at = this.cuts.indexOf(c);
      const before = this.cuts.slice(0, at).map((x) => x.effect);
      if (m && !this.isOwn(c) && !c.replay && c.effect === 'none' && c.mark === 'none') {
        const next = this.dress(c, before);
        if (next.effect !== 'none') {
          this.put(id, next);
          this.note('effects', { n: 1 });
        }
      }
      const ours = !c.caption || readyMade(c.caption);
      const caption = ours ? this.caption(m, this.isOwn(c), Math.min(3, Math.max(this.o.comedy, readyMade(c.caption)?.level ?? 1) + 1) as ComedyLevel, at === this.cuts.length - 1) : '';
      if (caption) {
        this.put(id, { caption });
        this.note('words', { n: 1 });
      }
      const seen = this.cuts[at + 1]?.replay || c.replay;
      if (m && !this.isOwn(c) && !seen && suggestFor(m).replay) this.replay(id);
      if (!this.notes.length) this.note('nothing_left');
      return;
    }
    this.comedy = Math.min(3, this.o.comedy + 1) as ComedyLevel;
    let [dressed, worded] = [0, 0];
    const effects: ClipEffect[] = [];
    const film = this.film();
    for (const c of film) {
      let next = c;
      if (c.effect === 'none' && c.mark === 'none' && !c.replay) next = this.dress(c, effects);
      if (next.effect !== c.effect || next.mark !== c.mark) dressed++;
      effects.push(next.effect);
      this.put(c.key, next);
      const ours = readyMade(c.caption);
      // Milder words get sharper ones; at the top already, others.
      if ((ours && (ours.level < this.comedy || this.o.comedy === 3)) || (!c.caption && c !== film[0])) {
        const caption = this.caption(this.of(c), false, this.comedy, c === film.at(-1));
        if (!caption) continue;
        this.put(c.key, { caption });
        worded++;
      }
    }
    if (dressed) this.note('effects', { n: dressed });
    if (worded) this.note('words', { n: worded });
    if (!this.cuts.some((c) => c.replay) && this.cuts.length < MAX_CLIPS) {
      const best = this.film().filter((c) => this.of(c)).sort((a, b) => embarrassing(this.of(b)!) - embarrassing(this.of(a)!))[0];
      if (best) this.replay(best.key);
    }
    if (!this.notes.length) this.note('nothing_left');
  }

  tone(comedy: ComedyLevel) {
    const harder = comedy >= this.o.comedy && comedy > 1;
    this.comedy = comedy;
    this.note('comedy', { n: comedy });
    let worded = 0;
    for (const c of this.film()) {
      const ours = readyMade(c.caption);
      if (!ours || (harder ? ours.level >= comedy : ours.level <= comedy)) continue;
      const caption = this.caption(this.of(c), false, comedy, c === this.film().at(-1));
      if (!caption) continue;
      this.put(c.key, { caption });
      worded++;
    }
    if (worded) this.note('words', { n: worded });
    if (comedy < 3) return;
    // No mercy: somebody has to say it out loud, wherever there is time to.
    if (this.voices === 'none') this.voices = 'one';
    this.speak();
  }

  /** Lines wherever there is time for one, the strongest moments first. */
  private speak() {
    let lines = 0;
    for (const c of [...this.film()].sort((a, b) => this.worth(b) - this.worth(a))) {
      if (isSaid(c.say) || c.replay) continue;
      this.put(c.key, { by: this.voices === 'two' && this.film().findIndex((x) => x.key === c.key) % 2 === 1 ? 'b' : 'a' });
      const say = this.line(c.key);
      if (!say) continue;
      this.put(c.key, { say });
      lines++;
    }
    if (lines) this.note('lines', { n: lines });
  }

  talk(voices: VoicePlan) {
    this.voices = voices;
    this.note('voices', { key: voices });
    if (voices === 'none') this.cuts = this.cuts.map((c) => ({ ...c, say: '' }));
    else {
      if (voices === 'one') this.cuts = this.cuts.map((c) => ({ ...c, by: 'a' }));
      this.speak();
    }
  }

  manner(style: CommentaryStyle) {
    this.style = style;
    this.note('style', { key: style });
    if (this.voices === 'none') return this.talk('one');
    let lines = 0;
    for (const { key, say } of this.film()) {
      // What is said about the picture stays true in any voice.
      const ours = isSaid(say) ? readyMade(say) : null;
      if (!ours || ours.about) continue;
      const next = this.line(key, true);
      if (!next) continue;
      this.put(key, { say: next });
      lines++;
    }
    if (lines) this.note('lines', { n: lines });
    else this.speak();
  }

  /** How much a moment is what was asked for. */
  private is(want: Ending, m: Moment) {
    if (want === 'funny') return 0;
    if (want === 'reaction') return this.isOwn(m) ? 1.4 : REACTIONS.includes(m.category) || (m.category === 'other' && isPeople(m)) ? 1.1 : 0;
    return m.category === want ? 1.4 : 0;
  }

  ending(want: Ending, momentId?: string) {
    const end = this.endAt();
    const last = this.cuts[end - 1];
    const used = new Set(this.cuts.map((c) => c.momentId));
    const score = (m: Moment) => this.is(want, m) + embarrassing(m) + (used.has(m.id) ? 0 : 0.25) - (m.id === last?.momentId ? 10 : 0) + 0.2 * this.r();
    const scored = this.free.map((m) => ({ m, s: score(m) })).sort((a, b) => b.s - a.s);
    const m = momentId ? this.free.find((x) => x.id === momentId) : scored.find((x) => x.m.id !== last?.momentId)?.m;
    if (!m) return this.note('no_other_moment');
    if (!momentId && want !== 'funny' && !this.is(want, m)) this.note('no_match', { key: want });

    // Already in the video: it goes last. Otherwise it is cut in, and the old ending makes room.
    const there = this.cuts.find((c, i) => c.momentId === m.id && !c.replay && i < end);
    const ends = !!last && (last.replay || last.role === 'punchline' || last.role === 'outro') && !this.isOwn(last) && last.key !== there?.key;
    const takeOut = ends && this.cuts.length > MIN_CLIPS + (there ? 1 : 0);
    if (!there && !takeOut && this.full()) return;
    let next: Cut = there ?? { ...clipOfMoment(m, this.long(m)), key: this.key() };
    if (!there && !this.isOwn(m)) next = { ...suggested(next, m, this.long(m)), key: next.key };
    const say = last && ends && readyMade(last.say) && !this.isOwn(m) ? { say: last.say, by: last.by } : {};
    next = { ...next, ...(isSaid(next.say) ? {} : say), role: this.isOwn(m) ? 'reaction' : 'punchline', transition: 'cut' };
    const rest = this.cuts.filter((c) => c.key !== next.key && !(takeOut && c.key === last.key));
    const at = rest.at(-1) && this.isOwn(rest.at(-1)!) && rest.at(-1)!.role === 'outro' ? rest.length - 1 : rest.length;
    this.cuts = [...rest.slice(0, at), next, ...rest.slice(at)];
    if (last && !takeOut && last.key !== next.key) {
      // It isn't the end any more.
      this.put(last.key, { role: last.role === 'punchline' || last.role === 'outro' ? 'build' : last.role, ...(say.say ? { say: '' } : {}) });
    }
    if (!next.caption || readyMade(next.caption)) this.put(next.key, { caption: this.isOwn(m) && m.transcript && m.transcript.length <= MAX_CLIP_CAPTION ? m.transcript : this.caption(m, this.isOwn(m), this.comedy, true) });
    this.note('ending', { at: next.key, key: this.isOwn(m) ? 'recording' : isKnown(m) ? m.category : undefined });
  }

  replace(id: string | null, momentId?: string) {
    const film = this.film();
    const c = id === null ? film.slice(1, -1).sort((a, b) => this.worth(a) - this.worth(b))[0] ?? film.at(-1) : this.find(id);
    if (!c) return;
    const used = new Set(this.cuts.map((x) => x.momentId));
    const own = this.isOwn(c);
    const others = momentId ? this.free.filter((m) => m.id === momentId) : alternatives(this.cuts, this.cuts.indexOf(c), this.free.filter((m) => this.isOwn(m) === own), this.o.mode).filter((m) => !used.has(m.id)).slice(0, 3);
    const m = this.any(others);
    if (!m) return this.note('no_other_moment');
    this.put(c.key, swapMoment(c, m, this.long(m)));
    this.refresh(c.key);
    this.note('replaced', { at: c.key });
  }

  react(after: string | null) {
    const stretches = this.free.filter((m) => this.isOwn(m));
    if (!stretches.length) return this.note('no_recording');
    if (after !== null && !this.find(after)) return;
    if (this.full()) return;
    const at = after === null ? null : this.cuts.findIndex((c) => c.key === after);
    const place = reactionPlaces(this.cuts, stretches, this.o.moments).find((p) => at === null || p.index === at);
    if (!place) return this.note('no_place');
    const m = place.stretch;
    const key = this.key();
    const caption = m.transcript && m.transcript.length <= MAX_CLIP_CAPTION ? m.transcript : this.caption(m, true, this.comedy);
    const clip: Cut = { ...clipOfMoment(m, this.long(m)), role: 'reaction', caption, key };
    this.cuts = [...this.cuts.slice(0, place.index + 1), clip, ...this.cuts.slice(place.index + 1)];
    this.note('reaction', { at: key });
  }

  shorten(id: string | null) {
    if (id === null) return this.length((this.total() / 1000) * 0.75);
    const c = this.find(id);
    if (!c) return;
    const next = this.resize(c, c.durationMs * 0.65);
    if (next.durationMs >= c.durationMs) return this.note('nothing_left');
    this.put(id, next);
    this.note('shortened', { at: id });
  }

  lengthen(id: string | null) {
    if (id === null) return this.length((this.total() / 1000) * 1.35);
    const c = this.find(id);
    if (!c) return;
    const next = this.resize(c, c.durationMs * 1.5);
    if (next.durationMs <= c.durationMs) return this.note('nothing_left');
    this.put(id, next);
    this.note('lengthened', { at: id });
  }

  length(seconds: number) {
    const target = Math.min(Math.max(3, seconds) * 1000, this.o.maxMs);
    if (seconds * 1000 > this.o.maxMs) this.note('plan_limit', { n: Math.round(this.o.maxMs / 1000) });
    // More than the clips have in them: more of what was found goes in, before the end.
    const longest = () => clipsTotalMs(this.cuts.map((c) => ({ ...c, durationMs: this.most(c) })));
    let added = 0;
    while (longest() < target && this.cuts.length < MAX_CLIPS) {
      const at = Math.max(1, this.endAt() - 1);
      const used = new Set(this.cuts.map((c) => c.momentId));
      const m = alternatives([...this.cuts.slice(0, at), { momentId: null }], at, this.free.filter((x) => !this.isOwn(x) && !used.has(x.id)), this.o.mode)[0];
      if (!m) break;
      const clip = this.dress({ ...clipOfMoment(m, this.long(m)), role: 'build', key: this.key() }, this.cuts.slice(0, at).map((c) => c.effect));
      this.cuts = [...this.cuts.slice(0, at), { ...clip, caption: this.caption(m, false, this.comedy) }, ...this.cuts.slice(at)];
      added++;
    }
    const gone = this.fit(target);
    if (added) this.note('added', { n: added });
    if (gone) this.note('left_out', { n: gone });
    const now = this.total();
    if (now < target - 1000) this.note('not_enough', { n: Math.round(now / 1000) });
    else this.note('length', { n: Math.round(now / 1000) });
  }

  remove(id: string) {
    const c = this.find(id);
    if (!c) return;
    if (this.cuts.length <= MIN_CLIPS) return this.note('too_few_clips', { n: MIN_CLIPS });
    this.note('removed', { n: this.o.clips.findIndex((x) => x.id === id) + 1 });
    this.cuts = this.cuts.filter((x) => x.key !== id);
  }

  move(id: string, to: number) {
    const c = this.find(id);
    if (!c) return;
    const at = Math.round(between(to, 0, this.cuts.length - 1));
    this.cuts = moveTo(this.cuts, this.cuts.indexOf(c), at);
    this.note('moved', { at: id });
  }

  replay(id: string | null) {
    const worth = (c: Cut) => embarrassing(this.of(c)!);
    const c = id === null ? this.film().filter((x) => this.of(x) && !x.replay).sort((a, b) => worth(b) - worth(a))[0] : this.find(id);
    if (!c) return void (id === null && this.note('which_clip'));
    if (!this.long(c) || this.full()) return;
    const key = this.key();
    const at = this.cuts.indexOf(c) + 1;
    this.cuts = [...this.cuts.slice(0, at), { ...replayOf(c, this.of(c) ?? null, this.long(c)), key }, ...this.cuts.slice(at)];
    this.note('replay', { at: key });
  }

  add(momentId: string | null, want: Ending, to: number | null, words: Pick<ClipChange, 'caption' | 'say' | 'by'>) {
    const used = new Set(this.cuts.map((c) => c.momentId));
    const best = () => this.free.filter((x) => !used.has(x.id) && (want === 'funny' || this.is(want, x))).sort((a, b) => this.is(want, b) + embarrassing(b) - this.is(want, a) - embarrassing(a))[0];
    const m = momentId ? this.free.find((x) => x.id === momentId) : best();
    if (!m) return this.note(momentId || want === 'funny' ? 'no_other_moment' : 'no_match', momentId ? {} : { key: want });
    if (this.full()) return;
    const key = this.key();
    const at = to === null ? this.endAt() : Math.round(between(to, 0, this.cuts.length));
    const clip: Cut = { ...clipOfMoment(m, this.long(m)), key, ...(this.isOwn(m) ? { role: 'reaction' as const } : {}) };
    this.cuts = [...this.cuts.slice(0, at), clip, ...this.cuts.slice(at)];
    if (words.caption === undefined) this.put(key, { caption: this.caption(m, this.isOwn(m), this.comedy) });
    this.words(key, words);
    this.note('added', { n: 1 });
  }

  private words(key: string, w: Pick<ClipChange, 'caption' | 'say' | 'by'>) {
    this.put(key, {
      ...(w.caption !== undefined ? { caption: w.caption.trim().slice(0, MAX_CLIP_CAPTION) } : {}),
      ...(w.say !== undefined ? { say: w.say.trim().slice(0, MAX_SAY) } : {}),
      ...(w.by ? { by: w.by } : {}),
    });
    if (w.say && isSaid(w.say) && this.voices === 'none') this.voices = w.by === 'b' ? 'two' : 'one';
  }

  change(id: string, set: ClipChange) {
    const c = this.find(id);
    if (!c) return;
    const long = this.long(c);
    this.words(id, set);
    let next = this.cuts.find((x) => x.key === id)!;
    if (set.speed || set.effect) next = restyle(next, { ...(set.speed ? { speed: set.speed } : {}), ...(set.effect ? { effect: set.effect } : {}) }, long);
    const m = this.of(c);
    if (set.effect && set.effect !== 'none' && m) next = slip(next, windowIn(m, sourceSpanMs(next), heartAt(next.effect, set.mark ?? next.mark)), long);
    next = { ...next, ...(set.mark ? { mark: set.mark, spot: next.spot ?? m?.focus ?? null } : {}), ...(set.sound ? { sound: set.sound } : {}), ...(set.look ? { look: set.look } : {}), ...(set.volume !== undefined ? { volume: between(set.volume, 0, 1.5) } : {}) };
    if (set.seconds) next = this.resize(next, set.seconds * 1000);
    this.put(id, next);
    this.note('changed', { at: id });
  }

  run(edits: MashupEdit[]): Edited {
    for (const e of edits) {
      if (e.do === 'language') this.speakIn(e.to);
      else if (e.do === 'funnier') this.funnier(e.clip);
      else if (e.do === 'tone') this.tone(e.comedy);
      else if (e.do === 'voices') this.talk(e.voices);
      else if (e.do === 'style') this.manner(e.style);
      else if (e.do === 'ending') this.ending(e.want, e.moment);
      else if (e.do === 'replace') this.replace(e.clip, e.moment);
      else if (e.do === 'react') this.react(e.after);
      else if (e.do === 'shorten') this.shorten(e.clip);
      else if (e.do === 'lengthen') this.lengthen(e.clip);
      else if (e.do === 'length') this.length(e.seconds);
      else if (e.do === 'remove') this.remove(e.clip);
      else if (e.do === 'move') this.move(e.clip, e.to);
      else if (e.do === 'replay') this.replay(e.clip);
      else if (e.do === 'add') this.add(e.moment, e.want ?? 'funny', e.to, e);
      else this.change(e.clip, e.set);
    }
    // What was written again since then isn't left over.
    const left = this.left.filter((l) => this.cuts.some((c) => c.key === l.key && c[l.field] === l.text)).length;
    if (left) this.note('own_words', { n: left });
    // What was added has to fit into what the plan allows.
    if (this.total() > this.o.maxMs) {
      const gone = this.fit(this.o.maxMs);
      this.note('plan_limit', { n: Math.round(this.o.maxMs / 1000) });
      if (gone) this.note('left_out', { n: gone });
    }
    const at = new Map(this.cuts.map((c, i) => [c.key, i + 1]));
    const known = new Set(this.o.clips.map((c) => c.id));
    const clips = this.cuts.map(({ key, id: _id, ...c }, i): TimelineClipInput => ({ ...(known.has(key) ? { id: key } : {}), ...c, transition: i === 0 ? 'cut' : c.transition }));
    const same = (a: TimelineClipInput, b: TimelineClipInput) => (Object.keys({ ...a, ...b }) as (keyof TimelineClipInput)[]).every((k) => a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k]));
    return {
      clips,
      changed: clips.length !== this.o.clips.length || !clips.every((c, i) => same(c, this.o.clips[i]!)),
      // A clip is called by its place in the video as it is now; one that is gone again isn't mentioned.
      notes: this.notes.flatMap(({ at: key, ...n }) => (key === undefined ? [n] : at.has(key) ? [{ ...n, n: at.get(key) }] : [])),
      comedy: this.comedy,
      voices: this.voices,
      style: this.style,
    };
  }
}

/** Does what was asked, in order, and says what was done and what wasn't. */
export const editMashup = (o: EditContext, edits: MashupEdit[]): Edited => new Editor(o).run(edits);
