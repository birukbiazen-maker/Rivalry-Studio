/**
 * Conversations: who speaks when in a scene, and how far mouths are open. Worked out from
 * the voice-over itself (its loudness over time), so lips follow the sound that is heard,
 * whether a voice was generated, saved or recorded. The renderer and the editor preview
 * use the same track. Drawing is in sim-talk.ts, the acting in talk-scripts.ts.
 */
import { containsArabic } from './languages';
import { containsEthiopic } from './text';
import { MAX_LINE_CHARS, MAX_LINES, rivalVoice, type Speaker, type VoiceId, VOICES } from './constants';
import type { SceneLine, VoiceSpeech } from './schemas';

/** Loudness readings a second: enough for lips, small enough to store. */
export const SPEECH_RATE = 25;
/** The pause between two lines of a conversation, in seconds. */
export const LINE_GAP = 0.28;

/** A line of a conversation on its scene's clock, in seconds. */
export interface SpokenLine {
  speaker: Speaker;
  text: string;
  from: number;
  to: number;
}
export interface TalkTrack {
  lines: SpokenLine[];
  /** The voice's loudness (digits 0–9, `rate` a second); empty when there is no voice: mouths then move with the words. */
  loudness: string;
  rate: number;
  /** When the voice starts on the scene's clock (s), and how much faster than recorded it plays. */
  voiceFrom: number;
  speed: number;
  /** Speech bubbles beside whoever speaks. */
  bubbles: boolean;
  /** Who has long, braided hair (a character looks like the voice they speak with). */
  braids?: Speaker[];
}

/**
 * How loud a voice is over time, as digits: 0 silence, 9 its loudest speech. Relative to
 * the voice itself, so a quiet recording opens the mouth as far as a loud one.
 */
export function loudnessOf(samples: ArrayLike<number>, sampleRate: number, rate = SPEECH_RATE): string {
  const step = sampleRate / rate;
  const n = Math.ceil(samples.length / step);
  const rms: number[] = [];
  for (let i = 0; i < n; i++) {
    const from = Math.floor(i * step);
    const to = Math.min(samples.length, Math.floor((i + 1) * step));
    let sum = 0;
    for (let k = from; k < to; k++) sum += samples[k]! * samples[k]!;
    rms.push(Math.sqrt(sum / Math.max(1, to - from)));
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const peak = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  if (!(peak > 0)) return '0'.repeat(n);
  // Below a twentieth of the loudest speech is room noise: the mouth is closed.
  return rms.map((v) => (v < peak * 0.05 ? 0 : Math.min(9, Math.max(1, Math.round(9 * (v / peak) ** 0.75))))).join('');
}

/** Pauses in a voice: runs of near-silence of at least `min` seconds, in seconds. */
function pausesOf(loudness: string, rate: number, min = 0.12) {
  const out: { from: number; to: number }[] = [];
  let start = -1;
  for (let i = 0; i <= loudness.length; i++) {
    const quiet = i < loudness.length && Number(loudness[i]) <= 1;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if ((i - start) / rate >= min) out.push({ from: start / rate, to: i / rate });
      start = -1;
    }
  }
  return out;
}

/**
 * When each line is said within a voice of `length` seconds whose lines aren't marked (a
 * fan's own recording of the whole exchange): shared out by the lines' lengths, with each
 * change of speaker moved to the pause nearest to where it is due (longer pauses win).
 */
export function spreadLines(texts: string[], length: number, loudness = '', rate = SPEECH_RATE): { from: number; to: number }[] {
  const weights = texts.map((t) => Array.from(t.trim()).length + 6);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const pauses = pausesOf(loudness, rate);
  const spans: { from: number; to: number }[] = [];
  let from = 0;
  let due = 0;
  weights.forEach((w, i) => {
    due += (w / total) * length;
    if (i === weights.length - 1) {
      spans.push({ from, to: length });
      return;
    }
    // Never further off than half of the shorter neighbouring line.
    const reach = Math.max(0.4, (0.5 * Math.min(w, weights[i + 1]!) * length) / total);
    let best: { from: number; to: number } | null = null;
    let bestScore = Infinity;
    for (const p of pauses) {
      const off = Math.abs((p.from + p.to) / 2 - due);
      if (off > reach || p.from <= from + 0.2 || p.to >= length - 0.1) continue;
      const score = off - 2 * Math.min(1, p.to - p.from);
      if (score < bestScore) [best, bestScore] = [p, score];
    }
    const cut = best ?? { from: due, to: due };
    spans.push({ from, to: cut.from });
    from = cut.to;
  });
  return spans;
}

/** A comfortable talking pace, in characters a second (used while there is no voice yet). An Ethiopic letter is a whole syllable, and Arabic leaves its short vowels out. */
const pace = (text: string) => (containsEthiopic(text) ? 9.5 : containsArabic(text) ? 10.5 : 13);
/** About how long a text takes to say, in milliseconds. */
export const speechMs = (text: string) => Math.round((Array.from(text.trim()).length / pace(text)) * 1000);

