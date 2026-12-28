import { CAPTION_FONTS, type CaptionFont } from './constants';
import { readableOn } from './crest';
import { MEME_FORMATS, type MemeSpec } from './schemas';
import { containsEthiopic, escapeXml, wrapText } from './text';

export interface MemeRenderContext {
  /** Resolved URL / data URI of `spec.backgroundAssetId`, if any. */
  backgroundHref?: string | null;
}

const FONT_WIDTH: Record<CaptionFont, number> = { anton: 0.9, archivo_black: 1.28, noto_ethiopic: 1.1, dejavu: 1 };

export const DEFAULT_MEME_SPEC: MemeSpec = {
  template: 'split_derby',
  format: 'square',
  topText: '',
  bottomText: '',
  font: 'anton',
  textColor: '#FFFFFF',
  strokeColor: '#14161A',
  fontScale: 1,
  topY: 0.1,
  bottomY: 0.86,
  align: 'center',
  uppercase: true,
  primaryColor: '#0E5C3A',
  secondaryColor: '#C6F432',
  homeLabel: 'US',
  awayLabel: 'THEM',
  backgroundAssetId: null,
  visualStyle: 'poster',
  watermark: true,
};

function fontStack(font: CaptionFont): string {
  const primary = CAPTION_FONTS[font].family;
  return `'${primary}', 'Noto Sans Ethiopic', 'Archivo', sans-serif`;
}

interface TextBlockOpts {
  text: string;
  x: number;
  y: number; // top of the block
  width: number;
  fontSize: number;
  font: CaptionFont;
  fill: string;
  stroke: string | null;
  align: 'left' | 'center' | 'right';
  uppercase: boolean;
  maxLines?: number;
  lineHeight?: number;
  /** Vertically centre the block on y instead of hanging from it. */
  anchorMiddle?: boolean;
  anchorBottom?: boolean;
}

/** Renders wrapped multi-line text; Ethiopic lines automatically use Noto. */
export function textBlock(o: TextBlockOpts): string {
  if (!o.text.trim()) return '';
  const text = o.uppercase && !containsEthiopic(o.text) ? o.text.toUpperCase() : o.text;
  const eth = containsEthiopic(text);
  const font: CaptionFont = eth ? 'noto_ethiopic' : o.font;
  const fontSize = eth ? o.fontSize * 0.78 : o.fontSize;
  const lh = (o.lineHeight ?? (eth ? 1.3 : 1.05)) * fontSize;
  const lines = wrapText(text, o.width / fontSize, FONT_WIDTH[font], o.maxLines ?? 5);
  const blockH = lines.length * lh;
  let top = o.y;
  if (o.anchorMiddle) top = o.y - blockH / 2;
  if (o.anchorBottom) top = o.y - blockH;
  const anchor = o.align === 'left' ? 'start' : o.align === 'right' ? 'end' : 'middle';
  const x = o.align === 'left' ? o.x : o.align === 'right' ? o.x + o.width : o.x + o.width / 2;
  const strokeAttrs = o.stroke
    ? ` stroke="${o.stroke}" stroke-width="${Math.max(2, fontSize * 0.09).toFixed(1)}" stroke-linejoin="round" paint-order="stroke"`
    : '';
  const tspans = lines
    .map((l, i) => `<tspan x="${x.toFixed(1)}" y="${(top + lh * i + fontSize * 0.86).toFixed(1)}">${escapeXml(l)}</tspan>`)
    .join('');
  return `<text font-family="${escapeXml(fontStack(font))}" font-size="${fontSize.toFixed(1)}" font-weight="${eth ? 700 : 400}" fill="${o.fill}" text-anchor="${anchor}"${strokeAttrs}>${tspans}</text>`;
}

