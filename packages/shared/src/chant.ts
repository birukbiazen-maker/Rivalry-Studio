/**
 * Fan chants: words set on a drum's beat. A leader calls, the crowd answers, and everyone
 * claps where the words leave room. The plan (which word on which beat, which claps) comes
 * from the words alone, so the voices (made word by word to fit it), the drum, the clapping
 * hands, the mouths and the words lighting up all follow the same grid, in the editor's
 * preview and in the video. Shouted in rhythm, not sung: there is no melody.
 */
import { CHANT_PACES, type ChantPace, type ChantPart, MAX_CHANT_CHARS, MAX_CHANT_LINES } from './constants';
import type { VoiceSpeech } from './schemas';
import { loudnessAt, SPEECH_RATE, spreadLines } from './talk';
import { isEthiopicChar } from './text';

/** A chant's words, as the contract (chantSchema) has them. */
export interface ChantWords {
  lines: { by: ChantPart; text: string }[];
  pace: ChantPace;
  times: number;
}

/** Seconds from one drum beat to the next. */
export const CHANT_STEP: Record<ChantPace, number> = { steady: 0.54, fast: 0.44 };
/** Two beats of drum before the first word, so everyone comes in together. */
export const COUNT_IN = 2;
/** After the last beat: the cheer, and the change to the next scene. */
export const CHANT_TAIL_MS = 1600;
/** The longest a chant may take, sung as often as it is, its count-in and cheer included: a scene is at most 20 s. */
export const CHANT_MAX_MS = 20000;
/** Claps in a whole bar of clapping, in beats: clap, clap, clap-clap-clap. */
const CLAP_BAR = [0, 1, 2, 2.5, 3];

/** A word on the grid: from `at`, `beats` long (in beats from the chant's start). */
export interface PlannedWord {
  text: string;
  at: number;
  beats: number;
}
export interface PlannedLine {
  /** Which of the chant's lines, and which time through (from 0). */
  line: number;
  time: number;
  by: ChantPart;
  words: PlannedWord[];
  at: number;
  /** Beats with words in them; the rest of the bar is for claps. */
  beats: number;
}
export interface ChantPlan {
  /** Seconds per beat. */
  step: number;
  lines: PlannedLine[];
  /** When everybody claps, in beats. */
  claps: number[];
  /** The whole chant, count-in included, in beats. */
  beats: number;
}

/** The words of a line; punctuation on its own belongs to the word before it. */
export function chantWords(text: string): string[] {
  const words: string[] = [];
  for (const token of text.replace(/[፡]/g, ' ').trim().split(/\s+/).filter(Boolean)) {
    if (/[\p{L}\p{N}]/u.test(token) || !words.length) words.push(token);
    else words[words.length - 1] += ` ${token}`;
  }
  return words;
}

/** Roughly how many syllables a word has: an Ethiopic letter is one; in English, its groups of vowels. */
export function syllables(word: string): number {
  let ethiopic = 0;
  let digits = 0;
  for (const ch of word) {
    if (/\p{L}/u.test(ch) && isEthiopicChar(ch)) ethiopic++;
    else if (/\p{N}/u.test(ch)) digits++;
  }
  const latin = word.toLowerCase().replace(/[^a-zà-ÿ]/g, '');
  const vowels = latin.replace(/(?<=[aeiouy].*[^aeiouyl])e$/, '').match(/[aeiouyà-ÿ]+/g)?.length ?? (latin ? 1 : 0);
  return Math.max(1, ethiopic + vowels + digits);
}

/** Two syllables to a beat: short words get one beat, longer ones as many as they need. */
const beatsOf = (word: string) => Math.min(4, Math.ceil(syllables(word) / 2));