/** How long a conversation needs, in milliseconds: its words at a talking pace, the pauses, and the last laugh. */
export const talkMs = (lines: Pick<SceneLine, 'text'>[]) =>
  Math.round(lines.reduce((a, l) => a + Array.from(l.text.trim()).length / pace(l.text) + LINE_GAP, 0) * 1000) + TALK_TAIL_MS;
/** Room after the last word for the reaction (the fan laughs, the rival doesn't), plus the scene change. */
export const TALK_TAIL_MS = 1500;

/**
 * A narration turned into a conversation: its sentences, taken in turns so the fan has the
 * last word. Sentences that don't fit the limits are left out of the turns, not cut in half,
 * unless the only one is too long.
 */
export function linesFromText(text: string): SceneLine[] {
  const said = (text.match(/[^\n]+?(?:[.!?።…]+(?=\s|$)|(?=\n|$))/g) ?? []).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
  const fits = said.filter((s) => s.length <= MAX_LINE_CHARS).slice(0, MAX_LINES);
  const texts = fits.length ? fits : said.slice(0, 1).map((s) => s.slice(0, MAX_LINE_CHARS).trim());
  return texts.map((t, i) => ({ speaker: (texts.length - 1 - i) % 2 === 0 ? 'hero' : 'villain', text: t }));
}

/** Who has braids: whoever speaks with a woman's voice. (A saved or recorded voice says nothing about that.) */
export const braidsFor = (settings: { voiceId: string; rivalVoiceId: string }, language: string): Speaker[] => [
  ...(VOICES[settings.voiceId as VoiceId]?.gender === 'female' ? (['hero'] as const) : []),
  ...(VOICES[rivalVoice(settings, language)].gender === 'female' ? (['villain'] as const) : []),
];

/** A scene's conversation on its clock: from its voice-over where it has one, else at a talking pace. */
export function talkTrack(o: {
  lines: SceneLine[];
  /** The scene's length. */
  durationMs: number;
  /** The voice-over's length and sound; none: the lines are paced to the scene. */
  voiceMs?: number | null;
  speech?: VoiceSpeech | null;
  /** Where the voice starts in the scene, and how much it is sped up to fit. */
  voiceFromMs?: number;
  speed?: number;
  bubbles?: boolean;
  braids?: Speaker[];
}): TalkTrack {
  const texts = o.lines.map((l) => l.text);
  const speed = o.speed ?? 1;
  const voiceFrom = (o.voiceFromMs ?? 0) / 1000;
  const on = (spans: { from: number; to: number }[]) => o.lines.map((l, i) => ({ speaker: l.speaker, text: l.text, from: voiceFrom + spans[i]!.from / speed, to: voiceFrom + spans[i]!.to / speed }));
  const base = { rate: o.speech?.rate ?? SPEECH_RATE, loudness: o.voiceMs ? (o.speech?.loudness ?? '') : '', voiceFrom, speed, bubbles: o.bubbles ?? true, braids: o.braids ?? [] };
  if (o.voiceMs) {
    const marked = o.speech?.spans.length === o.lines.length ? o.speech.spans.map((s) => ({ from: s.fromMs / 1000, to: s.toMs / 1000 })) : null;
    return { ...base, lines: on(marked ?? spreadLines(texts, o.voiceMs / 1000, base.loudness, base.rate)) };
  }
  // No voice: leave time for the last reaction, and don't drag short lines out.
  const chars = texts.reduce((a, t) => a + Array.from(t).length + 6, 0);
  const length = Math.max(0.8, Math.min((o.durationMs / 1000 - voiceFrom) * 0.82, chars / pace(texts.join(' ')) + 0.4));
  const spans = spreadLines(texts, length).map((s, i, all) => ({ from: s.from, to: i < all.length - 1 ? Math.max(s.from + 0.2, s.to - 0.2) : s.to }));
  return { ...base, speed: 1, lines: on(spans) };
}

/** The line being said at `T` seconds into the scene (−1: nobody is speaking). */
export const lineAt = (track: TalkTrack, T: number) => track.lines.findIndex((l) => T >= l.from && T < l.to);

/** When the talking ends, in seconds. */
export const talkEnd = (track: TalkTrack) => track.lines.reduce((a, l) => Math.max(a, l.to), 0);

/**
 * How far the speaker's mouth is open at `T`: 0 (closed) to 1. From the voice's loudness
 * at that instant; with no voice, syllables at a talking pace.
 */
export function mouthAt(track: TalkTrack, T: number): number {
  if (lineAt(track, T) < 0) return 0;
  if (!track.loudness) {
    const beat = Math.abs(Math.sin(T * 13.2)) * (0.65 + 0.35 * Math.sin(T * 5.1 + 1));
    return Math.sin(T * 2.7) > 0.93 ? 0 : Math.max(0, Math.min(1, beat));
  }
  return loudnessAt(track.loudness, (T - track.voiceFrom) * track.speed * track.rate);
}

/** How loud a voice is (0–1) at a point in its loudness readings, blended between them. */
export function loudnessAt(loudness: string, reading: number): number {
  const at = reading - 0.5;
  const read = (i: number) => Number(loudness[Math.max(0, Math.min(loudness.length - 1, i))] ?? 0) / 9;
  const i = Math.floor(at);
  return read(i) + (read(i + 1) - read(i)) * (at - i);
}
