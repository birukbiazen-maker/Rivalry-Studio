import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaService } from '../src/modules/media/media.service';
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

async function storyboard(a: Awaited<ReturnType<typeof fan>>['a'], lang: 'en' | 'am', seconds = 15) {
  const res = await a
    .post('/api/video/projects', {
      idea: 'Our fans sip buna calmly while the rivals draw up a ridiculous derby plan',
      format: 'derby_roast',
      durationSec: seconds,
      language: lang,
      humorStyle: 'savage_friendly',
      aspectRatio: '9:16',
      clubId: await clubId(prisma, 'saint-george'),
      rivalClubId: await clubId(prisma, 'ethiopian-coffee'),
      fixtureId: null,
    })
    .set('Idempotency-Key', `video-${lang}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}

describe('video studio', () => {
  it('charges for the storyboard once and writes editable scenes', async () => {
    const f = await fan(app, prisma);
    const before = (await f.a.get('/api/me')).body.credits;
    const id = await storyboard(f.a, 'en');
    const p = await f.a.get(`/api/video/projects/${id}`);
    expect(p.body.status).toBe('READY');
    expect(p.body.scenes).toHaveLength(3); // an opening, the action, and the two fans talking about it
    const total = p.body.scenes.reduce((s: number, x: { durationMs: number }) => s + x.durationMs, 0);
    expect(Math.abs(total - 15000 - 2 * 400)).toBeLessThan(500);
    expect((await f.a.get('/api/me')).body.credits).toBe(before - 2);
  });

  it('refuses lengths beyond the plan', async () => {
    const f = await fan(app, prisma);
    const res = await f.a.post('/api/video/projects', { idea: 'A sixty second epic about derby day', format: 'funny_story', durationSec: 60, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('plan_limit');
  });

  it('edits scenes: narration change invalidates voiceover, reorder, add and delete guards', async () => {
    const f = await fan(app, prisma);
    const id = await storyboard(f.a, 'en');
    const { scenes } = (await f.a.get(`/api/video/projects/${id}`)).body;
    await prisma.contentScene.update({ where: { id: scenes[0].id }, data: { voiceAssetId: null } });
    const upd = await f.a.patch(`/api/video/projects/${id}/scenes/${scenes[0].id}`, { narration: 'Fresh line', caption: 'FRESH', durationMs: 4000 });
    expect(upd.status).toBe(200);
    expect(upd.body.scenes[0]).toMatchObject({ narration: 'Fresh line', caption: 'FRESH', durationMs: 4000, voiceAssetId: null });
    const reversed = [...scenes].reverse().map((s: { id: string }) => s.id);
    const re = await f.a.post(`/api/video/projects/${id}/scenes/reorder`, { sceneIds: reversed });
    expect(re.body.scenes.map((s: { id: string }) => s.id)).toEqual(reversed);
    const added = await f.a.post(`/api/video/projects/${id}/scenes`, { afterSceneId: reversed[0] });
    expect(added.body.scenes).toHaveLength(4);
    for (const s of added.body.scenes.slice(0, 2)) await f.a.delete(`/api/video/projects/${id}/scenes/${s.id}`).expect(200);
    const last = (await f.a.get(`/api/video/projects/${id}`)).body.scenes;
    expect(last).toHaveLength(2);
    expect((await f.a.delete(`/api/video/projects/${id}/scenes/${last[0].id}`)).status).toBe(400);
  });

  it('renders a real MP4 with FFmpeg (Amharic captions) and refunds nothing on success', async () => {
    const f = await fan(app, prisma, { club: 'saint-george', rival: 'ethiopian-coffee', language: 'am' });
    await grant(prisma, f.id, 50);
    const id = await storyboard(f.a, 'am');
    const est = (await f.a.get(`/api/video/projects/${id}/estimate`)).body;
    // Three scenes: the one on the pitch and the fans' reaction at the end are animated (their
    // posters are drawn for free), so one picture to make.
    const board = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as { simulation: { moment: string; beat: number } | null; image: unknown; durationMs: number }[];
    expect(board.filter((s) => s.simulation)).toHaveLength(2);
    expect(board.find((s) => s.simulation)).toMatchObject({ simulation: { beat: 1 }, image: expect.anything() });
    expect(board.find((s) => s.simulation)!.durationMs).toBeGreaterThanOrEqual(2600);
    expect(board.at(-1)).toMatchObject({ simulation: { moment: expect.stringMatching(/^(buna_watch|sofa_scream|pundit_desk|terrace_drums|minibus_ride|street_party)$/), beat: 0 }, image: expect.anything() });
    expect(board.at(-1)!.durationMs).toBeGreaterThanOrEqual(3400);
    expect(board[0]!.simulation).toBeNull();
    expect(est.missingImages).toBe(1);
    const before = (await f.a.get('/api/me')).body.credits;
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-${id}`);
    expect(r.status).toBe(201);
    // Same key = same job, no double charge.
    const again = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-${id}`);
    expect(again.body.id).toBe(r.body.id);
    expect((await f.a.get('/api/me')).body.credits).toBe(before - est.totalCredits);

    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    const job = (await f.a.get(`/api/jobs/${r.body.id}`)).body;
    expect(job.status).toBe('SUCCEEDED');
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: job.output.id } });
    const media = worker.get(MediaService);
    const file = `/tmp/sceneai-test-${asset.id}.mp4`;
    await media.downloadTo(asset, file);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height', '-of', 'json', file]).toString());
    expect(probe.streams.map((s: { codec_name: string }) => s.codec_name).sort()).toEqual(['aac', 'h264']);
    expect(probe.streams.find((s: { width?: number }) => s.width)).toMatchObject({ width: 720, height: 1280 });
    expect(Number(probe.format.duration)).toBeGreaterThan(14);
    expect(Number(probe.format.duration)).toBeLessThan(18);
    const project = (await f.a.get(`/api/video/projects/${id}`)).body;
    expect(project.status).toBe('RENDERED');
    expect((await f.a.get('/api/me')).body.credits).toBe(before - est.totalCredits);
  }, 180_000);

  it('cancels a queued render and refunds the credits', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await storyboard(f.a, 'en');
    const before = (await f.a.get('/api/me')).body.credits;
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-cancel-${id}`);
    await f.a.post(`/api/jobs/${r.body.id}/cancel`).expect(200);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    expect((await f.a.get(`/api/jobs/${r.body.id}`)).body.status).toBe('CANCELLED');
    expect((await f.a.get('/api/me')).body.credits).toBe(before);
  });

  it('refunds when generation fails permanently', async () => {
    const f = await fan(app, prisma);
    const id = await storyboard(f.a, 'en');
    const scene = (await f.a.get(`/api/video/projects/${id}`)).body.scenes[0];
    const before = (await f.a.get('/api/me')).body.credits;
    const job = await f.a.post(`/api/video/projects/${id}/scenes/${scene.id}/regenerate`, { what: 'image' }).set('Idempotency-Key', `regen-${scene.id}`);
    expect((await f.a.get('/api/me')).body.credits).toBe(before - 3);
    await prisma.contentScene.delete({ where: { id: scene.id } }); // makes the job unrecoverable
    await worker.get(MediaProcessor).process(job.body.id, 3, 3);
    expect((await f.a.get(`/api/jobs/${job.body.id}`)).body.status).toBe('FAILED');
    expect((await f.a.get('/api/me')).body.credits).toBe(before);
  });
});
