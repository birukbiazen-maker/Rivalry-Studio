import { type ChantPart, type ChantPlan, chantLength, type Language, loudnessOf, SPEECH_RATE, type VoiceId, type VoiceSpeech, wavBytes } from '@sceneai/shared';
import { ProviderError } from '../ai/types';
import { RATE, tidy } from './dialogue';

/**
 * A crowd's voice, made from ordinary built-in voices: each word of a chant is spoken on its
 * own, fitted to its beats on the drum's grid, and shouted by many people at once (copies at
 * different pitches, none quite in time). The leader is one voice through a megaphone. It is
 * shouting in rhythm, not singing: there is no melody. No recording of any real crowd is used.
 */

/** The built-in voices a crowd is made from, in each language: a man's and a woman's. */
export const CROWD_VOICES: Record<Language, VoiceId[]> = { en: ['commentator_en', 'storyteller_en'], am: ['commentator_am', 'storyteller_am'] };

/** A word may be drawn out or hurried this much to fit its beats, before it stops sounding like speech. */
const SLOWEST = 1.75;
const FASTEST = 0.55;
/** How much of its beats a word fills, so there is air before the next. */
const FILL = 0.86;
/** Words start this much before their beat (s): the ear puts the beat on the vowel, not on the first consonant. */
const EARLY = 0.03;
/** The people in the crowd: how high each voice is, against the recorded one. */
const PEOPLE = [0.8, 0.86, 0.91, 0.95, 0.99, 1.03, 1.08, 1.14, 1.21, 1.3];

/** Speech made `factor` times as long at the same pitch: short overlapping pieces, each laid where it continues the last one's wave (WSOLA). */
export function stretch(x: Float32Array, factor: number): Float32Array {
  const size = Math.round(RATE * 0.04) & ~1;
  const hop = size / 2;
  const reach = Math.round(RATE * 0.011);
  const length = Math.round(x.length * factor);
  if (Math.abs(factor - 1) < 0.01 || x.length < size * 2) return resampleTo(x, length);
  const out = new Float32Array(length + size);
  const fade = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size));
  const at = (i: number) => x[i] ?? 0;
  let last = 0;
  for (let i = 0; i < hop; i++) out[i] = at(i) * (1 - fade[i]!); // the first half-piece, whole
  for (let to = 0; to < length; to += hop) {
    const due = Math.min(x.length - size, Math.round(to / factor));
    let best = due;
    if (to > 0) {
      // Where, around its place, does the sound best carry on from the piece before?
      const next = last + hop;
      let top = -Infinity;
      const consider = (from: number) => {
        if (from < 0 || from + size > x.length) return;
        let dot = 0;
        let energy = 1e-9;
        for (let i = 0; i < size; i += 6) {
          const v = x[from + i]!;
          dot += v * (x[next + i] ?? 0);
          energy += v * v;
        }
        const score = dot / Math.sqrt(energy);
        if (score > top) [top, best] = [score, from];
      };
      // Roughly first, then closely around the best.
      for (let d = -reach; d <= reach; d += 10) consider(due + d);
      const near = best;
      for (let d = -8; d <= 8; d += 2) consider(near + d);
    }
    for (let i = 0; i < size; i++) out[to + i]! += at(best + i) * fade[i]!;
    last = best;
  }
  return out.subarray(0, length);
}

/** Samples read faster or slower to a new length (the pitch moves with it). */
function resampleTo(x: Float32Array, length: number): Float32Array {
  const out = new Float32Array(Math.max(0, length));
  const step = (x.length - 1) / Math.max(1, length - 1);
  for (let i = 0; i < out.length; i++) {
    const at = i * step;
    const k = Math.floor(at);
    const a = x[k] ?? 0;
    out[i] = a + ((x[k + 1] ?? a) - a) * (at - k);
  }
  return out;
}

/** A word at another pitch, `length` samples long. */
const voiced = (word: Float32Array, pitch: number, length: number) => {
  const moved = resampleTo(word, Math.round(word.length / pitch));
  return stretch(moved, length / moved.length);
};

/** A word from where it can first be heard to where it no longer can: its beats are for the word, not for the quiet around it. */
function tight(x: Float32Array): Float32Array {
  const step = Math.round(RATE * 0.01);
  const loud: number[] = [];
  for (let i = 0; i < x.length; i += step) {
    let sum = 0;
    for (let k = i; k < Math.min(x.length, i + step); k++) sum += x[k]! * x[k]!;
    loud.push(Math.sqrt(sum / step));
  }
  const floor = 0.07 * Math.max(0, ...loud);
  const from = loud.findIndex((v) => v > floor);
  if (from < 0 || !(floor > 0)) return x;
  let to = loud.length;
  while (to > from + 1 && loud[to - 1]! <= floor) to--;
  const cut = x.slice(Math.max(0, (from - 1) * step), Math.min(x.length, (to + 2) * step));
  // Faded at the end, so the cut is not heard.
  const fade = Math.min(cut.length, step * 2);
  for (let i = 0; i < fade; i++) cut[cut.length - 1 - i]! *= i / fade;
  return cut;
}