/** The chant on the beat: words, then claps to the end of each bar. */
export function chantPlan(chant: ChantWords): ChantPlan {
  const lines: PlannedLine[] = [];
  const claps: number[] = [];
  let at = COUNT_IN;
  for (let time = 0; time < chant.times; time++) {
    chant.lines.forEach((l, line) => {
      let beat = at;
      const words = chantWords(l.text).map((text) => {
        const word = { text, at: beat, beats: beatsOf(text) };
        beat += word.beats;
        return word;
      });
      const beats = beat - at;
      lines.push({ line, time, by: l.by, words, at, beats });
      const rest = (4 - (beats % 4)) % 4;
      const ends = line === chant.lines.length - 1;
      // The crowd claps what is left of its own bar; after a call, only the drum: the answer comes next.
      if (l.by === 'crowd' || ends) for (let i = 0; i < rest; i++) claps.push(beat + i);
      at = beat + rest;
      // Each time through ends in clapping: a bar of it, unless the last line left room already.
      if (ends && rest < 2) {
        claps.push(...CLAP_BAR.map((c) => at + c));
        at += 4;
      }
    });
  }
  return { step: CHANT_STEP[chant.pace], lines, claps, beats: at };
}

/** How long the chant itself is, from the first drum beat to the last clap, in seconds. */
export const chantLength = (plan: ChantPlan) => plan.beats * plan.step;
/** How long a scene needs to be for a chant, cheer included, in milliseconds. */
export const chantMs = (chant: ChantWords) => Math.round(chantLength(chantPlan(chant)) * 1000) + CHANT_TAIL_MS;
/** The most times a chant can be sung in `ms` (at least once). */
export const chantTimesIn = (chant: ChantWords, ms: number, most: number) => {
  let times = 1;
  while (times < most && chantMs({ ...chant, times: times + 1 }) <= ms) times++;
  return times;
};
/** The slowest pace at which one time through fits in `ms`; null: it fits at none. */
export const chantPaceIn = (lines: ChantWords['lines'], ms: number): ChantPace | null => CHANT_PACES.find((pace) => chantMs({ lines, pace, times: 1 }) <= ms) ?? null;

/**
 * A narrator's words as a chant's lines: call and answer, sentence by sentence, the same
 * thing said twice kept together. Empty when they are too many or too long to shout.
 */
export function chantFromText(text: string): ChantWords['lines'] {
  const said: string[] = [];
  for (const m of text.match(/[^\n]+?(?:[.!?።…]+(?=\s|$)|(?=\n|$))/g) ?? []) {
    const s = m.trim();
    if (!/[\p{L}\p{N}]/u.test(s)) continue;
    const before = said.at(-1);
    if (before?.endsWith(s) && `${before} ${s}`.length <= MAX_CHANT_CHARS) said[said.length - 1] = `${before} ${s}`;
    else said.push(s);
  }
  const lines = said.map((s, i) => ({ by: said.length > 1 && i % 2 === 0 ? ('leader' as const) : ('crowd' as const), text: s }));
  return lines.length <= MAX_CHANT_LINES && lines.every((l) => l.text.length <= MAX_CHANT_CHARS) && chantPaceIn(lines, CHANT_MAX_MS) ? lines : [];
}

/* ------------------------------------------------------------------ track */

/** A word on its scene's clock, in seconds. */
export interface TrackWord {
  text: string;
  from: number;
  to: number;
}
export interface TrackLine {
  by: ChantPart;
  text: string;
  words: TrackWord[];
  from: number;
  to: number;
}
/** A chant on its scene's clock: what the drawing and the sounds follow. */
export interface ChantTrack {
  lines: TrackLine[];
  /** The first drum beat, and seconds per beat. */
  start: number;
  step: number;
  /** Drum beats and claps, in seconds. */
  beats: number[];
  claps: number[];
  /** When the chant is over and the cheering starts. */
  end: number;
  /** The drum and the claps are heard. Not with the creator's own recording: it has its own rhythm. */
  drum: boolean;
  /** The words light up on the screen as they are shouted. */
  words: boolean;
  /** The recording's loudness, for the mouths (empty: the mouths follow the words). */
  loudness: string;
  rate: number;
  speed: number;
}

/**
 * A chant on its scene's clock. With the crowd's voices (made on the grid), or with none,
 * it runs on the drum from `fromMs`, `speed` times faster. With the creator's own recording
 * (`recording`) the words are shared out over it, line by line at its pauses.
 */
