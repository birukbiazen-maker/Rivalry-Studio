import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, grant, shutdown } from './helpers';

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
type SceneDto = { id: string; simulation: { moment: string; beat: number } | null; image: { id: string } | null; voiceAssetId: string | null; durationMs: number };

async function video(a: Fan['a']) {
  const res = await a
    .post('/api/video/projects', { idea: 'Our fans sing all the way home after the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `visuals-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}

describe('scene visuals', () => {
  it('animates every scene without a picture by default, and charges only for the voice-overs', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    const before = (await f.a.get(`/api/video/projects/${id}`)).body;
    expect(before.settings.visuals).toBe('animated');
    const missing = (before.scenes as SceneDto[]).filter((s) => !s.image);
    expect(missing.length).toBeGreaterThan(0);
    const est = (await f.a.get(`/api/video/projects/${id}/estimate`)).body;
    const voiceCost = (await prisma.creditCost.findUnique({ where: { action: 'scene_voiceover' } }))?.credits ?? 1;
    expect(est.assetCredits).toBe(est.missingVoices * voiceCost); // visuals are free
    const credits = (await f.a.get('/api/me')).body.credits;

    const job = await f.a.post(`/api/video/projects/${id}/assets`).set('Idempotency-Key', `assets-${id}`).expect(201);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits - est.assetCredits);
    await worker.get(MediaProcessor).process(job.body.id, 1, 3);
    expect((await f.a.get(`/api/jobs/${job.body.id}`)).body.status).toBe('SUCCEEDED');

    const after = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[];
    // Every scene is animated now; each new one's picture is its animation's poster.
    expect(after.every((s) => s.simulation && s.image)).toBe(true);
    for (const s of missing) {
      const scene = after.find((x) => x.id === s.id)!;
      const poster = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: scene.image!.id } });
      expect(poster.provider).toBe('moment-illustrator');
    }
    // Voice-overs were made as before.
    expect(after.every((s) => s.voiceAssetId)).toBe(true);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits - est.assetCredits);
  });

  it('still makes AI pictures, for credits, when the fan chooses them', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    await f.a.patch(`/api/video/projects/${id}`, { settings: { visuals: 'pictures', voiceEnabled: false } }).expect(200);
    const missing = ((await f.a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[]).filter((s) => !s.image);
    const est = (await f.a.get(`/api/video/projects/${id}/estimate`)).body;
    const imageCost = (await prisma.creditCost.findUnique({ where: { action: 'scene_image' } }))?.credits ?? 3;
    expect(est.assetCredits).toBe(missing.length * imageCost);
    const credits = (await f.a.get('/api/me')).body.credits;
    const job = await f.a.post(`/api/video/projects/${id}/assets`).set('Idempotency-Key', `assets-pics-${id}`).expect(201);
    await worker.get(MediaProcessor).process(job.body.id, 1, 3);
    const after = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[];
    for (const s of missing) {
      const scene = after.find((x) => x.id === s.id)!;
      expect(scene.simulation).toBeNull(); // a picture scene
      expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: scene.image!.id } })).provider).not.toBe('moment-illustrator');
    }
    expect((await f.a.get('/api/me')).body.credits).toBe(credits - est.assetCredits);
  });

  it('animates what is still missing when the video renders, and keeps a lengthened scene long', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    const missing = ((await f.a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[]).filter((s) => !s.image);
    // A short scene: animating it lengthens it, and its voice-over must not shorten it again.
    // (A one-word line: its voice-over alone would fit the old 1.5 s.)
    await f.a.patch(`/api/video/projects/${id}/scenes/${missing[0]!.id}`, { durationMs: 1500, narration: 'Yes.' }).expect(200);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-visuals-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    expect((await f.a.get(`/api/jobs/${r.body.id}`)).body.status).toBe('SUCCEEDED');
    const after = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[];
    expect(after.every((s) => s.simulation)).toBe(true);
    expect(after.find((s) => s.id === missing[0]!.id)!.durationMs).toBeGreaterThanOrEqual(2600);
  }, 180_000);
});