function styleOverlay(style: string, w: number, h: number, accent: string): string {
  switch (style) {
    case 'comic':
      return `<defs><pattern id="dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="9" cy="9" r="3" fill="#14161A" opacity="0.14"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#dots)"/>`;
    case 'retro':
      return `<defs><pattern id="lines" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="14" fill="#F6F3EC" opacity="0.08"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#lines)"/><rect x="18" y="18" width="${w - 36}" height="${h - 36}" fill="none" stroke="#F6F3EC" stroke-opacity="0.5" stroke-width="4"/>`;
    case 'neon':
      return `<rect width="${w}" height="${h}" fill="#0B0D12" opacity="0.55"/><g stroke="${accent}" stroke-width="3" opacity="0.55" fill="none"><circle cx="${w / 2}" cy="${h / 2}" r="${w * 0.22}"/><line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}"/></g>`;
    case 'minimal':
      return '';
    default:
      return `<path d="M0 ${h * 0.72} L${w} ${h * 0.58} L${w} ${h} L0 ${h} Z" fill="#14161A" opacity="0.18"/>`;
  }
}

function watermark(w: number, h: number, dark: boolean, position: 'top' | 'bottom'): string {
  const fill = dark ? '#FFFFFF' : '#14161A';
  const pw = 290;
  const ph = 40;
  const x = w - pw - 24;
  const y = position === 'top' ? 24 : h - ph - 24;
  return `<g opacity="0.82"><rect x="${x}" y="${y}" width="${pw}" height="${ph}" rx="${ph / 2}" fill="${dark ? '#14161A' : '#F6F3EC'}" opacity="0.72"/><text x="${x + pw / 2}" y="${y + 26}" text-anchor="middle" font-family="'Archivo Black', sans-serif" font-size="15" fill="${fill}" letter-spacing="2.4">MADE WITH SceneAi</text></g>`;
}

