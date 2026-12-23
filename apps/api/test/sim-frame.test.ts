import { FAN_SCENE_SCRIPTS, lookBrand, MOMENT_SCENES, type SimScene, simFrameSvg, simSoundCues } from '@sceneai/shared';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { svgToPng } from '../src/modules/media/raster';
import { prepareScenes, videoSoundCues } from '../src/modules/render/prepare';

const brand = lookBrand({ shortName: 'SGE', primaryColor: '#C8102E', secondaryColor: '#FFFFFF' }, { shortName: 'BUN', primaryColor: '#0B3D91', secondaryColor: '#FFD100' }, 'en');

/** The colours (as hex) in a region of a rendered frame, with how many pixels each covers. */
async function colours(scene: SimScene, t: number, W: number, H: number, region: { x: number; y: number; w: number; h: number }) {
  const png = svgToPng(simFrameSvg(scene, t, W, H, brand, 'seed'));
  const { data, info } = await sharp(png).extract({ left: Math.round(region.x * W), top: Math.round(region.y * H), width: Math.round(region.w * W), height: Math.round(region.h * H) }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const counts = new Map<string, number>();
  for (let i = 0; i < data.length; i += info.channels) {
    const hex = `#${[data[i]!, data[i + 1]!, data[i + 2]!].map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return counts;
}

describe('animations fill the video’s shape', () => {
  it('draws the world out to every edge: a tall frame sees a tall stand, a wide one a long one', async () => {
    // Portrait: the top of the frame is crowd (our red, their blue), not a flat band.
    const top = await colours(MOMENT_SCENES.penalty_miss[0], 0.5, 540, 960, { x: 0, y: 0, w: 1, h: 0.1 });
    expect(top.get('#C8102E') ?? 0).toBeGreaterThan(500);
    expect(top.get('#0B3D91') ?? 0).toBeGreaterThan(500);
    // Landscape: our crowd fills the left edge too, and the pitch's two greens reach it below.
    const left = await colours(MOMENT_SCENES.penalty_miss[0], 0.5, 960, 540, { x: 0, y: 0, w: 0.1, h: 0.3 });
    expect(left.get('#C8102E') ?? 0).toBeGreaterThan(300);
    const leftPitch = await colours(MOMENT_SCENES.penalty_miss[0], 0.5, 960, 540, { x: 0, y: 0.7, w: 0.1, h: 0.3 });
    expect([...leftPitch.keys()].filter((c) => c === '#1E8A4C' || c === '#23964F')).toHaveLength(2);
    // The street goes on past the stage: house fronts at both edges of a wide frame.
    for (const x of [0, 0.92]) {
      const side = await colours(FAN_SCENE_SCRIPTS.street_party, 2.2, 960, 540, { x, y: 0.4, w: 0.08, h: 0.2 });
      expect([...side.keys()].some((c) => ['#F7C59F', '#A7D7C5', '#F4E285', '#C9B6E4', '#F7A9A8', '#B8D8F2'].includes(c)), String(x)).toBe(true);
    }
    // The terrace's back rows stand above the giant flag in a tall frame.
    const terrace = await colours(FAN_SCENE_SCRIPTS.terrace_drums, 1.2, 540, 960, { x: 0, y: 0, w: 1, h: 0.08 });
    expect(terrace.get('#7A4E2D') ?? 0).toBeGreaterThan(300);
  });

  it('fills a long scene with the moment’s next beat in the render and its sound, instead of holding the last frame', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'chain-'));
    const scenes = [{ imagePath: '', voicePath: null, voiceDurationMs: null, durationMs: 6000, motion: 'still', transition: 'fade', caption: '' }];
    const sims = [{ moment: 'screamer' as const, beat: 1 as const, camera: 'match' as const }];
    await prepareScenes({ scenes, sims, matchday: false, brand, width: 180, height: 320, dir, seed: 's' });
    // A frame from the clip 5 s in, against the reaction beat (2.4 s into it) and the strike's last frame, drawn directly.
    const clipFrame = execFileSync('ffmpeg', ['-v', 'error', '-ss', '5', '-i', scenes[0]!.imagePath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const drawn = async (scene: SimScene, t: number) => (await sharp(svgToPng(simFrameSvg(scene, t, 180, 320, brand, 's'))).removeAlpha().raw().toBuffer());
    const diff = (a: Buffer, b: Buffer) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / a.length;
    const reaction = diff(clipFrame, await drawn(MOMENT_SCENES.screamer[2], 2.4));
    const held = diff(clipFrame, await drawn(MOMENT_SCENES.screamer[1], 2.6));
    expect(reaction).toBeLessThan(held / 3);
    // The reaction's sounds come after the strike's, shifted by its length (2.6 s).
    const cues = videoSoundCues(scenes, sims, false).cues;
    const own = (scene: SimScene, len: number) => simSoundCues(scene, len).filter((c) => c.kind !== 'murmur');
    for (const c of own(MOMENT_SCENES.screamer[2], 3.4)) expect(cues.some((x) => x.kind === c.kind && Math.abs(x.t - (c.t + 2.6)) < 1e-6), c.kind).toBe(true);
  }, 60_000);

  it('in the matchday look, plays an animation over the whole frame (no sticker), and pops only for pictures', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fill-'));
    await mkdir(path.join(dir, 'a'));
    const picture = path.join(dir, 'a', 'pic.png');
    await writeFile(picture, await sharp({ create: { width: 270, height: 480, channels: 3, background: '#336699' } }).png().toBuffer());
    const scenes = [
      { imagePath: '', voicePath: null, voiceDurationMs: null, durationMs: 2000, motion: 'still', transition: 'fade', caption: '' },
      { imagePath: picture, voicePath: null, voiceDurationMs: null, durationMs: 2000, motion: 'still', transition: 'cut', caption: '' },
    ];
    const sims = [{ moment: 'buna_watch' as const, beat: 0 as const, camera: 'match' as const }, null];
    await prepareScenes({ scenes, sims, matchday: true, brand, width: 270, height: 480, dir: path.join(dir, 'a'), seed: 's' });
    expect(scenes[0]).toMatchObject({ kind: 'clip' });
    expect(scenes[1]).toMatchObject({ kind: 'sticker' });
    const size = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', scenes[0]!.imagePath]).toString().trim();
    expect(size).toBe('270,480');
    const pops = videoSoundCues(scenes, sims, true).cues.filter((c) => c.kind === 'pop');
    expect(pops).toHaveLength(1);
    expect(pops[0]!.t).toBeGreaterThan(1.9); // the picture's sticker, in scene 2
  }, 60_000);
});
