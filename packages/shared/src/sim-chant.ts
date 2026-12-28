/**
 * How a chant looks: the shouting heads, and the words lighting up on the beat, with a dot
 * for every clap. Pure drawing, used by the engine (sim.ts) from a scene's chant track.
 */
import { chantLineAt, chantMouth, type ChantTrack, type TrackLine } from './chant';
import type { ChantPart } from './constants';
import { colourDistance, LOOK_COLOURS } from './look';
import type { Expression } from './sim-talk';
import { containsEthiopic, escapeXml, measureEm } from './text';

const { ink: INK, lime: LIME } = LOOK_COLOURS;
const f = (n: number) => n.toFixed(1);

/** What a head does at `T` in a chant: shouts its part, nods to the drum in between, laughs at the end. */
export function chantExpression(track: ChantTrack, by: ChantPart, T: number, who = 0): Expression {
  const beat = (T - track.start) / track.step;
  const blink = (T + who * 0.7) % 3.1 > 2.98;
  if (T >= track.end) return { mouth: 0.5 + 0.35 * Math.abs(Math.sin(T * 9 + who)), wide: 0.9, blink: false, dx: 0, dy: 3 * Math.sin(T * 16 + who), tilt: 4 * Math.sin(T * 4 + who) };
  const line = track.lines[chantLineAt(track, T)];
  const nod = 2.5 * Math.cos(beat * Math.PI * 2);
  if (line?.by === by) {
    const mouth = chantMouth(track, by, T);
    return { mouth, wide: 0.55 + 0.45 * Math.sin(T * 5 + who), blink, dx: 0, dy: -4 * mouth, tilt: 4 * Math.sin(beat * Math.PI + who) };
  }
  return { mouth: null, wide: 0.5, blink, dx: 0, dy: nod, tilt: 3 * Math.sin(beat * Math.PI + who) };
}

/** Which line's words are on the screen at `T`: a little before it is shouted, until the next one. The first is up during the count-in. */
export function shownLine(track: ChantTrack, T: number): number {
  if (T >= track.end || T < track.start) return -1;
  const early = 0.4 * track.step;
  let at = 0;
  track.lines.forEach((l, i) => {
    if (l.from - early <= T) at = i;
  });
  return track.lines.length ? at : -1;
}

/** The claps after a line, before the next. */
export const clapsAfter = (track: ChantTrack, i: number) => track.claps.filter((c) => c >= track.lines[i]!.to - 1e-6 && c < (track.lines[i + 1]?.from ?? track.end));

const SIZES = [78, 70, 62, 55, 48, 42, 36, 31, 27];

/** The words in rows that fit `maxEm`. */
function rowsOf(words: TrackLine['words'], width: (w: string) => number, maxEm: number) {
  const rows: TrackLine['words'][] = [];
  let used = 0;
  for (const w of words) {
    const need = width(w.text);
    if (!rows.length || used + 0.3 + need > maxEm) {
      rows.push([w]);
      used = need;
    } else {
      rows[rows.length - 1]!.push(w);
      used += 0.3 + need;
    }
  }
  return { rows, widest: Math.max(...rows.map((r) => r.reduce((a, w, i) => a + (i ? 0.3 : 0) + width(w.text), 0))) };
}

