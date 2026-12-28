import { isSaid, linePlaces, sayMs, styleOf } from './commentary';
import { AGAIN_LINES, CATEGORY_LINES, CHAOS_ENDINGS, CHAOS_LINES, OPPOSITE_PAIRS, RECORDING_LINES, SIMILAR_PAIRS } from './mashup-captions';
import type { Transition } from './constants';
import { VIDEO_LANGUAGES, type VideoLanguage } from './languages';
import { COMMENTARY_STYLES, type ComedyLevel, type LineSpeaker, MAX_CLIP_CAPTION, MOMENT_CATEGORIES, type Moment, type MomentCategory, type RecordingRole, type StoryRole } from './mashup';
import { ARC_MODE, FORMAT_KEYS, FORMAT_WORDS, type FormatRecipe, ownFormat, PAIR_ARCS, type PlanFormat } from './mashup-formats';
import { CATEGORY_SAY, ROASTS, STYLE_LINES, VERDICTS } from './mashup-lines';
import { isKnown } from './mashup-moments';
import type { Slot, Story } from './mashup-slots';
import { computeTimeline } from './video';

/** What is written on the clips and said over them when no AI writes: the format's words and the ready-made lines. */

export type OwnTake = { m: Moment; role: RecordingRole };

/** Hands out each caption once, sharp ones only at their comedy level. */
function captioner({ input, format, r }: Story) {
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
  const mode = format ? ARC_MODE[format.arc] : input.mode;
  return {
    pair: () => {
      const p = draw(mode === 'opposite' ? OPPOSITE_PAIRS[language] : SIMILAR_PAIRS[language]);
      return p ? ([p[1], p[2]] as const) : null;
    },
    about: (m: Moment) => (isKnown(m) ? (draw(CATEGORY_LINES[language][m.category])?.[1] ?? null) : null),
    chaos: () => draw(CHAOS_LINES[language])?.[1] ?? '',
    ending: () => draw(CHAOS_ENDINGS[language])?.[1] ?? '',
    recording: (role: RecordingRole) => draw(RECORDING_LINES[language][role])?.[1] ?? '',
  };
}
type Captioner = ReturnType<typeof captioner>;

/** Words that were said, short enough to read as a caption. */
const spoken = (m: Moment) => (m.transcript.trim().length <= MAX_CLIP_CAPTION ? m.transcript.trim() : '');
const inTurn = (words: string[], i: number) => words[i % Math.max(1, words.length)] ?? '';

function modeCaptions(film: Slot[], write: Captioner, st: Story) {
  if (st.input.mode === 'chaotic') {
    film.forEach((s, i) => {
      const last = i === film.length - 1;
      if (s.reason === 'running_joke') return;
      // Not every clip talks: at the light level every other one is left alone.
      s.caption = write.about(s.m) ?? (last ? write.ending() : st.input.comedy > 1 || i % 2 === 0 ? write.chaos() : '');
    });
    return;
  }
  const ids = [...new Set(film.map((s) => s.pair))];
  ids.forEach((id, i) => {
    const [a, b] = film.filter((s) => s.pair === id);
    const p = write.pair();
    if (p && a && b) [a.caption, b.caption] = p;
    // The last word goes to what is known about the last clip.
    if (b && i === ids.length - 1) b.caption = (st.input.comedy >= 2 ? write.about(b.m) : null) ?? b.caption;
  });
}

