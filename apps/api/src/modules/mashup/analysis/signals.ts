import { MIN_CLIP_MS, type Moment, MOMENT_MAX_MS, MOMENT_MIN_MS, type MomentSignals, type RecordingRole, type Spot } from '@sceneai/shared';
import { SIGNAL } from './prepare';

/**
 * What can be measured in a video without knowing what it shows: where it gets loud and
 * how suddenly, where the picture moves, where the camera changes, how much of the
 * picture is grass. Football is generous here: a goal is a roar, a miss is a groan, and
 * the best faces come in the close-up right after. These find the moments; what they are
 * is for an AI that watches, or the creator, to say.
 */

/** The found moments of one source, before anyone says what they show. */
export type FoundMoment = Pick<Moment, 'startMs' | 'endMs' | 'peakMs' | 'focus' | 'category' | 'emotion' | 'comedy' | 'confidence' | 'signals' | 'evidence'>;

/** Everything is measured in steps this long. */
export const STEP_MS = 1000 / SIGNAL.fps;
export const MAX_MOMENTS = 24;

export interface Tracks {
  /** Per step, 0–1, against the rest of this video. */
  loudness: number[];
  motion: number[];
  burst: number[];
  /** Per step, 0–1: the share of the picture that is grass. */
  pitch: number[];
  /** Where the camera changes, in ms. */
  cuts: number[];
  /** Per step: how much more than the rest of the picture each part of it moves (`GRID` parts, row by row). */
  where: Float32Array[];
}

/** The picture in parts, for where things move. */
const CELL = 4;
const GRID = { across: SIGNAL.width / CELL, down: SIGNAL.height / CELL };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Spreads values over 0–1, from the video's quiet (its 10th percentile) to its peaks (its 98th). */
function spread(xs: number[], least: number): number[] {
  const sorted = [...xs].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const [low, high] = [at(0.1), at(0.98)];
  // A video that hardly changes has no peaks to stretch.
  return xs.map((x) => clamp01((x - low) / Math.max(least, high - low)));
}
const smooth = (xs: number[], r: number) => xs.map((_, i) => mean(xs.slice(Math.max(0, i - r), i + r + 1)));

