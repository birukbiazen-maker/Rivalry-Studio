import { VIDEO_LANGUAGE_META, type VideoLanguage } from './languages';
import { type ClipFit, type ClipMark, hitAtMs, movingMs, SLOWMO, type Spot, type TimelineClipInput } from './mashup';

/**
 * How a clip sits in its frame and how the camera moves over it. The preview draws with
 * these numbers and the render cuts with them, so what is seen is what gets made.
 */

type Size = { w: number; h: number };
const MIDDLE: Spot = { x: 0.5, y: 0.5 };
const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));

export interface Framing {
  /** The picture's size in the frame, in pixels. */
  w: number;
  h: number;
  /** How much of it is cut off at the left and at the top (negative: that much room beside it). */
  left: number;
  top: number;
  /** Where the spot comes to be, as shares of the frame. */
  spot: Spot;
}

/** Puts a source's picture into the frame: filling it, with the spot as near the middle as the picture's edges allow, or whole. */
export function framing(source: Size, frame: Size, fit: ClipFit, spot: Spot | null): Framing {
  const sides = [frame.w / source.w, frame.h / source.h] as const;
  const scale = fit === 'fill' ? Math.max(...sides) : Math.min(...sides);
  const [w, h] = [source.w * scale, source.h * scale];
  const at = spot ?? MIDDLE;
  const cut = (share: number, size: number, room: number) => (size > room ? clamp(share * size - room / 2, 0, size - room) : (size - room) / 2);
  const [left, top] = [cut(at.x, w, frame.w), cut(at.y, h, frame.h)];
  return { w, h, left, top, spot: { x: clamp((at.x * w - left) / frame.w), y: clamp((at.y * h - top) / frame.h) } };
}

/** The other way: which place of the source's picture is seen at a place of the frame. */
export function spotUnder(f: Framing, frame: Size, at: Spot): Spot {
  const r = (v: number) => Math.round(clamp(v) * 1000) / 1000;
  return { x: r((at.x * frame.w + f.left) / f.w), y: r((at.y * frame.h + f.top) / f.h) };
}

/** How far each effect pushes in: a slow zoom, a sudden one, slow motion, a frozen picture; and the room a jolt needs. */
export const PUSH = { zoom: 0.3, punch: 0.6, slowmo: 0.25, freeze: 0.25, shake: 0.08 } as const;
/** How quickly the sudden ones do (ms). */
export const SNAP_MS = 140;
/** A jolt: how far (in shares of the frame), how fast it dies down, and how quickly it swings. */
export const JOLT = { by: 0.034, fades: 5, swings: [11, 8.3] } as const;

/** What of the frame is seen: a window this wide and tall, its corner here (in shares of the frame). */
export interface Camera {
  size: number;
  left: number;
  top: number;
}
const smooth = (k: number) => k * k * (3 - 2 * k);

type Moving = Pick<TimelineClipInput, 'durationMs' | 'speed' | 'effect' | 'spot'>;
/** The camera `atMs` into a clip; `spot`: where its spot is in the frame (`framing`). */
export function cameraAt(c: Moving, atMs: number, spot: Spot): Camera {
  const moving = movingMs(c);
  if (c.effect === 'shake') {
    const size = 1 / (1 + PUSH.shake);
    const t = (atMs - hitAtMs(c)) / 1000;
    const swing = (hz: number) => (t > 0 ? JOLT.by * Math.exp(-JOLT.fades * t) * Math.sin(2 * Math.PI * hz * t) : 0);
    return { size, left: (1 - size) / 2 + swing(JOLT.swings[0]), top: (1 - size) / 2 + swing(JOLT.swings[1]) };
  }
  const from = SLOWMO.after * moving;
  const k =
    c.effect === 'zoom' ? clamp(atMs / moving)
    : c.effect === 'punch' ? smooth(clamp((atMs - hitAtMs(c)) / SNAP_MS))
    : c.effect === 'slowmo' ? clamp((atMs - from) / (moving - from))
    : c.effect === 'freeze' && c.spot ? smooth(clamp((atMs - moving) / SNAP_MS))
    : 0;
  if (!k || c.effect === 'none') return { size: 1, left: 0, top: 0 };
  const size = 1 / (1 + PUSH[c.effect] * k);
  // Towards the spot, and never past the picture's edge.
  const corner = (at: number) => clamp(0.5 + (at - 0.5) * k - size / 2, 0, 1 - size);
  return { size, left: corner(spot.x), top: corner(spot.y) };
}

