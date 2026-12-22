import { Resvg } from '@resvg/resvg-js';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { paths } from '../../config/env';

let fontFiles: string[] | null = null;
function fonts(): string[] {
  fontFiles ??= readdirSync(paths.fonts)
    .filter((f) => f.endsWith('.ttf'))
    .map((f) => path.join(paths.fonts, f));
  return fontFiles;
}

/** Rasterises an SVG document with the bundled brand fonts (incl. Ethiopic). */
export function svgToPng(svg: string, width?: number): Buffer {
  const resvg = new Resvg(svg, {
    fitTo: width ? { mode: 'width', value: width } : { mode: 'original' },
    font: { fontFiles: fonts(), loadSystemFonts: false, defaultFontFamily: 'Archivo' },
    background: 'rgba(0,0,0,0)',
  });
  return resvg.render().asPng();
}

/** Rasterises an SVG document to raw RGBA pixels at its own size (for streaming video frames). */
export function svgToRgba(svg: string): Buffer {
  const resvg = new Resvg(svg, { fitTo: { mode: 'original' }, font: { fontFiles: fonts(), loadSystemFonts: false, defaultFontFamily: 'Archivo' }, background: 'rgba(0,0,0,0)' });
  return Buffer.from(resvg.render().pixels);
}