export function measure(frames: Buffer, sound: Int16Array, durationMs: number): Tracks {
  const steps = Math.max(1, Math.floor(durationMs / STEP_MS));
  const px = SIGNAL.width * SIGNAL.height;
  const size = px * 3;
  const count = Math.min(steps, Math.floor(frames.length / size));
  const moved: number[] = [];
  const pitch: number[] = [];
  const jump: number[] = [];
  const where: Float32Array[] = [];
  let before: Float32Array | null = null;
  let colours: Float32Array | null = null;
  for (let f = 0; f < steps; f++) {
    // The last picture stands in when the pictures end a moment before the sound.
    const o = Math.min(f, Math.max(0, count - 1)) * size;
    const luma = new Float32Array(px);
    const histogram = new Float32Array(64);
    let grass = 0;
    for (let i = 0; i < px; i++) {
      const [r, g, b] = [frames[o + i * 3] ?? 0, frames[o + i * 3 + 1] ?? 0, frames[o + i * 3 + 2] ?? 0];
      luma[i] = 0.3 * r + 0.59 * g + 0.11 * b;
      if (g > 45 && g > r * 1.12 && g > b * 1.18) grass++;
      histogram[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]! += 1 / px;
    }
    let diff = 0;
    let shift = 0;
    const parts = new Float32Array(GRID.across * GRID.down);
    if (before && colours) {
      for (let i = 0; i < px; i++) {
        const d = Math.abs(luma[i]! - before[i]!);
        diff += d;
        parts[Math.floor(i / SIGNAL.width / CELL) * GRID.across + Math.floor((i % SIGNAL.width) / CELL)]! += d / (CELL * CELL * 255);
      }
      // A camera that follows the ball moves everything: only what moves more than most counts.
      const usual = [...parts].sort((a, b) => a - b)[Math.floor(parts.length * 0.6)]!;
      parts.forEach((v, i) => (parts[i] = Math.max(0, v - usual * 1.3 - 0.008)));
      for (let i = 0; i < 64; i++) shift += Math.abs(histogram[i]! - colours[i]!);
    }
    moved.push(diff / px / 255);
    jump.push(shift / 2);
    pitch.push(grass / px);
    where.push(parts);
    [before, colours] = [luma, histogram];
  }
  // A camera change: the picture's colours jump and everything in it moves at once, far more than around it.
  const cuts: number[] = [];
  moved.forEach((m, i) => {
    const around = mean([...moved.slice(Math.max(0, i - 4), i), ...moved.slice(i + 1, i + 5)]);
    if (i > 0 && m > 0.07 && m > around * 2.2 && jump[i]! > 0.22 && (i + 1) * STEP_MS - (cuts.at(-1) ?? -1000) > 500) cuts.push(Math.round(i * STEP_MS));
  });
  const cutStep = new Set(cuts.map((c) => Math.round(c / STEP_MS)));
  // Movement within a shot only: a cut is not action.
  for (const i of cutStep) where[i]?.fill(0);
  const still = moved.map((m, i) => (cutStep.has(i) ? (moved[i - 1] ?? 0) : m));

  const n = Math.round((SIGNAL.rate * STEP_MS) / 1000);
  const db = Array.from({ length: steps }, (_, f) => {
    let sum = 0;
    let k = 0;
    for (let i = f * n; i < Math.min(sound.length, (f + 1) * n); i++, k++) sum += (sound[i]! / 32768) ** 2;
    return k && sum > 0 ? Math.max(-60, 10 * Math.log10(sum / k)) : -60;
  });
  const level = smooth(db, 1);
  // Louder than the second and a half before it.
  const rise = level.map((x, i) => Math.max(0, x - mean(level.slice(Math.max(0, i - 8), Math.max(1, i - 1)))));
  return { loudness: spread(level, 12), motion: spread(smooth(still, 1), 0.04), burst: rise.map((x) => clamp01(x / 18)), pitch, cuts, where };
}

const steps = (t: Tracks, from: number, to: number) => [Math.max(0, Math.floor(from / STEP_MS)), Math.max(1, Math.ceil(to / STEP_MS))] as const;

/** What a stretch of the video is like as a whole. */
export function signalsOf(t: Tracks, from: number, to: number): MomentSignals {
  const [a, b] = steps(t, from, to);
  const top = (xs: number[]) => {
    const part = xs.slice(a, b).sort((x, y) => y - x);
    return mean(part.slice(0, Math.max(1, Math.ceil(part.length / 3))));
  };
  const r = (x: number) => Math.round(x * 100) / 100;
  return { loudness: r(top(t.loudness)), motion: r(top(t.motion)), pitch: r(mean(t.pitch.slice(a, b))), burst: r(Math.max(0, ...t.burst.slice(a, b))), cuts: r(t.cuts.filter((c) => c > from && c < to).length / Math.max(1, (to - from) / 1000)) };
}