function formatCaptions(film: Slot[], write: Captioner, st: Story) {
  const { arc, words } = st.format!;
  const clips = film.filter((s) => !s.extra);
  const ids = [...new Set(clips.map((s) => s.pair))];
  clips.forEach((s, i) => {
    const pair = ids.indexOf(s.pair);
    const mates = clips.filter((x) => x.pair === s.pair);
    const [starts, ends] = [s === mates[0], s === mates.at(-1)];
    if (arc === 'countdown') s.caption = words.first.length ? `${inTurn(words.first, 0)} ${clips.length - i}` : `${clips.length - i}`;
    else if (arc === 'escalation') s.caption = i === 0 && words.opening ? words.opening : (words.second[words.opening ? i - 1 : i] ?? write.about(s.m) ?? '');
    else if (arc === 'roast_battle') {
      if (s.pair === undefined) s.caption = words.ending || write.ending();
      else s.caption = starts ? `${inTurn(words.first, pair)} ${ids.filter((x) => x !== undefined).length > 1 ? pair + 1 : ''}`.trim() : inTurn(words.second, pair);
    } else if (arc === 'meanwhile') s.caption = s.reason === 'meanwhile' ? inTurn(words.first, pair) || write.chaos() : (write.about(s.m) ?? '');
    else if (arc === 'setup_punchline') s.caption = ends ? (write.about(s.m) ?? '') : '';
    else s.caption = starts ? inTurn(words.first, pair) : ends ? inTurn(words.second, pair) : '';
  });
  // A pair without its words gets ready-made ones.
  if (PAIR_ARCS.includes(arc) && !words.first.length && !words.second.length && arc !== 'roast_battle')
    for (const id of ids) {
      const mates = clips.filter((x) => x.pair === id);
      const p = write.pair();
      if (p && mates.length > 1) [mates[0]!.caption, mates.at(-1)!.caption] = p;
    }
  // The opening and the last word go where nothing is written, or on a repeat made for them.
  const [first, last] = [film[0]!, film.at(-1)!];
  if (words.opening && (!first.caption || first.extra)) first.caption = words.opening;
  if (words.ending && (!last.caption || last.extra)) last.caption = words.ending;
  for (const s of film) if (s.caption) s.look = st.format!.look;
}

export function writeCaptions(slots: Slot[], own: OwnTake[], st: Story): void {
  const write = captioner(st);
  const role = new Map(own.map((o) => [o.m.id, o.role]));
  const film = slots.filter((s) => !s.own);
  if (film.length && new Set(film.map((s) => s.m.id)).size === 1) {
    // One moment: shown, then shown again slowly.
    [film[0]!.caption, film.at(-1)!.caption] = AGAIN_LINES[st.input.language];
  } else if (film.length) (st.format ? formatCaptions : modeCaptions)(film, write, st);
  for (const s of slots) if (s.own) s.caption = spoken(s.m) || write.recording(role.get(s.m.id) ?? 'reaction');
}

const SAY_FIRST: StoryRole[] = ['punchline', 'twist', 'hook', 'setup', 'build', 'reaction', 'intro', 'outro'];
/** Ready-made lines are chosen to be said without hurry, and to leave the match some air; in an argument nobody waits. */
export const CALM = { tempo: 1.12, share: 0.75 };
export const HEATED = { tempo: 1.33, share: 1 };

/**
 * Whether everything can be said that `lengths` holds (ms per clip; null: nobody speaks; for the
 * creator's own clips, how long they talk): unhurried enough, and done before the creator starts.
 */
export function lineRoom(clips: { durationMs: number; transition: Transition; own?: boolean }[], room: { tempo: number; share: number } = CALM): (lengths: (number | null)[]) => boolean {
  const { entries, totalMs } = computeTimeline(clips.map((s, i) => ({ id: String(i), durationMs: s.durationMs, transition: i === 0 ? ('cut' as const) : s.transition })));
  return (all) => {
    const talk = all.reduce((sum: number, ms, i) => sum + (ms === null || clips[i]!.own ? 0 : ms), 0);
    // The creator starts talking as their clip starts: whoever is before them must be done by then.
    const done = (i: number, from: number) => entries.every((e, k) => k <= i || !clips[k]!.own || from + all[i]! <= e.startMs + 100);
    return talk <= totalMs * room.share && linePlaces(entries, all).every((p, i) => !p || clips[i]!.own || (p.tempo <= room.tempo && done(i, p.startMs)));
  };
}