/** Composes a meme as a standalone SVG document string. */
export function renderMemeSvg(spec: MemeSpec, ctx: MemeRenderContext = {}): string {
  const [w, h] = MEME_FORMATS[spec.format];
  const font = spec.font as CaptionFont;
  const base = Math.round(w * 0.085 * spec.fontScale);
  const pad = w * 0.06;
  const p = spec.primaryColor;
  const s = spec.secondaryColor;
  const parts: string[] = [];
  let darkBg = true;

  const bgImage = ctx.backgroundHref
    ? `<image href="${escapeXml(ctx.backgroundHref)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"/>`
    : '';
  const scrim = `<defs><linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.3" stop-color="#000" stop-opacity="0"/><stop offset="0.7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.6"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#scrim)"/>`;

  const outlined = (text: string, yFrac: number, opts: Partial<TextBlockOpts> = {}) =>
    textBlock({
      text,
      x: pad,
      y: h * yFrac,
      width: w - pad * 2,
      fontSize: base,
      font,
      fill: spec.textColor,
      stroke: spec.strokeColor,
      align: spec.align,
      uppercase: spec.uppercase,
      anchorMiddle: true,
      ...opts,
    });

  switch (spec.template) {
    case 'split_derby': {
      parts.push(`<rect width="${w}" height="${h}" fill="${p}"/>`);
      parts.push(`<path d="M${w * 0.62} 0 L${w} 0 L${w} ${h} L${w * 0.38} ${h} Z" fill="${s}"/>`);
      if (bgImage) parts.push(`<g opacity="0.9">${bgImage}</g>`, scrim);
      parts.push(styleOverlay(spec.visualStyle, w, h, s));
      parts.push(`<path d="M${w * 0.6} 0 L${w * 0.64} 0 L${w * 0.4} ${h} L${w * 0.36} ${h} Z" fill="#F6F3EC" opacity="0.9"/>`);
      const lbl = (t: string, x: number, y: number, bg: string, anchor: string) =>
        `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="'Archivo Black', sans-serif" font-size="${w * 0.03}" letter-spacing="4" fill="${readableOn(bg)}" opacity="0.85">${escapeXml(t.toUpperCase())}</text>`;
      parts.push(lbl(spec.homeLabel, pad, h * 0.5, p, 'start'), lbl(spec.awayLabel, w - pad, h * 0.5, s, 'end'));
      parts.push(outlined(spec.topText, spec.topY + 0.06), outlined(spec.bottomText, spec.bottomY));
      break;
    }
    case 'headline': {
      darkBg = false;
      parts.push(`<rect width="${w}" height="${h}" fill="#F6F3EC"/>`);
      if (bgImage) parts.push(`<g>${bgImage.replace(`y="0"`, `y="${h * 0.42}"`).replace(`height="${h}"`, `height="${h * 0.42}"`)}</g>`);
      else parts.push(`<rect x="0" y="${h * 0.42}" width="${w}" height="${h * 0.42}" fill="${p}"/>${styleOverlay(spec.visualStyle, w, h, s)}<circle cx="${w * 0.78}" cy="${h * 0.63}" r="${w * 0.12}" fill="${s}"/>`);
      parts.push(`<rect x="${pad}" y="${h * 0.05}" width="${w * 0.36}" height="${w * 0.07}" fill="#E5312B"/>`);
      parts.push(`<text x="${pad + w * 0.18}" y="${h * 0.05 + w * 0.05}" text-anchor="middle" font-family="'Archivo Black', sans-serif" font-size="${w * 0.038}" fill="#FFFFFF" letter-spacing="3">BREAKING</text>`);
      parts.push(textBlock({ text: spec.topText, x: pad, y: h * 0.05 + w * 0.1, width: w - pad * 2, fontSize: base * 0.92, font, fill: '#14161A', stroke: null, align: 'left', uppercase: spec.uppercase, maxLines: 4 }));
      parts.push(`<rect x="0" y="${h * 0.84}" width="${w}" height="${h * 0.16}" fill="#14161A"/>`);
      parts.push(textBlock({ text: spec.bottomText, x: pad, y: h * 0.92, width: w - pad * 2, fontSize: base * 0.48, font: 'archivo_black', fill: '#F6F3EC', stroke: null, align: 'left', uppercase: false, anchorMiddle: true, maxLines: 2, lineHeight: 1.2 }));
      break;
    }
    case 'scoreboard': {
      parts.push(`<rect width="${w}" height="${h}" fill="#0B0D12"/>`);
      if (bgImage) parts.push(`<g opacity="0.45">${bgImage}</g>`);
      parts.push(`<g opacity="0.5">${[0.15, 0.5, 0.85].map((x) => `<circle cx="${w * x}" cy="${-w * 0.02}" r="${w * 0.2}" fill="#F6F3EC" opacity="0.12"/>`).join('')}</g>`);
      const boardY = h * 0.36;
      const bh = w * 0.2;
      parts.push(`<rect x="${pad}" y="${boardY}" width="${w - pad * 2}" height="${bh}" rx="18" fill="#14161A" stroke="#2A2E36" stroke-width="4"/>`);
      parts.push(`<rect x="${pad + 14}" y="${boardY + 14}" width="${(w - pad * 2) * 0.36}" height="${bh - 28}" rx="10" fill="${p}"/>`);
      parts.push(`<rect x="${w - pad - 14 - (w - pad * 2) * 0.36}" y="${boardY + 14}" width="${(w - pad * 2) * 0.36}" height="${bh - 28}" rx="10" fill="${s}"/>`);
      const team = (t: string, cx: number, bg: string) =>
        `<text x="${cx}" y="${boardY + bh * 0.62}" text-anchor="middle" font-family="'Anton', sans-serif" font-size="${w * 0.07}" fill="${readableOn(bg)}">${escapeXml(t.toUpperCase().slice(0, 10))}</text>`;
      parts.push(team(spec.homeLabel, pad + 14 + (w - pad * 2) * 0.18, p), team(spec.awayLabel, w - pad - 14 - (w - pad * 2) * 0.18, s));
      parts.push(`<text x="${w / 2}" y="${boardY + bh * 0.66}" text-anchor="middle" font-family="'Anton', sans-serif" font-size="${w * 0.09}" fill="#C6F432">?</text>`);
      parts.push(outlined(spec.topText, spec.topY + 0.08, { stroke: null }), outlined(spec.bottomText, spec.bottomY - 0.04, { stroke: null }));
      break;
    }
    case 'reaction': {
      if (bgImage) parts.push(bgImage, scrim);
      else {
        parts.push(`<defs><radialGradient id="spot" cx="0.5" cy="0.45" r="0.7"><stop offset="0" stop-color="${s}"/><stop offset="1" stop-color="${p}"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#spot)"/>`);
        parts.push(styleOverlay(spec.visualStyle, w, h, s));
        parts.push(`<g transform="translate(${w / 2} ${h / 2})" opacity="0.9"><circle r="${w * 0.16}" fill="#F6F3EC"/><circle cx="${-w * 0.05}" cy="${-w * 0.03}" r="${w * 0.018}" fill="#14161A"/><circle cx="${w * 0.05}" cy="${-w * 0.03}" r="${w * 0.018}" fill="#14161A"/><ellipse cx="0" cy="${w * 0.06}" rx="${w * 0.045}" ry="${w * 0.055}" fill="#14161A"/></g>`);
      }
      parts.push(outlined(spec.topText, spec.topY + 0.04), outlined(spec.bottomText, spec.bottomY));
      break;
    }
    case 'quote_card': {
      darkBg = false;
      parts.push(`<rect width="${w}" height="${h}" fill="#F6F3EC"/>`);
      if (bgImage) parts.push(`<g opacity="0.18">${bgImage}</g>`);
      parts.push(`<rect x="0" y="0" width="${w * 0.03}" height="${h}" fill="${p}"/><rect x="${w * 0.03}" y="0" width="${w * 0.012}" height="${h}" fill="${s}"/>`);
      parts.push(`<text x="${pad + w * 0.03}" y="${h * 0.26}" font-family="'Anton', sans-serif" font-size="${w * 0.28}" fill="${p}" opacity="0.22">“</text>`);
      parts.push(textBlock({ text: spec.topText, x: pad + w * 0.04, y: h * 0.46, width: w - pad * 2 - w * 0.04, fontSize: base * 0.8, font, fill: '#14161A', stroke: null, align: 'left', uppercase: false, anchorMiddle: true, maxLines: 6, lineHeight: 1.15 }));
      parts.push(textBlock({ text: spec.bottomText ? `— ${spec.bottomText}` : '', x: pad + w * 0.04, y: h * 0.8, width: w - pad * 2, fontSize: base * 0.4, font: 'archivo_black', fill: '#3A3F47', stroke: null, align: 'left', uppercase: false, maxLines: 2, lineHeight: 1.25 }));
      break;
    }
    case 'versus': {
      const half = h / 2;
      parts.push(`<rect width="${w}" height="${half}" fill="${s}"/><rect y="${half}" width="${w}" height="${half}" fill="${p}"/>`);
      if (bgImage) parts.push(`<g opacity="0.25">${bgImage}</g>`);
      parts.push(styleOverlay(spec.visualStyle, w, h, s));
      const tag = (t: string, y: number, bg: string) =>
        `<rect x="${pad}" y="${y}" width="${w * 0.3}" height="${w * 0.06}" rx="${w * 0.03}" fill="${readableOn(bg)}"/><text x="${pad + w * 0.15}" y="${y + w * 0.042}" text-anchor="middle" font-family="'Archivo Black', sans-serif" font-size="${w * 0.028}" letter-spacing="3" fill="${bg}">${escapeXml(t.toUpperCase().slice(0, 12))}</text>`;
      parts.push(tag(spec.awayLabel, h * 0.04, s), tag(spec.homeLabel, half + h * 0.04, p));
      parts.push(textBlock({ text: spec.topText, x: pad, y: half * 0.58, width: w - pad * 2, fontSize: base * 0.78, font, fill: readableOn(s), stroke: null, align: spec.align, uppercase: spec.uppercase, anchorMiddle: true, maxLines: 3 }));
      parts.push(textBlock({ text: spec.bottomText, x: pad, y: half + half * 0.58, width: w - pad * 2, fontSize: base * 0.78, font, fill: readableOn(p), stroke: null, align: spec.align, uppercase: spec.uppercase, anchorMiddle: true, maxLines: 3 }));
      parts.push(`<circle cx="${w - pad - w * 0.06}" cy="${half}" r="${w * 0.065}" fill="#14161A"/><text x="${w - pad - w * 0.06}" y="${half + w * 0.024}" text-anchor="middle" font-family="'Anton', sans-serif" font-size="${w * 0.06}" fill="#C6F432">VS</text>`);
      break;
    }
  }

  if (spec.watermark) parts.push(watermark(w, h, darkBg, spec.template === 'headline' ? 'top' : 'bottom'));
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${parts.join('')}</svg>`;
}
