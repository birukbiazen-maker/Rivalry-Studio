import { containsEthiopic, escapeXml, LOOK_COLOURS, type LookBrand, type MyFan, simFrameSvg, type SimScene } from '@sceneai/shared';
import sharp from 'sharp';
import { PREVIEW, previewLines } from '../community/post-preview';
import { svgToPng } from '../media/raster';

const { width: W, height: H } = PREVIEW;
const { ink, lime, chalk } = LOOK_COLOURS;
/** The two face to face behind the studio desk, under the words. */
const SCENE: SimScene = {
  setting: 'studio',
  actors: [
    { role: 'hero', cast: 0, outfit: 'fan', keys: [{ t: 0, x: 215, y: 1004, s: 2.7, pose: 'point', face: 'smug' }] },
    { role: 'villain', cast: 3, outfit: 'fan', keys: [{ t: 0, x: 800, y: 1004, s: 2.7, pose: 'shrug', face: 'neutral', flip: true }] },
  ],
};
/** Where the rival's face is, in the picture's own pixels. */
const FACE = { x: (W - H) / 2 + 800 * (H / 1000), y: (1004 - 180 * 2.7) * (H / 1000), r: 53 };

/** An invitation's link-preview picture: the creator's fan pointing at a rival whose face is still a question mark. */
export async function invitePreviewJpeg({ fan, brand, name }: { fan: MyFan | null; brand: LookBrand; name: string }): Promise<Buffer> {
  const am = brand.language === 'am';
  const scene = simFrameSvg(SCENE, 0.4, W, H, brand, `invite:${name}`, { fan, badge: false });
  const lines = previewLines(am ? `${name} የእርስዎን ደጋፊ እንደ ተቀናቃኝ ይፈልጋሉ!` : `${name} wants your fan as the rival!`, 30, 2);
  const text = lines
    .map((l, i) => `<text x="${W / 2}" y="${88 + i * 66}" text-anchor="middle" font-family="${containsEthiopic(l) ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="52" fill="${chalk}" stroke="${ink}" stroke-width="10" paint-order="stroke" stroke-linejoin="round">${escapeXml(l)}</text>`)
    .join('');
  const face = `<circle cx="${FACE.x}" cy="${FACE.y}" r="${FACE.r}" fill="${lime}" stroke="${ink}" stroke-width="7"/><text x="${FACE.x}" y="${FACE.y + 24}" text-anchor="middle" font-family="Archivo Black" font-size="68" fill="${ink}">?</text>`;
  const mark = `<g transform="translate(${W / 2 - 92} ${H - 66})"><rect width="184" height="48" rx="24" fill="${ink}"/><text x="92" y="33" text-anchor="middle" font-family="Archivo Black" font-size="24" fill="${chalk}">Scene<tspan fill="${lime}">Ai</tspan></text></g>`;
  return sharp(svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${scene}${face}${text}${mark}</svg>`))
    .flatten({ background: ink })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}