/** Numbers that look random and are the same every time, so a chant always sounds the same. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Through a megaphone: the middle of the voice, pushed hard, with some of the voice itself. */
function megaphone(x: Float32Array): Float32Array {
  const out = new Float32Array(x.length);
  const low = Math.exp((-2 * Math.PI * 450) / RATE);
  const high = 1 - Math.exp((-2 * Math.PI * 3200) / RATE);
  let hp = 0;
  let before = 0;
  let lp = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    hp = low * (hp + v - before);
    before = v;
    lp += high * (hp - lp);
    out[i] = 0.42 * Math.tanh(lp * 7) * 0.5 + 0.5 * v;
  }
  return out;
}

/** The word as it is given to the voice: shouted, without the writer's quotes and dashes. */
export const spokenWord = (word: string) => `${word.replace(/[^\p{L}\p{M}\p{N}'’\- ]/gu, '').replace(/^[-'’ ]+|[-'’ ]+$/g, '')}!`;

/** Every word each side has to say, once each. */
export function chantWordsToSay(plan: ChantPlan): Record<ChantPart, string[]> {
  const of = (by: ChantPart) => [...new Set(plan.lines.filter((l) => l.by === by).flatMap((l) => l.words.map((w) => spokenWord(w.text))))];
  return { leader: of('leader'), crowd: of('crowd') };
}

/**
 * The chant as one voice-over, from the first drum beat to the last clap. `leader` has each
 * of the leader's words, `crowd` the same words in every voice the crowd is made from.
 */
export async function chantVoice(plan: ChantPlan, leader: Map<string, Float32Array>, crowd: Map<string, Float32Array>[]): Promise<{ wav: Buffer; durationMs: number; speech: VoiceSpeech }> {
  const out = new Float32Array(Math.round(chantLength(plan) * RATE));
  const clean = (words: Map<string, Float32Array>) => new Map([...words].map(([w, s]) => [w, tight(tidy(s))]));
  const lead = clean(leader);
  const people = crowd.map(clean);
  for (const words of [lead, ...people]) for (const [w, s] of words) if (!s.length) throw new ProviderError(`a word came back silent (${w.length} characters)`, 'worker', true, "We couldn't make this chant's voices. Please try again.");
  const lay = (samples: Float32Array, at: number, gain: number) => {
    for (let i = 0; i < samples.length; i++) {
      const k = at + i;
      if (k >= 0 && k < out.length) out[k]! += samples[i]! * gain;
    }
  };
  const rnd = seeded(0xfa7);
  const made = new Map<string, Float32Array[]>();
  for (const line of plan.lines) {
    for (const w of line.words) {
      // The worker does other things too: let it, between words.
      await new Promise((r) => setImmediate(r));
      const key = spokenWord(w.text);
      const room = w.beats * plan.step * FILL * RATE;
      const at = Math.round((w.at * plan.step - EARLY) * RATE);
      const fit = (s: Float32Array) => Math.round(Math.min(s.length * SLOWEST, Math.max(s.length * FASTEST, room)));
      if (line.by === 'leader') {
        const said = lead.get(key)!;
        lay(megaphone(voiced(said, 1.06, fit(said))), at, 1.25);
        continue;
      }
      const id = `${key}|${w.beats}`;
      const voices = made.get(id) ?? people.flatMap((words) => PEOPLE.map((pitch) => voiced(words.get(key)!, pitch, fit(words.get(key)!))));
      made.set(id, voices);
      // Each a little early or late, some nearer than others; the second and third time through, louder.
      const gain = ((1.55 + 0.12 * line.time) / Math.sqrt(voices.length)) * 1.1;
      for (const v of voices) lay(v, at + Math.round(RATE * 0.055 * rnd()), gain * (0.6 + 0.8 * rnd()));
      // The far end of the stand, and the echo off its roof.
      for (const [delay, level] of [[0.085, 0.34], [0.14, 0.22], [0.23, 0.12]] as const) for (let k = 0; k < voices.length; k += 3) lay(voices[k]!, at + Math.round(RATE * (delay + 0.03 * rnd())), gain * level * 1.6);
    }
  }
  // Softly limited: shouting is dense, not clipped.
  for (let i = 0; i < out.length; i++) out[i] = 0.92 * Math.tanh(out[i]! * 1.15);
  return { wav: Buffer.from(wavBytes(out, RATE)), durationMs: Math.round((out.length / RATE) * 1000), speech: { rate: SPEECH_RATE, loudness: loudnessOf(out, RATE), spans: [] } };
}