/** The label of an instant replay, and how wide its badge is, in a frame 1080 across. */
export const REPLAY_LABEL: Record<VideoLanguage, string> = { en: 'REPLAY', am: 'ድጋሚ', om: 'AMMAS', ar: 'إعادة', fr: 'RALENTI', es: 'REPETICIÓN' };
const REPLAY_WIDTH: Record<VideoLanguage, number> = { en: 262, am: 218, om: 257, ar: 195, fr: 281, es: 354 };
/** The same as a drawing the size of the frame, in its top left corner; `font`: the name the heavy font of the language's script goes by there. */
export function replaySvg(frame: Size, language: VideoLanguage, font: string): string {
  const u = Math.min(frame.w, frame.h) / 1080;
  const [x, y, h] = [44 * u, (frame.h > frame.w ? 60 : 36) * u, 62 * u];
  const w = REPLAY_WIDTH[language] * u;
  const { script } = VIDEO_LANGUAGE_META[language];
  const n = (v: number) => v.toFixed(1);
  const back = (from: number) => `M${n(from + 20 * u)} ${n(y + 17 * u)}V${n(y + 45 * u)}L${n(from)} ${n(y + 31 * u)}Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.w}" height="${frame.h}" viewBox="0 0 ${frame.w} ${frame.h}"><rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(10 * u)}" fill="#14161A"/><path d="${back(x + 18 * u)}${back(x + 38 * u)}" fill="#C6F432"/><text x="${n(x + 74 * u)}" y="${n(y + (script === 'arabic' ? 41 : 44) * u)}" font-family="${font}" font-weight="${script === 'latin' ? 400 : 700}" font-size="${n((script === 'ethiopic' ? 38 : 36) * u)}" fill="#FFFFFF">${REPLAY_LABEL[language]}</text></svg>`;
}

/**
 * How the caption looks differ from the video's own, in pixels of a frame 1080 wide: their
 * size against the caption size, and a meme's distance from the top (tall and wide frames).
 */
export const LOOKS = { meme: { size: 1.12, top: { tall: 150, wide: 85 } }, shout: { size: 1.35, tilt: -4 } } as const;
/** The subtitles of what is said: their size, how far they sit from the bottom, and how much higher a caption down there moves to make room (times the caption size). */
export const SAID = { size: 0.48, script: { latin: 1, ethiopic: 1, arabic: 0.86 }, lift: { tall: 1.3, wide: 0.85 } } as const;
export const captionBottom = (tall: boolean) => (tall ? 300 : 90);

/** When a clip's mark comes on: with its effect, or as soon as the clip is there. */
export const markFromMs = (c: Pick<TimelineClipInput, 'durationMs' | 'effect'>) =>
  c.effect === 'freeze' ? movingMs(c) + 60 : c.effect === 'punch' ? hitAtMs(c) + SNAP_MS : c.effect === 'slowmo' ? Math.round(movingMs(c) * SLOWMO.after) : 300;

/** The mark as a drawing the size of the frame: a ring somebody drew by hand, or a fat arrow. */
export function markSvg(kind: Exclude<ClipMark, 'none'>, frame: Size, spot: Spot): string {
  const short = Math.min(frame.w, frame.h);
  const [x, y] = [spot.x * frame.w, spot.y * frame.h];
  const n = (v: number) => v.toFixed(1);
  const line = short * 0.014;
  const both = (d: string, width: number) =>
    ['#14161A', '#C6F432'].map((c, i) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${n(width * (i ? 1 : 1.9))}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  let drawn: string;
  if (kind === 'circle') {
    // Once round and a bit more, a little wider the second time.
    const r = short * 0.15;
    const points = Array.from({ length: 53 }, (_, i) => {
      const a = -2.2 + (i / 52) * Math.PI * 2.3;
      const out = r * (1 + 0.07 * (i / 52));
      return `${n(x + Math.cos(a) * out * 1.12)} ${n(y + Math.sin(a) * out)}`;
    });
    drawn = both(`M${points.join('L')}`, line);
  } else {
    // From the side with more room.
    const [dx, dy] = [spot.x > 0.5 ? -1 : 1, spot.y > 0.45 ? -1 : 1].map((v) => v * Math.SQRT1_2) as [number, number];
    const at = (d: number, side = 0) => `${n(x + dx * d - dy * side)} ${n(y + dy * d + dx * side)}`;
    const [tip, back, tail] = [short * 0.07, short * 0.15, short * 0.34];
    drawn = `<path d="M${at(tip)}L${at(back, short * 0.075)}L${at(back, short * 0.028)}L${at(tail, short * 0.034)}L${at(tail, -short * 0.034)}L${at(back, -short * 0.028)}L${at(back, -short * 0.075)}Z" fill="#C6F432" stroke="#14161A" stroke-width="${n(line * 0.8)}" stroke-linejoin="round"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.w}" height="${frame.h}" viewBox="0 0 ${frame.w} ${frame.h}">${drawn}</svg>`;
}
