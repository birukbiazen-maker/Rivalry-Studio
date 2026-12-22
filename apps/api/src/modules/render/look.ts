import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { CAPTION_FONTS, type CaptionFont, containsEthiopic, LOOK_COLOURS, LOOK_WORDS, type LookBrand, type LookClub, lookBrand, splitLine, stickerBox, stickerTilt, type VideoSettings } from '@rivalry/shared';
import { assColor, assTime, type CaptionCue } from './ass';

/**
 * "Matchday Slam", the default Chewie AI video look. Works for any club: the
 * colours and short names come from each video's own club and rival (or the
 * brand's green and ink when it has none).
 *
 * - Each scene is a poster: the two colours split along the brand's lime slash,
 *   and the scene's picture sits on it as a tilted sticker.
 * - Captions slam in word by word; the last word takes the highlight colour.
 * - A lime slash sweeps across between scenes.
 * - A live-banter label, per-scene progress bars, a banter ticker, a "VAR
 *   check" card before the punchline and a "Tag a rival" call at the end.
 */

const { ink: INK, lime: LIME, varOrange: VAR_ORANGE } = LOOK_COLOURS;

export { lookBrand, stickerBox, type LookBrand, type LookClub };

/** Builds one scene's poster: the club split, the slash, and the picture as a tilted sticker. */
export async function buildPlate(imagePath: string, outPath: string, brand: LookBrand, W: number, H: number, sceneIndex: number) {
  const box = stickerBox(W, H);
  const u = Math.min(W, H) / 1080; // one unit at 1080 px
  const border = Math.round(22 * u);
  const innerW = Math.round(box.w - border * 2);
  const innerH = Math.round(box.h - border * 2);
  const picture = await sharp(await readFile(imagePath)).resize(innerW, innerH, { fit: 'cover' }).png().toBuffer();
  const tilt = stickerTilt(sceneIndex);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  // The split runs along the slash: top edge at 62% of the width, bottom edge at 30% (portrait).
  const [topX, botX] = splitLine(W, H);
  const slashW = Math.round(46 * u);
  const ink = Math.round(9 * u);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><clipPath id="pic"><rect x="${box.x + border}" y="${box.y + border}" width="${innerW}" height="${innerH}" rx="${Math.round(18 * u)}"/></clipPath></defs>
<rect width="${W}" height="${H}" fill="${brand.home}"/>
<polygon points="${topX},0 ${W},0 ${W},${H} ${botX},${H}" fill="${brand.away}"/>
<polygon points="${topX - slashW / 2},-10 ${topX + slashW / 2},-10 ${botX + slashW / 2},${H + 10} ${botX - slashW / 2},${H + 10}" fill="${LIME}" stroke="${INK}" stroke-width="${ink}"/>
<g transform="rotate(${tilt} ${cx} ${cy})">
<rect x="${box.x + 14 * u}" y="${box.y + 18 * u}" width="${box.w}" height="${box.h}" rx="${Math.round(30 * u)}" fill="${INK}" fill-opacity="0.38"/>
<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${Math.round(30 * u)}" fill="#FFFFFF" stroke="${INK}" stroke-width="${ink}"/>
<image x="${box.x + border}" y="${box.y + border}" width="${innerW}" height="${innerH}" clip-path="url(#pic)" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/png;base64,${picture.toString('base64')}"/>
</g>
</svg>`;
  await writeFile(outPath, await sharp(Buffer.from(svg)).png().toBuffer());
}

/** How long the "VAR check" card holds before the punchline. */
export const VAR_MS = 900;

function escapeAss(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\r?\n/g, '\\N');
}

export interface LookTimeline {
  /** Each scene's visible span and its transition in (ms). */
  entries: { startMs: number; endMs: number; transitionMs: number }[];
  totalMs: number;
}

/** The ASS script for the Matchday Slam overlays and captions. */
export function buildMatchdayAss(cues: CaptionCue[], s: VideoSettings, W: number, H: number, watermark: boolean, brand: LookBrand, timeline: LookTimeline): string {
  const u = Math.min(W, H) / 1080;
  const words = LOOK_WORDS[brand.language];
  const am = brand.language === 'am';
  const latinFont = CAPTION_FONTS[(s.captionFont === 'noto_ethiopic' ? 'anton' : s.captionFont) as CaptionFont].family;
  const size = Math.round(s.captionSize * 1.2 * u);
  const outline = Math.max(3, Math.round(size * 0.1));
  const marginV = Math.round(H > W ? H * 0.17 : H * 0.12);
  const style = (name: string, font: string, fs: number, primary: string, outlineColour: string, borderStyle: number, outlineW: number, shadow: number, align: number, bold = 0) =>
    `Style: ${name},${font},${fs},${assColor(primary)},${assColor(primary)},${assColor(outlineColour)},${assColor(INK, 0x30)},${bold},0,0,0,100,100,0,0,${borderStyle},${outlineW},${shadow},${align},${Math.round(60 * u)},${Math.round(60 * u)},${marginV},1`;
  const labelSize = Math.round(30 * u);
  const tickerSize = Math.round(32 * u);
  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    style('Slam', latinFont, size, s.captionColor, INK, 1, outline, Math.round(size * 0.07), 2),
    style('SlamAm', 'Noto Sans Ethiopic', Math.round(size * 0.84), s.captionColor, INK, 1, outline, Math.round(size * 0.07), 2, 1),
    style('Shape', 'Archivo Black', 20, LIME, INK, 1, Math.round(7 * u), 0, 7),
    style('Bar', 'Archivo Black', 20, '#FFFFFF', INK, 1, 0, 0, 7),
    style('Label', 'Archivo Black', labelSize, INK, LIME, 3, Math.round(12 * u), 0, 7),
    style('LabelDark', am ? 'Noto Sans Ethiopic' : 'Archivo Black', labelSize, '#FFFFFF', INK, 3, Math.round(12 * u), 0, 7, 1),
    style('Ticker', am ? 'Noto Sans Ethiopic' : 'Archivo Black', tickerSize, '#FFFFFF', INK, 1, 0, 0, 7, 1),
    style('Stamp', am ? 'Noto Sans Ethiopic' : 'Anton', Math.round((am ? 64 : 96) * u), INK, VAR_ORANGE, 3, Math.round(22 * u), 0, 5, 1),
    style('Tag', am ? 'Noto Sans Ethiopic' : 'Anton', Math.round((am ? 54 : 76) * u), INK, LIME, 3, Math.round(18 * u), 0, 8, 1),
    style('Watermark', 'Archivo Black', Math.round(22 * u), '#FFFFFF', INK, 3, Math.round(8 * u), 0, 9),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const ev = (layer: number, from: number, to: number, styleName: string, text: string, marginV = 0) =>
    lines.push(`Dialogue: ${layer},${assTime(from)},${assTime(to)},${styleName},,0,0,${marginV},,${text}`);
  const { entries, totalMs } = timeline;
  const n = entries.length;

  // Progress bars: one segment per scene, filling while it plays.
  const pad = Math.round(36 * u);
  const gap = Math.round(10 * u);
  const barH = Math.max(4, Math.round(8 * u));
  const barY = Math.round(28 * u);
  const segW = (W - pad * 2 - gap * (n - 1)) / n;
  const rect = (x: number, y: number, w: number, h: number) => `m ${Math.round(x)} ${y} l ${Math.round(x + w)} ${y} ${Math.round(x + w)} ${y + h} ${Math.round(x)} ${y + h}`;
  entries.forEach((e, i) => {
    const x = pad + i * (segW + gap);
    const shape = rect(x, barY, segW, barH);
    ev(3, 0, totalMs, 'Bar', `{\\an7\\pos(0,0)\\alpha&H99&\\p1}${shape}`);
    const x2 = Math.round(x + segW);
    const clipFrom = `${Math.round(x)},${barY - 2},${Math.round(x)},${barY + barH + 2}`;
    const clipTo = `${Math.round(x)},${barY - 2},${x2},${barY + barH + 2}`;
    ev(4, e.startMs, e.endMs, 'Bar', `{\\an7\\pos(0,0)\\clip(${clipFrom})\\t(0,${e.endMs - e.startMs},\\clip(${clipTo}))\\p1}${shape}`);
    if (e.endMs < totalMs) ev(4, e.endMs, totalMs, 'Bar', `{\\an7\\pos(0,0)\\p1}${shape}`);
  });

  // Live-banter label, with a blinking dot, and the clubs under it.
  const labelY = Math.round(62 * u);
  const labelX = Math.round(48 * u);
  ev(5, 0, totalMs, 'Label', `{\\an7\\pos(${labelX},${labelY})}CHEWIE AI`);
  const liveX = labelX + Math.round(('CHEWIE AI'.length * 0.74 + 1.5) * labelSize);
  ev(5, 0, totalMs, 'LabelDark', `{\\an7\\pos(${liveX},${labelY})}{\\c${assColor(VAR_ORANGE)}}●{\\c&HFFFFFF&} ${escapeAss(words.live)}`);
  for (let t = 600; t < totalMs; t += 1200) ev(6, t, Math.min(totalMs, t + 500), 'LabelDark', `{\\an7\\pos(${liveX},${labelY})\\bord0\\shad0\\c${assColor(INK)}}●`);
  if (brand.homeLabel || brand.awayLabel) {
    const clubs = [brand.homeLabel, brand.awayLabel].filter(Boolean).map((c) => escapeAss(c!)).join(` {\\c${assColor(LIME)}}/{\\c&HFFFFFF&} `);
    ev(5, 0, totalMs, 'LabelDark', `{\\an7\\pos(${labelX},${labelY + Math.round(labelSize * 1.9)})\\fnArchivo Black}${clubs}`);
  }
  if (watermark) ev(5, 0, totalMs, 'Watermark', `{\\an9\\pos(${W - Math.round(48 * u)},${labelY})}MADE WITH CHEWIE AI`);

  // Slash wipe across each scene change.
  const slashW = Math.round(W * 0.55);
  const lean = Math.round(H * 0.33);
  const slash = `m 0 0 l ${slashW} 0 ${slashW - lean} ${H} ${-lean} ${H}`;
  for (let i = 1; i < n; i++) {
    const t0 = Math.max(0, entries[i]!.startMs - 80);
    const t1 = t0 + 560;
    ev(7, t0, t1, 'Shape', `{\\an7\\move(${-slashW - lean},0,${W + lean},0)\\p1}${slash}`);
  }

  // Banter ticker along the bottom for the whole video.
  const bandH = Math.round(64 * u);
  const bandY = H - bandH;
  ev(8, 0, totalMs, 'Bar', `{\\an7\\pos(0,0)\\c${assColor(INK)}\\p1}${rect(0, bandY, W, bandH)}`);
  const clubsLine = brand.homeLabel && brand.awayLabel ? `${brand.homeLabel} ${words.vs} ${brand.awayLabel}` : 'CHEWIE AI';
  const unit = [words.tag, clubsLine, words.brand].map(escapeAss).join(` {\\c${assColor(LIME)}}/{\\c&HFFFFFF&} `) + ` {\\c${assColor(LIME)}}/{\\c&HFFFFFF&} `;
  const unitChars = [words.tag, clubsLine, 'CHEWIE AI'].join(' / ').length + 3;
  const speed = W * 0.16; // px per second
  const travel = (speed * totalMs) / 1000;
  const repeats = Math.max(2, Math.ceil((travel + W) / (unitChars * tickerSize * 0.66)) + 1);
  ev(9, 0, totalMs, 'Ticker', `{\\q2\\an4\\move(${Math.round(W * 0.04)},${bandY + Math.round(bandH / 2)},${Math.round(W * 0.04 - travel)},${bandY + Math.round(bandH / 2)})}${unit.repeat(repeats)}`);

  // Captions: the line lands with a bump, its words appear one after another.
  const last = n - 1;
  const varShown = n >= 3;
  cues.forEach((c, i) => {
    if (!c.text.trim()) return;
    const amText = containsEthiopic(c.text);
    const raw = amText || s.captionFont !== 'anton' ? c.text.trim() : c.text.trim().toUpperCase();
    const list = raw.split(/\s+/);
    const start = i === last && varShown ? c.startMs + VAR_MS : c.startMs;
    const body = list
      .map((w, k) => `{\\alpha&HFF&\\t(${k * 140},${k * 140 + 40},\\alpha&H00&)${k === list.length - 1 ? `\\c${assColor(s.captionHighlight)}` : ''}}${escapeAss(w)}`)
      .join(' ');
    ev(10, start, c.endMs, amText ? 'SlamAm' : 'Slam', `{\\fscx135\\fscy135\\t(0,170,\\fscx95\\fscy95)\\t(170,260,\\fscx100\\fscy100)}${body}`, marginV);
  });

  // "VAR check" before the punchline (videos with three scenes or more).
  if (varShown) {
    const e = entries[last]!;
    const t0 = e.startMs + Math.round(e.transitionMs / 2);
    ev(11, t0, t0 + VAR_MS, 'Stamp', `{\\an5\\pos(${Math.round(W / 2)},${Math.round(H * 0.36)})\\frz4\\fscx170\\fscy170\\t(0,120,\\fscx100\\fscy100)\\t(320,380,\\alpha&H90&)\\t(380,440,\\alpha&H00&)\\t(620,680,\\alpha&H90&)\\t(680,740,\\alpha&H00&)}${escapeAss(words.varCheck)}`);
  }

  // "Tag a rival" for the last moments.
  const tagFrom = Math.max(0, totalMs - 1700);
  const tagY = Math.round(stickerBox(W, H).y - 20 * u);
  ev(11, tagFrom, totalMs, 'Tag', `{\\an8\\pos(${Math.round(W / 2)},${tagY})\\frz-3\\fscx160\\fscy160\\t(0,140,\\fscx100\\fscy100)}${escapeAss(words.tag)}`);

  return `${lines.join('\n')}\n`;
}
