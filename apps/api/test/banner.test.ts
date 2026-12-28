import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { defaultVideoSettings, FAN_SCENE_SCRIPTS, FAN_SCENES, lookBrand, MOMENT_SCENES, PITCH_MOMENTS, simFrameSvg } from '@sceneai/shared';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { svgToPng } from '../src/modules/media/raster';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { prepareScenes } from '../src/modules/render/prepare';
import { render } from '../src/modules/render/renderer';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

type Fan = Awaited<ReturnType<typeof fan>>;
const MAGENTA = { r: 255, g: 0, b: 255 };
/** A solid magenta picture (optionally with transparency), easy to find in a frame. */
const picture = (w: number, h: number, alpha = false) => sharp({ create: { width: w, height: h, channels: alpha ? 4 : 3, background: alpha ? { ...MAGENTA, alpha: 0.6 } : MAGENTA } }).png().toBuffer();
/** How many pixels of an image are (close to) magenta. */
async function magenta(image: Buffer) {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (data[i]! > 200 && data[i + 1]! < 70 && data[i + 2]! > 200) n++;
  return n;
}
const sendBanner = (a: Fan['a'], body: Buffer, name = 'banner.png') => a.raw.post('/api/media/upload?purpose=banner').set('X-Requested-With', 'sceneai').attach('file', body, name);

async function video(a: Fan['a']) {
  const res = await a
    .post('/api/video/projects', { idea: 'Our fans unveil a giant banner before the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `banner-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}

describe('the fan’s banner', () => {
  it('says so when a picture is broken, cut off or enormous, or isn’t one', async () => {
    const f = await fan(app, prisma);
    const whole = await picture(300, 200);
    const huge = Buffer.from(whole);
    huge.writeUInt32BE(30_000, 16);
    huge.writeUInt32BE(30_000, 20);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><image href="file:///etc/passwd"/></svg>');
    for (const [name, body] of Object.entries({ cut: whole.subarray(0, 60), huge, svg, text: Buffer.from('hello') }))
      for (const purpose of ['banner', 'scene', 'avatar']) {
        const res = await f.a.raw.post(`/api/media/upload?purpose=${purpose}`).set('X-Requested-With', 'sceneai').attach('file', body, 'p.png');
        expect([name, purpose, res.status]).toEqual([name, purpose, 400]);
      }
    expect(await prisma.mediaAsset.count({ where: { ownerId: f.id } })).toBe(0);
  });

  it('stores an upload as a picture the frames can draw: JPEG, or PNG when it has transparency, at most 1024 px', async () => {
    const f = await fan(app, prisma);
    const opaque = (await sendBanner(f.a, await picture(3000, 1000)).expect(201)).body;
    expect(opaque).toMatchObject({ mime: 'image/jpeg', width: 1024, height: 341 });
    const clear = (await sendBanner(f.a, await picture(400, 200, true)).expect(201)).body;
    expect(clear).toMatchObject({ mime: 'image/png', width: 400, height: 200 });
    expect((await sendBanner(f.a, Buffer.from('not a picture'), 'x.png')).status).toBe(400);
  });

  it('is set in the video’s settings (only the fan’s own banner upload), shown in the editor, and taken off', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const banner = (await sendBanner(f.a, await picture(600, 300)).expect(201)).body;
    const set = (await f.a.patch(`/api/video/projects/${id}`, { settings: { bannerAssetId: banner.id } }).expect(200)).body;
    expect(set.settings.bannerAssetId).toBe(banner.id);
    expect(set.banner).toMatchObject({ id: banner.id, mime: 'image/jpeg' });
    // A scene picture (WebP, which the frames can't draw) or someone else's banner is refused.
    const scenePic = (await f.a.raw.post('/api/media/upload?purpose=scene').set('X-Requested-With', 'sceneai').attach('file', await picture(200, 200), 'p.png').expect(201)).body;
    expect((await f.a.patch(`/api/video/projects/${id}`, { settings: { bannerAssetId: scenePic.id } })).status).toBe(400);
    const other = await fan(app, prisma);
    const theirs = (await sendBanner(other.a, await picture(300, 100)).expect(201)).body;
    expect((await f.a.patch(`/api/video/projects/${id}`, { settings: { bannerAssetId: theirs.id } })).status).toBe(403);
    // Other settings leave it alone; null takes it off.
    expect((await f.a.patch(`/api/video/projects/${id}`, { settings: { heroNumber: 9 } }).expect(200)).body.settings.bannerAssetId).toBe(banner.id);
    const off = (await f.a.patch(`/api/video/projects/${id}`, { settings: { bannerAssetId: null } }).expect(200)).body;
    expect(off).toMatchObject({ banner: null, settings: { bannerAssetId: null } });
  });

  it('hangs in new animated scenes’ pictures (posters)', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const banner = (await sendBanner(f.a, await picture(600, 300)).expect(201)).body;
    await f.a.patch(`/api/video/projects/${id}`, { settings: { bannerAssetId: banner.id } }).expect(200);
    const scenes = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'buna_watch', afterSceneId: null }).expect(201)).body.scenes as { image: { id: string } }[];
    const poster = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: scenes.at(-1)!.image.id } });
    expect(await magenta(await worker.get(MediaService).read(poster))).toBeGreaterThan(5000);
  });

  it('is in the rendered video, and every scene draws with it at every camera', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'banner-'));
    const brand = lookBrand(null, null, 'en');
    const banner = `data:image/jpeg;base64,${(await sharp(await picture(640, 360)).jpeg().toBuffer()).toString('base64')}`;
    const frameAt = async (name: string, withBanner: boolean) => {
      const sub = path.join(dir, name);
      await mkdir(sub);
      const scenes = [{ imagePath: '', voicePath: null, voiceDurationMs: null, durationMs: 2000, motion: 'still', transition: 'fade', caption: '' }];
      const { soundTrack } = await prepareScenes({ scenes, sims: [{ moment: 'street_party', beat: 0, camera: 'match' }], matchday: false, brand, width: 270, height: 480, dir: sub, seed: 'b', look: { banner: withBanner ? { href: banner, aspect: 640 / 360 } : null } });
      const out = path.join(sub, 'out.mp4');
      const settings = { ...defaultVideoSettings('en'), look: 'classic' as const, musicTrack: 'none', voiceEnabled: false, captionsEnabled: false, watermark: false };
      await (await render({ scenes, settings, width: 270, height: 480, musicPath: null, soundTrack, workDir: sub, outPath: out, watermark: false }, () => undefined)).done;
      return execFileSync('ffmpeg', ['-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-f', 'image2', '-c:v', 'png', '-']);
    };
    expect(await magenta(await frameAt('with', true))).toBeGreaterThan(1500);
    expect(await magenta(await frameAt('without', false))).toBe(0);
    // The rasteriser draws the banner in every scene, at every frame shape and camera, without failing.
    for (const camera of ['match', 'close', 'wide'] as const)
      for (const [W, H] of [[270, 480], [480, 270]] as const) {
        for (const m of FAN_SCENES) await svgToPng(simFrameSvg(FAN_SCENE_SCRIPTS[m], 1.9, W, H, brand, 's', { banner: { href: banner, aspect: 640 / 360 }, camera }));
        for (const m of PITCH_MOMENTS) await svgToPng(simFrameSvg(MOMENT_SCENES[m][1], 1, W, H, brand, 's', { banner: { href: banner, aspect: 640 / 360 }, camera }));
      }
  }, 120_000);
});