/** Gives the commentators their lines: an opening, a last word, and between them whatever there is time for. Nobody talks over the creator. */
export function writeLines(slots: (Slot & { durationMs: number })[], st: Story): void {
  const { input, r } = st;
  const voices = input.voices ?? 'none';
  if (voices === 'none') return;
  const taken = slots.map((s) => (s.own ? s.durationMs : null));
  const used = new Set<string>();
  const style = input.style ?? 'sarcastic';
  const lines = STYLE_LINES[input.language];
  const roomFor = lineRoom(slots, st.format?.arc === 'roast_battle' ? HEATED : CALM);
  const fits = (put: [number, string][]) => {
    const all = [...taken];
    for (const [i, line] of put) all[i] = sayMs(line);
    return roomFor(all);
  };
  const say = (i: number, line: string, by: LineSpeaker) => {
    Object.assign(slots[i]!, { say: line, by });
    taken[i] = sayMs(line);
    used.add(line);
  };
  const any = <T>(list: T[]) => list[Math.floor(r() * list.length)];
  const put = (i: number, by: LineSpeaker, from: string[]) => {
    const line = any(from.filter((l) => !used.has(l) && fits([[i, l]])));
    if (line) say(i, line, by);
    return !!line;
  };
  const film = slots.flatMap((s, i) => (s.own ? [] : [i]));
  const last = film.at(-1);
  if (last === undefined) return;

  if (st.format?.arc === 'roast_battle') {
    put(last, 'a', VERDICTS[input.language]);
    const by: LineSpeaker = voices === 'two' ? 'b' : 'a';
    const rounds = [...new Set(film.map((i) => slots[i]!.pair))].flatMap((id) => {
      const [first, second] = film.filter((i) => slots[i]!.pair === id && !slots[i]!.extra);
      return id === undefined || first === undefined || second === undefined ? [] : [{ first, second }];
    });
    const words = lines[styleOf('a', style)].any;
    const short = words.reduce((x, y) => (sayMs(y) < sayMs(x) ? y : x));
    rounds.forEach(({ first, second }, k) => {
      slots[second]!.by = by;
      // An answer may run on over the next round, but not so far that nobody can open that one.
      const later = rounds.slice(k + 1).map((r): [number, string] => [r.first, short]);
      const fitting = (rest: [number, string][]) => any(ROASTS[input.language].filter(([a, b]) => !used.has(a) && fits([[first, a], [second, b], ...rest])));
      const roast = fitting(later) ?? (put(first, 'a', words) ? undefined : fitting([]));
      if (!roast) return;
      say(first, roast[0], 'a');
      say(second, roast[1], by);
    });
    return;
  }
  const speaker = (i: number): LineSpeaker => (voices === 'two' && film.indexOf(i) % 2 === 1 ? 'b' : 'a');
  const of = (i: number) => lines[styleOf(speaker(i), style)];
  put(last, speaker(last), of(last).ending);
  if (film[0] !== last) put(film[0]!, speaker(film[0]!), of(film[0]!).opening);
  const rest = film.filter((i) => !slots[i]!.say && !slots[i]!.extra).sort((a, b) => SAY_FIRST.indexOf(slots[a]!.role) - SAY_FIRST.indexOf(slots[b]!.role));
  for (const i of rest) {
    const { m } = slots[i]!;
    // What happened, if somebody said so; otherwise something that is always true.
    if (!(isKnown(m) && put(i, speaker(i), CATEGORY_SAY[input.language][m.category] ?? []))) put(i, speaker(i), of(i).any);
  }
}

