import { escapeXml } from './text';

export interface CrestInput {
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  /** Pattern seed — keeps each club's crest stable but distinct. */
  pattern?: 'split' | 'stripes' | 'chevron' | 'hoop' | 'sash';
}

/** Relative luminance (WCAG) of a #rrggbb colour. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

export function readableOn(bg: string): '#14161A' | '#FFFFFF' {
  return contrastRatio(bg, '#FFFFFF') >= contrastRatio(bg, '#14161A') ? '#FFFFFF' : '#14161A';
}

/**
 * Original shield artwork in club colours with a monogram. Deliberately not a
 * reproduction of any official crest.
 */
export function crestSvg({ shortName, primaryColor, secondaryColor, pattern = 'split' }: CrestInput, size = 96): string {
  const p = escapeXml(primaryColor);
  const s = escapeXml(secondaryColor);
  const ink = readableOn(primaryColor);
  const shield = 'M48 4 L88 16 V46 C88 70 70 86 48 94 C26 86 8 70 8 46 V16 Z';
  const fills: Record<NonNullable<CrestInput['pattern']>, string> = {
    split: `<path d="M48 4 L88 16 V46 C88 70 70 86 48 94 Z" fill="${s}" opacity="0.92"/>`,
    stripes: [22, 40, 58, 76].map((x) => `<rect x="${x - 4}" y="0" width="8" height="100" fill="${s}" opacity="0.85"/>`).join(''),
    chevron: `<path d="M8 40 L48 62 L88 40 V56 L48 78 L8 56 Z" fill="${s}" opacity="0.92"/>`,
    hoop: `<rect x="0" y="38" width="100" height="22" fill="${s}" opacity="0.92"/>`,
    sash: `<path d="M8 22 L22 16 L88 76 L76 86 Z" fill="${s}" opacity="0.92"/>`,
  };
  const label = escapeXml(shortName.slice(0, 4).toUpperCase());
  const fontSize = label.length > 3 ? 20 : 25;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 98" width="${size}" height="${size}" role="img" aria-label="${label} crest">
<defs><clipPath id="c-${label}"><path d="${shield}"/></clipPath></defs>
<path d="${shield}" fill="${p}"/>
<g clip-path="url(#c-${label})">${fills[pattern]}</g>
<path d="${shield}" fill="none" stroke="#14161A" stroke-opacity="0.18" stroke-width="3"/>
<circle cx="48" cy="48" r="21" fill="${p}" stroke="${ink}" stroke-opacity="0.9" stroke-width="2.5"/>
<text x="48" y="${48 + fontSize * 0.36}" text-anchor="middle" font-family="Anton, 'Archivo Black', sans-serif" font-size="${fontSize}" fill="${ink}" letter-spacing="0.5">${label}</text>
</svg>`;
}
