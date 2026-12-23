import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { clipSecondsFor, LOOK_COLOURS } from '@rivalry/shared';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { ProviderError, VIDEO_CLIP_PROVIDER, type VideoClipProvider } from '../src/modules/ai/types';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { layout } from '../src/modules/render/renderer';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, grant, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = await mkdtemp(path.join(os.tmpdir(), 'ai-clips-'));
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});
afterEach(() => vi.restoreAllMocks());

type Fan = Awaited<ReturnType<typeof fan>>;
type Ref = { id: string; url: string; mime: string; durationMs: number | null } | null;
type SceneDto = { id: string; durationMs: number; transition: string; simulation: object | null; image: Ref; clip: Ref };

async function video(a: Fan['a']) {
  const res = await a
    .post('/api/video/projects', { idea: 'Our striker scores a screamer and the whole city dances', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `clips-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}
const scenesOf = async (a: Fan['a'], id: string) => (await a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[];
const credits = async (a: Fan['a']) => (await a.get('/api/me')).body.credits as number;
const clipCost = async () => (await prisma.creditCost.findUnique({ where: { action: 'scene_clip_second' } }))?.credits ?? 8;

/** Asks for a clip of a scene and runs the job in the worker. */
async function makeClip(f: Fan, id: string, sceneId: string) {
  const job = await f.a.post(`/api/video/projects/${id}/scenes/${sceneId}/regenerate`, { what: 'clip' }).set('Idempotency-Key', `clip-${sceneId}-${Math.random().toString(36).slice(2)}`);
  expect(job.status, JSON.stringify(job.body)).toBe(201);
  await worker.get(MediaProcessor).process(job.body.id, 1, 3);
  return (await f.a.get(`/api/jobs/${job.body.id}`)).body as { status: string; error: string | null; creditsCharged: number; provider?: string };
}

describe('AI video clips', () => {
  it('makes a clip of a scene for credits per second: the clip becomes its footage, a frame of it its picture', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 500);
    const id = await video(f.a);
    const project = (await f.a.get(`/api/video/projects/${id}`)).body;
    expect(project.aiClips).toEqual({ available: true, development: true, creditsPerSecond: await clipCost() });
    const scene = (project.scenes as SceneDto[])[1]!;
    const seconds = clipSecondsFor(scene.durationMs);
    const before = await credits(f.a);

    const job = await makeClip(f, id, scene.id);
    expect(job.status).toBe('SUCCEEDED');
    expect(job.creditsCharged).toBe(seconds * (await clipCost()));
    expect(await credits(f.a)).toBe(before - seconds * (await clipCost()));

    const after = (await scenesOf(f.a, id)).find((s) => s.id === scene.id)!;
    expect(after.simulation).toBeNull();
    expect(after.clip).toMatchObject({ mime: 'video/mp4', durationMs: seconds * 1000 });
    const clipRow = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: after.clip!.id } });
    expect(clipRow).toMatchObject({ kind: 'VIDEO', source: 'GENERATED', provider: 'dev-video-stand-in' });
    // The stand-in really is a clip of that length.
    const file = path.join(dir, 'clip.mp4');
    await worker.get(MediaService).downloadTo(clipRow, file);
    expect(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString())).toBeCloseTo(seconds, 0);
    // Its picture is a frame of the clip, at the video's frame size.
    const poster = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: after.image!.id } });
    expect(poster).toMatchObject({ kind: 'IMAGE', mime: 'image/png', width: 1080, height: 1920, provider: 'dev-video-stand-in' });
  }, 120_000);

  it('starts from the scene’s own generated picture, never from a fan’s upload', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 500);
    const id = await video(f.a);
    const clips = worker.get<VideoClipProvider>(VIDEO_CLIP_PROVIDER, { strict: false });
    const spy = vi.spyOn(clips, 'generate');
    const animated = (await scenesOf(f.a, id)).find((s) => s.simulation && s.image)!;
    await makeClip(f, id, animated.id);
    expect(spy.mock.calls[0]![0].startImage).toBeInstanceOf(Buffer); // the animation's poster

    // A fan's own picture is never sent to the video service.
    const upload = (await f.a.raw.post('/api/media/upload?purpose=scene').set('X-Requested-With', 'rivalry').attach('file', await sharp({ create: { width: 400, height: 700, channels: 3, background: '#E6007E' } }).png().toBuffer(), 'me.png').expect(201)).body;
    const other = (await scenesOf(f.a, id)).find((s) => s.id !== animated.id)!;
    await f.a.patch(`/api/video/projects/${id}/scenes/${other.id}`, { imageAssetId: upload.id }).expect(200);
    await makeClip(f, id, other.id);
    expect(spy.mock.calls[1]![0].startImage).toBeUndefined();
    expect(spy.mock.calls[1]![0]).toMatchObject({ seconds: clipSecondsFor(other.durationMs), width: 1080, height: 1920 });
  }, 120_000);

  it('keeps the clip when the scene is duplicated, and drops it for a redraw or the fan’s own picture', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 500);
    const id = await video(f.a);
    const [a, b] = await scenesOf(f.a, id);
    await makeClip(f, id, a!.id);
    await makeClip(f, id, b!.id);
    const clipA = (await scenesOf(f.a, id))[0]!.clip!.id;

    await f.a.post(`/api/video/projects/${id}/scenes/${a!.id}/duplicate`).expect(201);
    expect((await scenesOf(f.a, id))[1]!.clip?.id).toBe(clipA);

    await f.a.post(`/api/video/projects/${id}/scenes/${a!.id}/animate`, {}).expect(201);
    const redrawn = (await scenesOf(f.a, id)).find((s) => s.id === a!.id)!;
    expect(redrawn.clip).toBeNull();
    expect(redrawn.simulation).not.toBeNull();

    const upload = (await f.a.raw.post('/api/media/upload?purpose=scene').set('X-Requested-With', 'rivalry').attach('file', await sharp({ create: { width: 400, height: 700, channels: 3, background: '#00AAFF' } }).png().toBuffer(), 'p.png').expect(201)).body;
    await f.a.patch(`/api/video/projects/${id}/scenes/${b!.id}`, { imageAssetId: upload.id }).expect(200);
    expect((await scenesOf(f.a, id)).find((s) => s.id === b!.id)!.clip).toBeNull();
  }, 180_000);

  it('refunds the credits and leaves the scene as it was when the service fails', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 500);
    const id = await video(f.a);
    const scene = (await scenesOf(f.a, id))[0]!;
    vi.spyOn(worker.get<VideoClipProvider>(VIDEO_CLIP_PROVIDER, { strict: false }), 'generate').mockRejectedValue(
      new ProviderError('openai video failed: moderation_blocked', 'openai-video', false, 'The AI video service declined this scene. Try different words.'),
    );
    const before = await credits(f.a);
    const job = await makeClip(f, id, scene.id);
    expect(job.status).toBe('FAILED');
    expect(job.error).toBe('The AI video service declined this scene. Try different words.');
    expect(await credits(f.a)).toBe(before);
    const after = (await scenesOf(f.a, id)).find((s) => s.id === scene.id)!;
    expect(after.clip).toBeNull();
    expect(after.image?.id).toBe(scene.image?.id);
  }, 120_000);

  it('refuses a clip when no AI video service is set up, and says so to the editor', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 500);
    const id = await video(f.a);
    const clips = app.get<VideoClipProvider>(VIDEO_CLIP_PROVIDER, { strict: false });
    Object.defineProperty(clips, 'available', { value: false, configurable: true });
    try {
      expect((await f.a.get(`/api/video/projects/${id}`)).body.aiClips).toMatchObject({ available: false, development: false });
      const before = await credits(f.a);
      const res = await f.a.post(`/api/video/projects/${id}/scenes/${(await scenesOf(f.a, id))[0]!.id}/regenerate`, { what: 'clip' }).set('Idempotency-Key', `clip-off-${id}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('clips_unavailable');
      expect(await credits(f.a)).toBe(before);
    } finally {
      Object.defineProperty(clips, 'available', { value: true, configurable: true });
    }
  }, 120_000);

  it('plays the clip full-frame in the render, for the scene’s length, with the AI VIDEO badge', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 500);
    const id = await video(f.a);
    const scene = (await scenesOf(f.a, id))[1]!;
    await makeClip(f, id, scene.id);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-clip-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    const job = (await f.a.get(`/api/jobs/${r.body.id}`)).body;
    expect(job.status).toBe('SUCCEEDED');
    const out = path.join(dir, 'video.mp4');
    await worker.get(MediaService).downloadTo(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: job.output.id } }), out);

    const scenes = await scenesOf(f.a, id);
    const { entries } = layout(scenes.map((s) => ({ durationMs: s.durationMs, transition: s.transition })));
    const k = scenes.findIndex((s) => s.id === scene.id);
    const seconds = clipSecondsFor(scenes[k]!.durationMs);
    const frameAt = (ms: number, w = 108, h = 192) => execFileSync('ffmpeg', ['-v', 'error', '-ss', (ms / 1000).toFixed(3), '-i', out, '-frames:v', '1', '-vf', `scale=${w}:${h}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 32 * 1024 * 1024 });
    const poster = await sharp(await worker.get(MediaService).read(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: scenes[k]!.image!.id } }))).resize(108, 192).removeAlpha().raw().toBuffer();
    const diff = (a: Buffer, b: Buffer) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / a.length;
    // The poster is the clip's frame a third of the way in: the render shows that frame then,
    // full-frame (no sticker), and something else in the other scenes.
    const inClip = diff(frameAt(entries[k]!.startMs + (seconds / 3) * 1000), poster);
    const elsewhere = diff(frameAt(entries[k === 0 ? 2 : 0]!.startMs + 1000), poster);
    expect(inClip).toBeLessThan(elsewhere / 2);
    // The AI VIDEO badge: ink in the frame's bottom-left, above the ticker (matchday look), at
    // the frame's own size. Sampled in the badge's rounded end, left of its text.
    const [W, H] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out]).toString().trim().split(',').map(Number) as [number, number];
    const S = Math.min(W, H);
    const u = S / 1000;
    const top = H - Math.round(80 * (S / 1080)) - S; // the badge's 1000-unit box
    const full = frameAt(entries[k]!.startMs + 1000, W, H);
    const ink = LOOK_COLOURS.ink.match(/[0-9A-F]{2}/gi)!.map((h) => parseInt(h, 16));
    let inky = 0;
    let n = 0;
    for (let y = Math.round(top + 936 * u); y < top + 960 * u; y++)
      for (let x = Math.round(36 * u); x < 58 * u; x++, n++) if ([0, 1, 2].every((c) => Math.abs(full[(y * W + x) * 3 + c]! - ink[c]!) < 28)) inky++;
    expect(inky / n).toBeGreaterThan(0.9);
  }, 240_000);
});