/** Who shouts, as a small picture (it needs no translation): a megaphone, or three heads. */
const partIcon = (by: ChantPart, x: number, y: number, s: number) =>
  `<g transform="translate(${f(x)} ${f(y)}) scale(${s.toFixed(3)})">${
    by === 'leader'
      ? `<path d="M-16 -7 L-6 -7 L14 -17 L14 17 L-6 7 L-16 7 Z" fill="${INK}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M-9 8 L-5 18" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`
      : [[-14, 2, 7], [14, 2, 7], [0, -5, 9]].map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${INK}" stroke="${LIME}" stroke-width="2.5"/><path d="M${cx! - r! - 3} ${cy! + r! + 13} q${r! + 3} -${r! + 9} ${2 * (r! + 3)} 0 Z" fill="${INK}" stroke="${LIME}" stroke-width="2.5"/>`).join('')
  }</g>`;

/**
 * The words being shouted at `T`, on a board low in the frame (where captions go): each one
 * lights up on its beat. Under them, a dot for every clap that follows, filled as it lands.
 */
export function chantWordsSvg(track: ChantTrack, T: number, frame: { W: number; H: number; k: number }, club: string): string {
  const i = shownLine(track, T);
  const line = track.lines[i];
  if (!line) return '';
  const { W, H, k } = frame;
  const am = containsEthiopic(line.text);
  const say = (w: string) => (am ? w : w.toLocaleUpperCase('en'));
  // Archivo Black capitals and bold Ethiopic, against the text module's plain widths.
  const factor = am ? 0.98 : 1.56;
  const width = (w: string) => measureEm(say(w), factor);
  // A portrait frame has room under the people; in the others the board is smaller, to leave them in view.
  const tall = H > W * 1.2;
  const pad = (tall ? 34 : 26) * k;
  const maxW = Math.min(W - 60 * k, 1500 * k);
  const room = (tall ? 250 : 116) * k;
  let size = 0;
  let laid = { rows: [] as TrackLine['words'][], widest: 0 };
  for (const s of SIZES.filter((s) => tall || s <= 55)) {
    size = s * k;
    laid = rowsOf(line.words, width, (maxW - 2 * pad) / size);
    if (laid.rows.length * size * 1.2 <= room && laid.widest * size <= maxW - 2 * pad) break;
  }
  const claps = clapsAfter(track, i);
  const rowH = size * 1.2;
  const dots = claps.length ? (tall ? 40 : 28) * k : 0;
  // As wide for every line as its words (or its claps) need.
  const w = Math.min(maxW, Math.max(laid.widest * size, claps.length * 46 * k, 200 * k) + 2 * pad);
  const h = laid.rows.length * rowH + dots + pad * 1.1;
  const bottom = H * 0.83;
  const x = (W - w) / 2;
  const y = bottom - h;
  const text = laid.rows
    .map((row, r) => {
      const words = row.map((word, j) => `<tspan fill="${T >= word.from ? LIME : '#FFFFFF'}"${T >= word.from ? '' : ' fill-opacity="0.55"'}>${escapeXml(say(word.text))}${j < row.length - 1 ? ' ' : ''}</tspan>`).join('');
      return `<text xml:space="preserve" x="${f(W / 2)}" y="${f(y + pad * 0.55 + rowH * (r + 0.8))}" text-anchor="middle" font-family="${am ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="${am ? 700 : 400}" font-size="${f(size)}">${words}</text>`;
    })
    .join('');
  // The claps, spaced as they are heard.
  const first = claps[0] ?? 0;
  const spread = Math.min(1, (w - 2 * pad - 30 * k) / Math.max(1, ((claps[claps.length - 1] ?? 0) - first) / track.step * 60 * k));
  const place = (c: number) => ((c - first) / track.step) * 60 * k * spread;
  const mid = place(claps[claps.length - 1] ?? 0) / 2;
  const marks = claps
    .map((c) => {
      const hit = T >= c;
      const pop = hit ? 1 + 0.7 * Math.exp(-(T - c) * 12) : 1;
      return `<circle cx="${f(W / 2 - mid + place(c))}" cy="${f(bottom - pad * 0.5 - 12 * k)}" r="${f(9 * k * pop)}" fill="${hit ? LIME : '#FFFFFF'}"${hit ? '' : ' fill-opacity="0.4"'}/>`;
    })
    .join('');
  // The board bumps as each word lands.
  const word = line.words.reduce<number | null>((at, wd) => (T >= wd.from && T < wd.to ? wd.from : at), null);
  const bump = word === null ? 1 : 1 + 0.045 * Math.exp(-(T - word) * 14);
  // Edged in the club's colour (white, for a club as dark as the board).
  const edge = colourDistance(club, INK) < 120 ? '#FFFFFF' : club;
  const cy = y + h / 2;
  return `<g data-chant="${line.by}" transform="translate(${f(W / 2)} ${f(cy)}) scale(${bump.toFixed(4)}) translate(${f(-W / 2)} ${f(-cy)})"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(26 * k)}" fill="${INK}" fill-opacity="0.88" stroke="${edge}" stroke-width="${f(7 * k)}"/>${text}${marks}<rect x="${f(x + 24 * k)}" y="${f(y - 30 * k)}" width="${f(76 * k)}" height="${f(54 * k)}" rx="${f(16 * k)}" fill="${LIME}" stroke="${INK}" stroke-width="${f(5 * k)}"/>${partIcon(line.by, x + 62 * k, y - 4 * k, 1.05 * k)}</g>`;
}
