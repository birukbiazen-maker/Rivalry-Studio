import { containsEthiopic, escapeXml, LOOK_COLOURS, type LookBrand, simFrameSvg, type SimScene } from '@sceneai/shared';
import sharp from 'sharp';
import { PREVIEW, previewLines } from '../community/post-preview';
import { svgToPng } from '../media/raster';

const { width: W, height: H } = PREVIEW;
const { ink, lime, chalk } = LOOK_COLOURS;
/** Two fans who both know better, with the score still open between them. */
const SCENE: SimScene = {
  setting: 'studio',
  actors: [
    { role: 'hero', cast: 0, outfit: 'fan', keys: [{ t: 0, x: 120, y: 1004, s: 2.5, pose: 'point', face: 'smug' }] },
    { role: 'villain', cast: 3, outfit: 'fan', keys: [{ t: 0, x: 880, y: 1004, s: 2.5, pose: 'shrug', face: 'smug', flip: true }] },
  ],
};
const font = (s: string) => (containsEthiopic(s) ? 'Noto Sans Ethiopic' : 'Archivo Black');

/** The link-preview picture of an invitation to a prediction league. */
export async function leaguePreviewJpeg({ brand, name }: { brand: LookBrand; name: string }): Promise<Buffer> {
  const am = brand.language === 'am';
  const scene = simFrameSvg(SCENE, 0.4, W, H, brand, `league:${name}`, { badge: false });
  const line = (l: string, y: number, size: number, fill: string) =>
    `<text x="${W / 2}" y="${y}" text-anchor="middle" font-family="${font(l)}" font-weight="700" font-size="${size}" fill="${fill}" stroke="${ink}" stroke-width="10" paint-order="stroke" stroke-linejoin="round">${escapeXml(l)}</text>`;
  const names = previewLines(name, 26, 2);
  const title = line(am ? 'ውጤቱን ይገምቱ!' : 'Guess the scores!', 84, 58, chalk) + names.map((l, i) => line(l, 150 + i * 54, 44, lime)).join('');
  const box = (x: number) => `<rect x="${x}" y="286" width="112" height="136" rx="22" fill="${lime}" stroke="${ink}" stroke-width="8"/><text x="${x + 56}" y="388" text-anchor="middle" font-family="Archivo Black" font-size="96" fill="${ink}">?</text>`;
  const score = `${box(W / 2 - 148)}${box(W / 2 + 36)}<rect x="${W / 2 - 18}" y="346" width="36" height="14" rx="7" fill="${chalk}" stroke="${ink}" stroke-width="6"/>`;
  const mark = `<g transform="translate(${W / 2 - 92} ${H - 66})"><rect width="184" height="48" rx="24" fill="${ink}"/><text x="92" y="33" text-anchor="middle" font-family="Archivo Black" font-size="24" fill="${chalk}">Scene<tspan fill="${lime}">Ai</tspan></text></g>`;
  return sharp(svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${scene}${score}${title}${mark}</svg>`))
    .flatten({ background: ink })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}