interface Ready {
  /** From which comedy level it is written. */
  level: ComedyLevel;
  /** The kind of moment it is about; null: it fits anything. */
  about: MomentCategory | null;
}
type Word = Ready & { text: string };
let banks: Record<VideoLanguage, Word[]> | null = null;
/** Everything the app writes by itself, in one language. Every joke is at the same place in every language. */
function bank(language: VideoLanguage): Word[] {
  const all: Word[] = [];
  const put = (text: string, level: ComedyLevel = 1, about: MomentCategory | null = null) => all.push({ text, level, about });
  for (const [level, a, b] of [...OPPOSITE_PAIRS[language], ...SIMILAR_PAIRS[language]]) [a, b].forEach((t) => put(t, level));
  for (const [level, t] of [...CHAOS_LINES[language], ...CHAOS_ENDINGS[language], ...(RECORDING_LINES[language].reaction ?? [])]) put(t, level);
  for (const key of FORMAT_KEYS) {
    const w = FORMAT_WORDS[language][key];
    [...w.first, ...w.second, w.opening, w.ending].forEach((t) => put(t));
  }
  AGAIN_LINES[language].forEach((t) => put(t));
  for (const style of COMMENTARY_STYLES) {
    const l = STYLE_LINES[language][style];
    [...l.opening, ...l.any, ...l.ending].forEach((t) => put(t));
  }
  for (const t of [...ROASTS[language].flat(), ...VERDICTS[language]]) put(t);
  for (const category of MOMENT_CATEGORIES) {
    for (const [level, t] of CATEGORY_LINES[language][category] ?? []) put(t, level, category);
    for (const t of CATEGORY_SAY[language][category] ?? []) put(t, 1, category);
  }
  return all;
}
const bankOf = (language: VideoLanguage) => (banks ??= Object.fromEntries(VIDEO_LANGUAGES.map((l) => [l, bank(l)])) as Record<VideoLanguage, Word[]>)[language];
/** "Round 2" and "Number 3" are a format's word and a count. */
const COUNT = /\s*\d+$/;

let ready: Map<string, Ready> | null = null;
/** What the app wrote by itself, so that it can be written again: a creator's (or an AI's) own words are left alone. Null: not ours. */
export function readyMade(text: string): Ready | null {
  if (!ready) {
    ready = new Map();
    for (const language of VIDEO_LANGUAGES) for (const { text: t, level, about } of bankOf(language)) if (t && !ready.has(t)) ready.set(t, { level, about });
  }
  return ready.get(text) ?? ready.get(text.replace(COUNT, '')) ?? (/^\d+$/.test(text) ? { level: 1, about: null } : null);
}

/**
 * One of the app's own lines as the app says it in another language: the same joke, written
 * for the people who speak it. `from`: the language it is most likely in. Null: not ours.
 */
export function sameIn(text: string, to: VideoLanguage, from: VideoLanguage = to): string | null {
  if (!text.trim() || /^\d+$/.test(text)) return text;
  const find = (t: string) => {
    for (const language of new Set([from, to, ...VIDEO_LANGUAGES])) {
      const at = bankOf(language).findIndex((w) => w.text === t);
      if (at >= 0) return bankOf(to)[at]!.text;
    }
    return null;
  };
  const whole = find(text);
  if (whole !== null) return whole;
  const count = COUNT.exec(text);
  const word = count && find(text.slice(0, count.index));
  return word ? `${word}${count[0]}` : null;
}

/** Whether everything written on these clips and said over them is the app's own: then another language needs nobody to write it. */
export const allReadyMade = (clips: { caption: string; say: string }[]) => clips.every((c) => [c.caption, c.say].every((t) => !t.trim() || readyMade(t) !== null));

/** A creator's own format in a video's language: labels they kept from a ready-made one are written in it, their own stay. */
export function ownFormatIn(recipe: FormatRecipe, language: VideoLanguage): PlanFormat {
  const say = (t: string) => (t ? (sameIn(t, language) ?? t) : t);
  return ownFormat({ ...recipe, first: say(recipe.first), second: say(recipe.second), opening: say(recipe.opening), ending: say(recipe.ending) });
}

/** The lines of a timeline as they will be said, `null` where nobody speaks. `known`: how long a spoken line really is. */
export const lineLengths = (clips: { say: string; by: LineSpeaker }[], known: (by: LineSpeaker, text: string) => number | undefined = () => undefined): (number | null)[] =>
  clips.map((c) => (isSaid(c.say) ? (known(c.by, c.say) ?? sayMs(c.say)) : null));
