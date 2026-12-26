import type { CommentaryStyle, LineSpeaker } from './mashup';
import { speechMs } from './talk';
import { containsEthiopic } from './text';

/**
 * What somebody says over the clips. A line is written the way it is said: `…` is a pause
 * and `*word*` is leaned on. The voices are narrators: never a player's or a coach's.
 */

export type SpeechPart = { text: string; strong: boolean } | { pauseMs: number };
export const PAUSE_MS = 450;

/** A line as its voice needs it: stretches of words, the stressed ones, and the pauses between them. */
export function speechParts(line: string): SpeechPart[] {
  const parts: SpeechPart[] = [];
  const words = (text: string, strong: boolean) => {
    text.split(/(?:…|\.{3,})/).forEach((t, i) => {
      if (i > 0) parts.push({ pauseMs: PAUSE_MS });
      const said = t.replaceAll('*', '').replace(/\s+/g, ' ').trim();
      if (/[\p{L}\p{N}]/u.test(said)) parts.push({ text: said, strong });
    });
  };
  let at = 0;
  for (const m of line.matchAll(/\*([^*]+)\*/g)) {
    words(line.slice(at, m.index), false);
    words(m[1]!, true);
    at = m.index + m[0].length;
  }
  words(line.slice(at), false);
  // Nobody waits before the first word or after the last.
  while (parts[0] && 'pauseMs' in parts[0]) parts.shift();
  while (parts.length && 'pauseMs' in parts.at(-1)!) parts.pop();
  return parts;
}

/** The same without the signs, for a voice that takes plain words. */
export const plainLine = (line: string) => line.replaceAll('*', '').replace(/\s+/g, ' ').trim();
/** Whether there is anything to say in it. */
export const isSaid = (line: string) => /[\p{L}\p{N}]/u.test(line);
/** A part of a line, in ms. Short Amharic sentences are slow ones: every letter is a syllable, and a voice stops after each sentence. */
const partMs = (text: string) => (containsEthiopic(text) ? (text.match(/\p{L}/gu)?.length ?? 0) * 165 + (text.match(/[.!?።](?=\s*\S)/g)?.length ?? 0) * 450 : speechMs(text));
/** About how long a line takes to say, in ms, until its voice is there. */
export const sayMs = (line: string) => speechParts(line).reduce((ms, p) => ms + ('pauseMs' in p ? p.pauseMs : partMs(p.text)), 0);

/** A line as subtitles: a few words at a time, each on the screen while it is said, over `ms` in all. */
export function saidChunks(line: string, ms: number): { text: string; fromMs: number; toMs: number }[] {
  const words = plainLine(line).split(' ').filter(Boolean);
  const long = containsEthiopic(line) ? 24 : 32;
  const chunks: string[] = [];
  let now = '';
  for (const w of words) {
    // A sentence or a pause ends a chunk, unless that leaves a crumb.
    if (now && (now.length + w.length + 1 > long || (/[.!?።…؟]$/.test(now) && now.length >= long * 0.35))) {
      chunks.push(now);
      now = '';
    }
    now = now ? `${now} ${w}` : w;
  }
  if (now) chunks.push(now);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  let at = 0;
  return chunks.map((text) => {
    const fromMs = Math.round(at);
    at += (text.length / total) * ms;
    return { text, fromMs, toMs: Math.round(at) };
  });
}

/** How a style changes a voice: its pace and its pitch, in percent. */
export interface Delivery {
  rate: number;
  pitch: number;
}
export const DELIVERY: Record<CommentaryStyle, Delivery> = {
  deadpan: { rate: -4, pitch: -6 },
  hype: { rate: 14, pitch: 10 },
  sarcastic: { rate: 0, pitch: 4 },
  elder: { rate: -10, pitch: -10 },
};
/** The one who answers doesn't talk like the one who starts. */
const OTHER: Record<CommentaryStyle, CommentaryStyle> = { deadpan: 'hype', hype: 'deadpan', sarcastic: 'hype', elder: 'sarcastic' };
export const styleOf = (by: LineSpeaker, style: CommentaryStyle) => (by === 'a' ? style : OTHER[style]);

/** Where a line plays in the finished video. */
export interface LinePlace {
  startMs: number;
  /** How long it may take: until the next line, or the end. */
  maxMs: number;
  /** How much faster it is said to fit. */
  tempo: number;
  /** Too long even so: its end is lost. */
  over: boolean;
}
const LEAD_MS = 200;
const GAP_MS = 150;
const MAX_TEMPO = 1.35;

/**
 * Every line starts with its clip and may run on over the clips after it, until somebody
 * speaks again. `clips`: where each clip is in the video; `lines`: how long each clip's line
 * is, null where nobody speaks.
 */
export function linePlaces(clips: { startMs: number; endMs: number }[], lines: (number | null)[]): (LinePlace | null)[] {
  const starts = clips.map((c) => c.startMs + LEAD_MS);
  const end = (clips.at(-1)?.endMs ?? 0) - GAP_MS;
  return lines.map((ms, i) => {
    if (ms === null) return null;
    const next = lines.findIndex((l, k) => k > i && l !== null);
    const maxMs = Math.max(400, (next < 0 ? end : starts[next]! - GAP_MS) - starts[i]!);
    const tempo = ms > maxMs ? Math.min(MAX_TEMPO, ms / maxMs) : 1;
    return { startMs: starts[i]!, maxMs, tempo, over: ms / tempo > maxMs + 60 };
  });
}

/** How loud a clip's own sound stays while somebody speaks over it, and how quickly it makes room (ms). */
export const UNDER_VOICE = 0.3;
const MAKE_ROOM_MS = 200;
/** How long a line really takes where it plays. */
export const lineTakesMs = (p: LinePlace, ms: number) => Math.min(p.maxMs, ms / p.tempo);
/** The clips' own loudness at a moment of the video, for the `spoken` stretches: 1, or less under a voice. */
export function ownLevelAt(ms: number, spoken: { fromMs: number; toMs: number }[]): number {
  const under = Math.max(0, ...spoken.map((s) => Math.min(1, (ms - s.fromMs) / MAKE_ROOM_MS + 1, (s.toMs - ms) / MAKE_ROOM_MS + 1)));
  return 1 - (1 - UNDER_VOICE) * Math.max(0, under);
}
