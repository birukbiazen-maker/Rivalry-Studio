/**
 * How talking people look: mouths, blinks and head movements, and the speech bubble beside
 * whoever speaks. Pure drawing, used by the engine (sim.ts) from a scene's talk track.
 */
import type { Speaker } from './constants';
import { LOOK_COLOURS } from './look';
import { lineAt, mouthAt, type TalkTrack } from './talk';
import { containsEthiopic, escapeXml, measureEm, wrapText } from './text';

const { ink: INK } = LOOK_COLOURS;

/** A talking or listening head at one instant. */
export interface Expression {
  /** The mouth's opening, 0–1; null: not speaking (the face keeps its own mouth). */
  mouth: number | null;
  /** How wide the open mouth is, 0–1 (an "ee" is wide, an "oo" is round). */
  wide: number;
  blink: boolean;
  /** The head's shift (figure units) and tilt (degrees). */
  dx: number;
  dy: number;
  tilt: number;
}

/** What `speaker`'s head does at `T`: talks, laughs, shakes, or nods along while listening. */
export function expressionAt(track: TalkTrack, speaker: Speaker, face: string, T: number): Expression {
  const off = speaker === 'hero' ? 0 : 1.7;
  const blink = (T + off) % 2.9 > 2.78;
  const still = { mouth: null, wide: 0.5, blink, dx: 0, dy: 0, tilt: 0 };
  const line = track.lines[lineAt(track, T)];
  if (line?.speaker === speaker) {
    const mouth = mouthAt(track, T);
    return { mouth, wide: 0.5 + 0.5 * Math.sin(T * 8.3 + off), blink, dx: 1.5 * Math.sin(T * 2.3 + off), dy: -3 * mouth, tilt: 4 * Math.sin(T * 1.9 + off) };
  }
  // Laughing: the mouth and the whole head bounce.
  if (face === 'happy') return { mouth: 0.45 + 0.35 * Math.abs(Math.sin(T * 9)), wide: 0.9, blink: false, dx: 0, dy: 3.5 * Math.sin(T * 18), tilt: 5 * Math.sin(T * 4) };
  // Disbelief: a shake of the head.
  if (face === 'despair' || face === 'shock') return { ...still, dx: 5 * Math.sin(T * 8), tilt: 3 * Math.sin(T * 8) };
  // Listening: a slow nod.
  return { ...still, dy: 2 * Math.sin(T * 3.1 + off) };
}

/** An open mouth on the face (centred at (2, −161), as the engine's own mouths are). */
export function mouthSvg(open: number, wide: number, line: string): string {
  if (open < 0.12) return `<path d="M-7 -163 L11 -163" stroke="${line}" stroke-width="3.5" stroke-linecap="round"/>`;
  const rx = 7 + 5 * wide;
  const ry = 2.5 + 8.5 * open;
  const y = -165 + ry;
  return `<ellipse cx="2" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="#4A1416" stroke="${line}" stroke-width="3"/>${open > 0.35 ? `<ellipse cx="2" cy="${(y + ry * 0.5).toFixed(1)}" rx="${(rx * 0.58).toFixed(1)}" ry="${(ry * 0.34).toFixed(1)}" fill="#E8707A"/><path d="M${(2 - rx * 0.62).toFixed(1)} ${(y - ry * 0.7).toFixed(1)} h${(rx * 1.24).toFixed(1)}" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round"/>` : ''}`;
}

/** Shut eyes, for a blink. */
export const blinkSvg = (line: string) => `<path d="M-15 -181 q6 5 12 0 M5 -181 q6 5 12 0" fill="none" stroke="${line}" stroke-width="3.5" stroke-linecap="round"/>`;

/** Where the frame is, for placing a bubble: its size, and its unit (a thousandth of its short side). */
export interface BubbleFrame {
  W: number;
  H: number;
  k: number;
  /** The speaker's head on the frame: its middle, and its top. */
  head: { x: number; top: number };
}

/** How long a bubble stays after its line, when nobody answers yet. */
const LINGER = 0.45;
/** Text sizes to try, largest first (thousandths of the short side). */
const SIZES = [50, 46, 42, 38, 34, 30, 27];

/**
 * The speech bubble at `T`: the line being said, its words appearing as they are spoken,
 * pointing at the speaker, always whole inside the frame. `label` is the speaker's club.
 */
