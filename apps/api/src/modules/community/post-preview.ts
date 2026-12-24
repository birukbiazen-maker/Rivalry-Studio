import { containsEthiopic, escapeXml, LOOK_COLOURS } from '@sceneai/shared';
import sharp from 'sharp';
import { svgToPng } from '../media/raster';

/** The size link previews are drawn at (Telegram, WhatsApp, Facebook, X). */
export const PREVIEW = { width: 1200, height: 630 } as const;
const { width: W, height: H } = PREVIEW;
const { ink, lime, chalk } = LOOK_COLOURS;

const svg = (body: string) => svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`);
const mark = `<g transform="translate(${W - 208} ${H - 72})"><rect width="184" height="48" rx="24" fill="${ink}"/><text x="92" y="33" text-anchor="middle" font-family="Archivo Black" font-size="24" fill="${chalk}">Scene<tspan fill="${lime}">Ai</tspan></text></g>`;
/** Low in the frame, so it doesn't cover the players' faces. */
const PLAY_Y = 480;
const play = `<circle cx="${W / 2}" cy="${PLAY_Y}" r="60" fill="${lime}"/><path d="M${W / 2 - 18} ${PLAY_Y - 30} L${W / 2 + 34} ${PLAY_Y} L${W / 2 - 18} ${PLAY_Y + 30} Z" fill="${ink}"/>`;

/** The whole picture in the middle (some apps crop to a square), over a soft blur of itself. */
async function pictureCard(image: Buffer, video: boolean): Promise<Buffer> {
  const [back, front] = await Promise.all([
    sharp(image).resize(W / 4, Math.ceil(H / 4), { fit: 'cover' }).blur(10).modulate({ brightness: 0.6 }).resize(W, H).toBuffer(),
    sharp(image).resize(W, H, { fit: 'inside' }).toBuffer({ resolveWithObject: true }),
  ]);
  return sharp(back)
    .composite([
      { input: front.data, left: Math.round((W - front.info.width) / 2), top: Math.round((H - front.info.height) / 2) },
      { input: svg(`${video ? play : ''}${mark}`), left: 0, top: 0 },
    ])
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
}

/** Splits text into at most `max` lines of about `chars` characters, ending in "…" when cut. */
export function previewLines(text: string, chars: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  // The fonts have no emoji: they would show as boxes.
  for (const word of text.replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}]/gu, '').split(/\s+/).filter(Boolean)) {
    const w = word.length > chars ? `${word.slice(0, chars - 1)}…` : word;
    if (line && line.length + 1 + w.length > chars) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  if (lines.length > max) return [...lines.slice(0, max - 1), `${lines[max - 1]!.slice(0, chars - 1)}…`];
  return lines;
}

function textCard(text: string, author: string): Promise<Buffer> {
  const am = containsEthiopic(text);
  const lines = previewLines(text, 26, 6);
  // Bigger when every line is short enough for it to fit.
  const size = lines.length <= 4 && lines.every((l) => l.length <= 21) ? 68 : 56;
  const top = H / 2 - ((lines.length - 1) * size * 1.25) / 2 - 10;
  const font = (t: string) => (containsEthiopic(t) ? 'Noto Sans Ethiopic' : 'Archivo Black');
  const body = `<rect width="${W}" height="${H}" fill="${ink}"/><path d="M0 0 H130 L10 ${H} H0 Z" fill="${lime}"/>${lines
    .map((l, i) => `<text x="${W / 2 + 30}" y="${Math.round(top + i * size * 1.25)}" text-anchor="middle" font-family="${am ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="${size}" fill="${chalk}">${escapeXml(l)}</text>`)
    .join('')}<text x="${W / 2 + 30}" y="${H - 44}" text-anchor="middle" font-family="${font(author)}" font-weight="700" font-size="28" fill="${lime}">${escapeXml(previewLines(author, 34, 1)[0] ?? '')}</text>${mark}`;
  return sharp(svg(body)).flatten({ background: ink }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/** A post's link-preview picture: its meme or video poster, or its words on a card. */
export async function previewJpeg(post: { image: Buffer | null; video: boolean; text: string; author: string }): Promise<Buffer> {
  if (post.image) {
    try {
      return await pictureCard(post.image, post.video);
    } catch {
      /* a picture that can't be read: show the words instead */
    }
  }
  return textCard(post.text, post.author);
}