export function chantTrack(o: {
  chant: ChantWords;
  fromMs?: number;
  speed?: number;
  recording?: { durationMs: number; speech: VoiceSpeech | null } | null;
  words?: boolean;
}): ChantTrack {
  const speed = o.speed ?? 1;
  const start = (o.fromMs ?? 0) / 1000;
  const base = { start, words: o.words ?? true, speed, rate: o.recording?.speech?.rate ?? SPEECH_RATE };
  if (o.recording) {
    // Said once through, however often the crowd would sing it.
    const plan = chantPlan({ ...o.chant, times: 1 });
    const length = o.recording.durationMs / 1000;
    const loudness = o.recording.speech?.loudness ?? '';
    const spans = spreadLines(plan.lines.map((l) => l.words.map((w) => w.text).join(' ')), length, loudness, base.rate);
    const lines = plan.lines.map((l, i) => {
      const { from, to } = spans[i]!;
      const at = (beat: number) => start + (from + ((beat - l.at) / l.beats) * (to - from)) / speed;
      return { by: l.by, text: o.chant.lines[l.line]!.text, from: at(l.at), to: at(l.at + l.beats), words: l.words.map((w) => ({ text: w.text, from: at(w.at), to: at(w.at + w.beats) })) };
    });
    const step = plan.step / speed;
    const end = start + length / speed;
    return { ...base, lines, step, beats: gridOf(start, step, end), claps: [], end, drum: false, loudness };
  }
  const plan = chantPlan(o.chant);
  const step = plan.step / speed;
  const at = (beat: number) => start + beat * step;
  return {
    ...base,
    lines: plan.lines.map((l) => ({
      by: l.by,
      text: o.chant.lines[l.line]!.text,
      from: at(l.at),
      to: at(l.at + l.beats),
      words: l.words.map((w) => ({ text: w.text, from: at(w.at), to: at(w.at + w.beats) })),
    })),
    step,
    beats: Array.from({ length: plan.beats }, (_, i) => at(i)),
    claps: plan.claps.map(at),
    end: at(plan.beats),
    drum: true,
    loudness: '',
  };
}
const gridOf = (start: number, step: number, end: number) => Array.from({ length: Math.max(0, Math.ceil((end - start) / step - 1e-6)) }, (_, i) => start + i * step);

/** The line being shouted at `T` (−1: only the drum and the claps). */
export const chantLineAt = (track: ChantTrack, T: number) => track.lines.findIndex((l) => T >= l.from && T < l.to);

/** How far the mouths of the ones shouting at `T` are open, 0–1; 0 for the others. */
export function chantMouth(track: ChantTrack, by: ChantPart, T: number): number {
  const line = track.lines[chantLineAt(track, T)];
  if (line?.by !== by) return 0;
  if (track.loudness) return loudnessAt(track.loudness, (T - track.start) * track.speed * track.rate);
  const word = line.words.find((w) => T >= w.from && T < w.to);
  if (!word) return 0;
  // Wide open as the word lands on the beat, closing before the next; long words reopen on each beat.
  const u = ((T - word.from) % track.step) / track.step;
  const last = word.to - T < track.step;
  return Math.max(last && u > 0.85 ? 0 : 0.35, Math.min(1, u / 0.12) * (1 - 0.65 * Math.max(0, u - 0.25)));
}

/** How far apart clapping hands are at `T`: 0 together (at each clap), 1 apart. */
export function handsApart(track: ChantTrack, T: number): number {
  let before = -Infinity;
  let after = Infinity;
  for (const c of track.claps) {
    if (c <= T) before = c;
    else {
      after = c;
      break;
    }
  }
  // Opening after a clap and closing for the next, at the same quick speed; held apart in longer gaps.
  const reach = track.step * 0.5;
  const d = Math.min(T - before, after - T, Math.min(reach, (after - before) / 2));
  const full = Math.min(reach, Number.isFinite(after - before) ? (after - before) / 2 : reach);
  return Math.sin((Math.PI / 2) * Math.max(0, Math.min(1, d / full)));
}

/** Is everyone clapping around `T`? From just before the first of a run of claps to just after its last. */
export const clappingAt = (track: ChantTrack, T: number) => {
  const reach = track.step * 0.45;
  return track.claps.some((c, i) => (T >= c - reach && T <= c + reach) || (T > c && T < (track.claps[i + 1] ?? -1) && track.claps[i + 1]! - c <= track.step * 1.01));
};