/** How far from its middle (in shares of the picture) movement may lie to still count as being in one place. */
const ONE_PLACE = 0.2;
/** Where the action is around a moment's heart: the middle of what moves, or null when it moves everywhere or hardly at all. */
export function focusOf(t: Tracks, startMs: number, endMs: number, peakMs: number): Spot | null {
  const [a, b] = steps(t, Math.max(startMs, peakMs - 700), Math.min(endMs, peakMs + 700));
  const sum = new Float32Array(GRID.across * GRID.down);
  for (const parts of t.where.slice(a, b)) parts.forEach((v, i) => (sum[i]! += v));
  // Squared: a few parts that move a lot say more than many that move a little.
  const weights = [...sum].map((v) => v * v);
  const total = weights.reduce((x, y) => x + y, 0);
  if (Math.max(...sum) < 0.06) return null;
  const at = (i: number) => ({ x: ((i % GRID.across) + 0.5) / GRID.across, y: (Math.floor(i / GRID.across) + 0.5) / GRID.down });
  const middle = weights.reduce((p, w, i) => ({ x: p.x + (at(i).x * w) / total, y: p.y + (at(i).y * w) / total }), { x: 0, y: 0 });
  const away = Math.sqrt(weights.reduce((d, w, i) => d + (((at(i).x - middle.x) ** 2 + (at(i).y - middle.y) ** 2) * w) / total, 0));
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return away <= ONE_PLACE ? { x: r(middle.x), y: r(middle.y) } : null;
}

/** A guess from the measurements alone, kept modest: loud, sudden or oddly quiet after a roar. */
const guess = (s: MomentSignals, afterPeak: boolean) => Math.round(Math.min(70, 28 + 18 * s.loudness + 16 * s.burst + 8 * s.motion + (afterPeak ? 14 * (1 - s.pitch) : 0)));
const measured = (t: Tracks, startMs: number, endMs: number, peakMs: number, afterPeak = false): FoundMoment => {
  const signals = signalsOf(t, startMs, endMs);
  return { startMs, endMs, peakMs, focus: focusOf(t, startMs, endMs, peakMs), category: 'other', emotion: 'unknown', comedy: guess(signals, afterPeak), confidence: 30, signals, evidence: 'signals' };
};

/** Where a moment starts and ends: about two seconds before its peak and one and a half after, on a camera change if one is near. */
function around(t: Tracks, peak: number, durationMs: number): [number, number] {
  const near = (want: number, from: number, to: number) => {
    const c = t.cuts.filter((x) => x >= from && x <= to).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
    return c === undefined ? null : c;
  };
  const from = near(peak - 2200, peak - 4500, peak - 900) ?? peak - 2200;
  const to = near(peak + 1800, peak + 900, peak + 3500) ?? peak + 1800;
  // Shorter than usual at either end of the video.
  const start = Math.max(0, Math.round(from));
  const end = Math.min(durationMs, Math.round(to));
  if (end - start >= MOMENT_MIN_MS) return [start, end];
  return end === durationMs ? [Math.max(0, end - MOMENT_MIN_MS - 500), end] : [start, Math.min(durationMs, start + MOMENT_MIN_MS + 500)];
}

const overlap = (a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }) => Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs));

/** The moments worth cutting out of somebody's footage. */
export function findMoments(t: Tracks, durationMs: number): FoundMoment[] {
  // Too short to cut up: it is the moment, around its liveliest point.
  const lively = smooth(t.loudness.map((l, i) => 0.45 * l + 0.35 * t.burst[i]! + 0.2 * t.motion[i]!), 1);
  const liveliest = lively.indexOf(Math.max(...lively)) * STEP_MS;
  if (durationMs <= 5000) return [measured(t, 0, durationMs, Math.min(durationMs, Math.round(liveliest)))];

  const want = Math.min(MAX_MOMENTS, Math.max(3, Math.round(durationMs / 10_000) + 2));
  const order = lively.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
  const found: (FoundMoment & { score: number })[] = [];
  for (const { v, i } of order) {
    if (found.length >= want) break;
    const peak = Math.round((i + 0.5) * STEP_MS);
    const [startMs, endMs] = around(t, peak, durationMs);
    const m = { startMs, endMs };
    if (found.some((f) => overlap(f, m) > 0.25 * Math.min(f.endMs - f.startMs, endMs - startMs))) continue;
    found.push({ ...measured(t, startMs, endMs, Math.min(endMs, Math.max(startMs, peak))), score: v });
  }
  // The faces after the noise: close (little grass), calmer, in the ten seconds after a peak.
  const faces: FoundMoment[] = [];
  for (const f of [...found].sort((a, b) => b.score - a.score)) {
    if (faces.length >= Math.ceil(want / 3)) break;
    const shots = [...t.cuts.filter((c) => c >= f.endMs - 200 && c < f.endMs + 10_000), durationMs];
    for (let k = 0; k < shots.length - 1; k++) {
      const m = { startMs: shots[k]!, endMs: Math.min(shots[k + 1]!, shots[k]! + 5000) };
      if (m.endMs - m.startMs < MIN_CLIP_MS + 200 || [...found, ...faces].some((x) => overlap(x, m) > 0)) continue;
      const s = signalsOf(t, m.startMs, m.endMs);
      if (s.pitch > 0.3 || s.motion > 0.75) continue;
      faces.push(measured(t, m.startMs, m.endMs, Math.round((m.startMs + m.endMs) / 2), true));
      break;
    }
  }
  return [...found.map(({ score: _s, ...m }) => m), ...faces]
    .sort((a, b) => b.comedy - a.comedy)
    .slice(0, MAX_MOMENTS)
    .sort((a, b) => a.startMs - b.startMs);
}

