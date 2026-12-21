import { svgToPng } from '../../media/raster';
import type { ImageProvider, ImageRequest, ImageResult } from '../types';
import { illustrationSvg } from './illustrator';

/**
 * DEVELOPMENT ONLY image provider: original procedural vector illustrations
 * rendered locally. Fast, free, deterministic — good for building and testing
 * the pipeline, not a substitute for a generative model's variety.
 */
export class DevIllustratorProvider implements ImageProvider {
  readonly info = { name: 'procedural-illustrator', model: 'svg-v1', isDevelopment: true };

  async generate(req: ImageRequest): Promise<ImageResult> {
    const svg = illustrationSvg({
      prompt: req.prompt,
      style: req.style,
      width: req.width,
      height: req.height,
      primary: req.palette.primary,
      secondary: req.palette.secondary,
      seed: req.seed,
    });
    const png = svgToPng(svg);
    return { png, width: req.width, height: req.height, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 } };
  }
}
