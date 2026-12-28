import type { CoverLook } from './posting';
import { containsArabic } from './languages';
import { containsEthiopic, escapeXml, measureEm, wrapText } from './text';

const INK = '#14161A';
const LIME = '#C6F432';
const FONTS = {
  latin: { family: 'Anton', weight: 400, width: 0.98, line: 1.08, size: 1 },
  ethiopic: { family: 'Noto Sans Ethiopic', weight: 700, width: 1.02, line: 1.28, size: 0.8 },
  arabic: { family: 'DejaVu Sans', weight: 700, width: 1.5, line: 1.3, size: 0.78 },
} as const;

/** As big as it goes in at most three lines. */
function fit(text: string, width: number, height: number, font: (typeof FONTS)[keyof typeof FONTS], from: number) {
  for (let size = from; ; size *= 0.94) {
    const lines = wrapText(text, width / size, font.width, 9);
    const whole = lines.join('').replace(/\s/g, '') === text.replace(/\s/g, '');
    const words = text.split(/\s+/).every((w) => measureEm(w, font.width) * size <= width);
    if (size >= 24 && !(whole && words && lines.length <= 3 && lines.length * size * font.line <= height)) continue;
    // Lines of about the same length, instead of one word left over.
    let even = lines;
    for (let em = width / size; ; em *= 0.96) {
      const next = wrapText(text, em, font.width, 9);
      if (next.length > lines.length || next.join('').replace(/\s/g, '') !== text.replace(/\s/g, '') || !text.split(/\s+/).every((w) => measureEm(w, font.width) <= em)) return { size, lines: even };
      even = next;
    }
  }
}

/** The words of a thumbnail, to lay over a picture of the video. */
export function coverSvg({ w, h, headline, look, place }: { w: number; h: number; headline: string; look: CoverLook; place: 'top' | 'bottom' }): string {
  const text = headline.trim();
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;
  if (!text) return `${open}</svg>`;
  const script = containsEthiopic(text) ? 'ethiopic' : containsArabic(text) ? 'arabic' : 'latin';
  const font = FONTS[script];
  const short = Math.min(w, h);
  const width = w * (h > w ? (look === 'label' ? 0.8 : 0.86) : 0.74);
  const { size, lines } = fit(script === 'latin' ? text.toUpperCase() : text, width, h * 0.36, font, short * 0.2 * font.size);
  const row = size * font.line;
  const block = lines.length * row;
  // Clear of the corners where the platforms put a title, a name or a play button.
  const top = place === 'top' ? h * (h > w ? 0.09 : 0.08) : h * (h > w ? 0.8 : 0.92) - block;
  const words = (fill: (i: number) => string, stroke: string) =>
    lines
      .map(
        (l, i) =>
          `<text x="${w / 2}" y="${(top + row * i + (row + size * 0.72) / 2).toFixed(1)}" text-anchor="middle" font-family="'${font.family}', 'Noto Sans Ethiopic', 'DejaVu Sans', sans-serif" font-weight="${font.weight}" font-size="${size.toFixed(1)}" fill="${fill(i)}"${stroke}>${escapeXml(l)}</text>`,
      )
      .join('');
  if (look === 'label') {
    const pad = size * 0.24;
    const boxes = lines
      .map((l, i) => {
        const bw = Math.min(w * 0.96, measureEm(l, font.width) * size + pad * 2.4);
        return `<rect x="${((w - bw) / 2).toFixed(1)}" y="${(top + row * i - size * 0.02).toFixed(1)}" width="${bw.toFixed(1)}" height="${(row + size * 0.04).toFixed(1)}" fill="${LIME}"/>`;
      })
      .join('');
    return `${open}<g transform="rotate(-2.5 ${w / 2} ${(top + block / 2).toFixed(1)})">${boxes}${words(() => INK, '')}</g></svg>`;
  }
  const shade = place === 'top' ? [0, Math.min(h, top + block * 1.5), 0.62, 0] : [Math.max(0, top - block * 0.5), h, 0, 0.62];
  return `${open}<defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${INK}" stop-opacity="${shade[2]}"/><stop offset="1" stop-color="${INK}" stop-opacity="${shade[3]}"/></linearGradient></defs><rect x="0" y="${shade[0]!.toFixed(1)}" width="${w}" height="${(shade[1]! - shade[0]!).toFixed(1)}" fill="url(#shade)"/>${words(
    // The last line lands the joke.
    (i) => (lines.length > 1 && i === lines.length - 1 ? LIME : '#FFFFFF'),
    ` stroke="${INK}" stroke-width="${(size * 0.13).toFixed(1)}" stroke-linejoin="round" paint-order="stroke"`,
  )}</svg>`;
}
