import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runFfmpeg as ffmpeg } from '../../media/ffmpeg';
import { svgToPng } from '../../media/raster';
import { ProviderError, type VideoClipProvider, type VideoClipRequest, type VideoClipResult } from '../types';

/**
 * DEVELOPMENT ONLY stand-in for an AI video service: a moving test pattern of the right
 * size and length, stamped "DEVELOPMENT STAND-IN" so it can never pass for an AI clip.
 * It lets the whole flow (credits, the job, the editor's player, the render) be built and
 * tested without a key. Not allowed in production.
 */
export class DevVideoProvider implements VideoClipProvider {
  readonly info = { name: 'dev-video-stand-in', model: 'test-pattern', isDevelopment: true };
  readonly available = true;

  async generate(req: VideoClipRequest): Promise<VideoClipResult> {
    // Half the frame's size, even numbers (H.264), the frame's orientation.
    const w = Math.max(2, Math.round(req.width / 4) * 2);
    const h = Math.max(2, Math.round(req.height / 4) * 2);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'dev-clip-'));
    try {
      const label = path.join(dir, 'label.png');
      const size = Math.round(Math.min(w, h) / 14);
      await writeFile(
        label,
        svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="0" y="${h / 2 - size * 1.6}" width="${w}" height="${size * 3.2}" fill="#101418"/><text x="${w / 2}" y="${h / 2 - size * 0.15}" text-anchor="middle" font-family="Archivo Black" font-size="${size}" fill="#C6F432">DEVELOPMENT STAND-IN</text><text x="${w / 2}" y="${h / 2 + size * 1.15}" text-anchor="middle" font-family="Archivo Black" font-size="${Math.round(size * 0.62)}" fill="#FFFFFF">no AI video service is set up</text></svg>`),
      );
      const out = path.join(dir, 'clip.mp4');
      await ffmpeg(['-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=30:d=${req.seconds}`, '-i', label, '-filter_complex', '[0:v][1:v]overlay=0:0,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-movflags', '+faststart', out]);
      for (const p of [25, 60, 100]) req.onProgress?.(p);
      return { mp4: await readFile(out), width: w, height: h, seconds: req.seconds, vendorId: null, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 } };
    } catch (err) {
      throw new ProviderError(`dev video stand-in: ${(err as Error).message}`, this.info.name, false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