export function bubbleSvg(track: TalkTrack, T: number, frame: BubbleFrame, tag: { label: string; colour: string; ink: string } | null): string {
  let at = lineAt(track, T);
  if (at < 0) at = track.lines.findIndex((l, i) => T >= l.to && T < Math.min(l.to + LINGER, track.lines[i + 1]?.from ?? Infinity));
  const line = track.lines[at];
  if (!line) return '';
  const { W, H, k, head } = frame;
  const am = containsEthiopic(line.text);
  const factor = 1.16; // Archivo, bold, against the text module's plain widths
  const pad = 30 * k;
  const margin = 30 * k;
  const maxW = Math.min(W - 2 * margin, 700 * k);
  // Under the look's labels. The text's size depends on the words alone, so it never changes while the camera moves.
  const safeTop = 150 * k;
  const tail = 34 * k;
  const room = 300 * k;
  let size = SIZES[0]! * k;
  let rows: string[] = [];
  for (const s of SIZES) {
    size = s * k;
    rows = wrapText(line.text, (maxW - 2 * pad) / size, factor, 12);
    if (rows.length * size * 1.24 + 2 * pad * 0.8 <= room) break;
  }
  const rowH = size * 1.24;
  const w = Math.min(maxW, Math.max(150 * k, ...rows.map((r) => measureEm(r, factor) * size)) + 2 * pad);
  const h = rows.length * rowH + pad * 1.6;
  // Beside the speaker, leaning towards the middle; its bottom just above their head.
  const cx = Math.min(W - margin - w / 2, Math.max(margin + w / 2, head.x + (W / 2 - head.x) * 0.3));
  const bottom = Math.min(H - margin, Math.max(safeTop + h, head.top - tail));
  const x = cx - w / 2;
  const y = bottom - h;
  const root = Math.min(x + w - 70 * k, Math.max(x + 70 * k, head.x + (cx - head.x) * 0.35));
  // Words appear as they are said (a little ahead of the voice), so the joke lands with it.
  const chars = Array.from(line.text).length || 1;
  const said = ((T - line.from) / Math.max(0.2, line.to - line.from)) * chars * 1.08 + 4;
  let count = 0;
  const text = rows
    .map((row, i) => {
      const words = row.split(' ');
      const spans = words.map((word, j) => {
        const shown = count <= said;
        count += Array.from(word).length + 1;
        const t = `${escapeXml(word)}${j < words.length - 1 ? ' ' : ''}`;
        return shown ? t : `<tspan fill-opacity="0">${t}</tspan>`;
      });
      return `<text xml:space="preserve" x="${cx.toFixed(1)}" y="${(y + pad * 0.8 + rowH * (i + 0.78)).toFixed(1)}" text-anchor="middle" font-family="${am ? 'Noto Sans Ethiopic' : 'Archivo'}" font-weight="700" font-size="${size.toFixed(1)}" fill="${INK}">${spans.join('')}</text>`;
    })
    .join('');
  const r = 34 * k;
  const stroke = 6 * k;
  const tip = [head.x + (root - head.x) * 0.15, Math.max(bottom + tail * 0.75, head.top - 6 * k)] as const;
  const f = (n: number) => n.toFixed(1);
  const outline = `M${f(x + r)} ${f(y)} H${f(x + w - r)} Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)} V${f(bottom - r)} Q${f(x + w)} ${f(bottom)} ${f(x + w - r)} ${f(bottom)} H${f(root + 22 * k)} L${f(tip[0])} ${f(tip[1])} L${f(root - 22 * k)} ${f(bottom)} H${f(x + r)} Q${f(x)} ${f(bottom)} ${f(x)} ${f(bottom - r)} V${f(y + r)} Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)} Z`;
  // The speaker's club on the bubble's corner, so it's clear whose side is talking.
  const tagSize = 24 * k;
  const tagW = tag ? measureEm(tag.label, 1.35) * tagSize + 28 * k : 0;
  const name = tag?.label
    ? `<rect x="${f(x + 26 * k)}" y="${f(y - 20 * k)}" width="${f(tagW)}" height="${f(40 * k)}" rx="${f(10 * k)}" fill="${tag.colour}" stroke="${INK}" stroke-width="${f(4 * k)}"/><text x="${f(x + 26 * k + tagW / 2)}" y="${f(y + 9 * k)}" text-anchor="middle" font-family="${containsEthiopic(tag.label) ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="${f(tagSize)}" fill="${tag.ink}">${escapeXml(tag.label)}</text>`
    : '';
  // Pops out of the speaker's mouth.
  const u = (T - line.from) / 0.22;
  const pop = u >= 1 ? 1 : u < 0.7 ? 0.35 + (u / 0.7) * 0.72 : 1.07 - ((u - 0.7) / 0.3) * 0.07;
  return `<g data-bubble="${line.speaker}" transform="translate(${f(tip[0])} ${f(tip[1])}) scale(${Math.max(0.35, pop).toFixed(3)}) translate(${f(-tip[0])} ${f(-tip[1])})"><path d="${outline}" transform="translate(${f(8 * k)} ${f(10 * k)})" fill="${INK}" fill-opacity="0.28"/><path d="${outline}" fill="#FFFFFF" stroke="${INK}" stroke-width="${f(stroke)}" stroke-linejoin="round"/>${text}${name}</g>`;
}