/** What the creator said a recording is for says what it shows. */
const ROLE_CATEGORY: Record<RecordingRole, Moment['category']> = { reaction: 'fan_reaction', commentary: 'talking', roast: 'talking', intro: 'talking', outro: 'talking' };

/** A recording of oneself: the whole of a short one without the silence at its ends, or the stretches between pauses of a longer one. */
export function recordingMoments(t: Tracks, durationMs: number, role: RecordingRole): FoundMoment[] {
  const own = (startMs: number, endMs: number): FoundMoment => {
    const [a, b] = steps(t, startMs, endMs);
    const part = t.loudness.slice(a, b);
    const peak = Math.min(endMs, Math.max(startMs, Math.round((a + part.indexOf(Math.max(...part)) + 0.5) * STEP_MS)));
    const signals = signalsOf(t, startMs, endMs);
    return { startMs, endMs, peakMs: peak, focus: null, category: ROLE_CATEGORY[role], emotion: 'unknown', comedy: guess(signals, true), confidence: 90, signals, evidence: 'creator' };
  };
  const heard = t.loudness.map((l) => l > 0.3);
  if (!heard.some(Boolean)) return [own(0, Math.min(durationMs, MOMENT_MAX_MS))];
  // Stretches of sound, with pauses under 0.8 s inside them.
  const parts: [number, number][] = [];
  heard.forEach((h, i) => {
    if (!h) return;
    const [from, to] = [i * STEP_MS, (i + 1) * STEP_MS];
    const last = parts.at(-1);
    if (last && from - last[1] < 800) last[1] = to;
    else parts.push([from, to]);
  });
  // A little air at both ends, so no word is clipped.
  const airy = parts.map(([a, b]) => [Math.max(0, Math.round(a - 250)), Math.min(durationMs, Math.round(b + 350))] as const);
  const whole = [airy[0]![0], airy.at(-1)![1]] as const;
  const list = whole[1] - whole[0] <= MOMENT_MAX_MS ? [whole] : airy;
  return list
    .flatMap(([a, b]) => Array.from({ length: Math.ceil((b - a) / MOMENT_MAX_MS) }, (_, k) => [a + k * MOMENT_MAX_MS, Math.min(b, a + (k + 1) * MOMENT_MAX_MS)] as const))
    .map(([a, b]) => (b - a >= MOMENT_MIN_MS ? ([a, b] as const) : ([Math.max(0, Math.min(a, durationMs - MOMENT_MIN_MS)), Math.min(durationMs, Math.max(b, a + MOMENT_MIN_MS))] as const)))
    .map(([a, b]) => own(a, b))
    .sort((x, y) => y.endMs - y.startMs - (x.endMs - x.startMs))
    .slice(0, 8)
    .sort((x, y) => x.startMs - y.startMs);
}
