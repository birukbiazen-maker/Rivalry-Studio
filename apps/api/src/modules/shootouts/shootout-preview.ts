import { containsEthiopic, escapeXml, LOOK_COLOURS, type LookBrand, type MyFan, shootoutWaiting, simFrameSvg } from '@sceneai/shared';
import sharp from 'sharp';
import { PREVIEW, previewLines } from '../community/post-preview';
import { svgToPng } from '../media/raster';

const { width: W, height: H } = PREVIEW;
const { ink, lime, chalk } = LOOK_COLOURS;

/** The link-preview picture of a challenge: the challenger's fan behind the ball, a keeper on the line, and the words over the stand. */
export async function shootoutPreviewJpeg({ fan, brand, name }: { fan: MyFan | null; brand: LookBrand; name: string }): Promise<Buffer> {
  const am = brand.language === 'am';
  const scene = simFrameSvg(shootoutWaiting('hero'), 0.4, W, H, brand, `shootout:${name}`, { fan, badge: false });
  const lines = previewLines(am ? `${name} በፍጹም ቅጣት ምት ይፈትኑዎታል!` : `${name} challenges you to a shootout!`, 30, 2);
  const text = lines
    .map((l, i) => `<text x="${W / 2}" y="${74 + i * 62}" text-anchor="middle" font-family="${containsEthiopic(l) ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="50" fill="${i === lines.length - 1 ? lime : chalk}" stroke="${ink}" stroke-width="10" paint-order="stroke" stroke-linejoin="round">${escapeXml(l)}</text>`)
    .join('');
  const mark = `<g transform="translate(${W - 214} ${H - 66})"><rect width="184" height="48" rx="24" fill="${ink}"/><text x="92" y="33" text-anchor="middle" font-family="Archivo Black" font-size="24" fill="${chalk}">Scene<tspan fill="${lime}">Ai</tspan></text></g>`;
  return sharp(svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${scene}${text}${mark}</svg>`))
    .flatten({ background: ink })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
}
