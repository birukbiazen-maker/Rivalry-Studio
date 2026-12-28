import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type DashboardDto, defaultVideoSettings, type FinishedVideoDto, type PostingDto, recipeOf, type TimelineClip, videoSettingsSchema } from '@sceneai/shared';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { env } from '../src/config/env';
import { ProviderError, TEXT_PROVIDER, type TextProvider } from '../src/modules/ai/types';
import { MediaService } from '../src/modules/media/media.service';
import { MaintenanceProcessor } from '../src/modules/render/maintenance.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { ffmpeg } from './footage';
import { agent, type Agent, bootApp, fan, grant, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;
let youtube: Server;
/** What the stand-in for YouTube's Data API answers, and what it was asked. */
let counts: Record<string, object> = {};
let asked: string[] = [];
let quota = true;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-posting-test-'));
  // Red for four seconds, then blue.
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0xc02020:s=640x360:r=25:d=4', '-f', 'lavfi', '-i', 'color=c=0x2030c0:s=640x360:r=25:d=4', '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${dir}/colours.mp4`]);
  youtube = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    asked.push(`${url.pathname} ${url.searchParams.get('part')} ${url.searchParams.get('id')}`);
    if (!quota) return void res.writeHead(403).end('{}');
    const items = (url.searchParams.get('id') ?? '').split(',').flatMap((id) => (counts[id] ? [{ id, statistics: counts[id] }] : []));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ items }));
  });
  await new Promise<void>((r) => youtube.listen(0, '127.0.0.1', r));
}, 60_000);
afterAll(async () => {
  youtube.close();
  rmSync(dir, { recursive: true, force: true });
  await worker.close();
  await shutdown(app);
});
beforeEach(() => {
  counts = {};
  asked = [];
  quota = true;
  Object.assign(env, { YOUTUBE_API_URL: `http://127.0.0.1:${(youtube.address() as AddressInfo).port}/v3`, YOUTUBE_API_KEY: undefined });
});
afterEach(() => vi.restoreAllMocks());

const posting = async (a: Agent, id: string) => (await a.get(`/api/posting/${id}`).expect(200)).body as PostingDto;
const dashboard = async (a: Agent) => (await a.get('/api/posting/dashboard').expect(200)).body as DashboardDto;
const history = async (a: Agent, cursor?: string) => (await a.get(`/api/posting/history${cursor ? `?cursor=${cursor}` : ''}`).expect(200)).body as { items: FinishedVideoDto[]; nextCursor: string | null };
const write = (a: Agent, id: string, key: string = randomUUID()) => a.post(`/api/posting/${id}/write`).set('Idempotency-Key', key);
const textsUsed = async (userId: string) => (await prisma.usageCounter.findFirst({ where: { userId, metric: 'text_generation' } }))?.count ?? 0;

const clip = (sourceId: string, fromMs: number, more: Partial<TimelineClip> = {}) => ({ sourceId, momentId: null, fromMs, durationMs: 2000, caption: 'LOOK AT THIS NOW', transition: 'cut', speed: 1, effect: 'none', sound: 'none', role: 'build', volume: 1, fit: 'fill', ...more });

/** A mashup of the red and blue video, with what it takes to render it. */
async function mashup(o: { aspectRatio?: string; clips?: (s: string) => object[]; choices?: object; user?: { a: Agent; id: string } } = {}) {
  const f = o.user ?? (await fan(app, prisma));
  if (!o.user) await grant(prisma, f.id, 200);
  const id = (await f.a.post('/api/mashups', { language: 'en', aspectRatio: o.aspectRatio ?? '9:16' }).expect(201)).body.id as string;
  const video = await worker.get(MediaService).putFile({ ownerId: f.id, kind: 'VIDEO', source: 'UPLOAD', file: `${dir}/colours.mp4`, mime: 'video/mp4', width: 640, height: 360, durationMs: 8000 });
  const source = await prisma.videoSource.create({ data: { projectId: id, type: 'UPLOAD', status: 'READY', order: 0, title: 'Colours', durationMs: 8000, width: 640, height: 360, hasSound: false, rightsAt: new Date(), videoAssetId: video.id } });
  if (o.choices) await f.a.patch(`/api/mashups/${id}`, { choices: o.choices }).expect(200);
  const m = (await f.a.get(`/api/mashups/${id}`).expect(200)).body;
  const clips = o.clips?.(source.id) ?? [clip(source.id, 500), clip(source.id, 5000, { role: 'punchline' })];
  const saved = await f.a.put(`/api/mashups/${id}/timeline`, { version: m.timelineVersion, clips });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  return { a: f.a, userId: f.id, id, sourceId: source.id };
}
async function render(a: Agent, id: string): Promise<string> {
  const res = await a.post(`/api/mashups/${id}/render`).set('Idempotency-Key', randomUUID());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await worker.get(RenderProcessor).process(res.body.id, 2, 2);
  expect(await prisma.renderJob.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({ status: 'SUCCEEDED' });
  return res.body.id;
}
const finished = async (o: Parameters<typeof mashup>[0] = {}) => {
  const m = await mashup(o);
  return { ...m, renderId: await render(m.a, m.id) };
};
/** A video that counts as finished, without making one. */
async function made(userId: string, o: { finishedAt?: Date; tookMs?: number; project?: object } = {}) {
  const at = o.finishedAt ?? new Date();
  const p = await prisma.contentProject.create({ data: { ownerId: userId, kind: 'VIDEO', status: 'RENDERED', title: 'A video', language: 'en', settings: videoSettingsSchema.parse(defaultVideoSettings('en')) as object, videoFormat: 'derby_roast', ...o.project } });
  const out = await worker.get(MediaService).put({ ownerId: userId, kind: 'VIDEO', source: 'RENDER', body: Buffer.from(randomUUID()), mime: 'video/mp4', width: 720, height: 1280, durationMs: 12_000 });
  await prisma.contentProject.update({ where: { id: p.id }, data: { outputAssetId: out.id } });
  const r = await prisma.renderJob.create({
    data: { userId, projectId: p.id, status: 'SUCCEEDED', idempotencyKey: randomUUID(), resolution: 720, outputAssetId: out.id, startedAt: new Date(at.getTime() - (o.tookMs ?? 5000)), finishedAt: at, snapshot: { settings: defaultVideoSettings('en') as object, scenes: [3000, 4000, 5000].map((durationMs, order) => ({ order, durationMs, caption: `Scene ${order}`, narration: '' })) } },
  });
  return { projectId: p.id, renderId: r.id, assetId: out.id };
}
const pixels = async (file: Buffer) => {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { info, at: (x: number, y: number) => [...data.subarray((Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 3).subarray(0, 3)] as [number, number, number], share: (is: (r: number, g: number, b: number) => boolean) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 3) if (is(data[i]!, data[i + 1]!, data[i + 2]!)) n++;
    return n / (data.length / 3);
  } };
};
const coverFile = async (id: string) => {
  const p = await prisma.contentProject.findUniqueOrThrow({ where: { id }, include: { coverImage: true } });
  return { asset: p.coverImage!, body: await worker.get(MediaService).read(p.coverImage!) };
};

/** An AI that answers with these, one after the other. */
function writer(...answers: (object | Error)[]) {
  const text = app.get<TextProvider>(TEXT_PROVIDER);
  const info = { ...text.info };
  Object.assign(text.info, { isDevelopment: false, name: 'stand-in', model: 'stand-in-1' });
  const spy = vi.spyOn(text, 'generate').mockImplementation(async (req) => {
    if (req.task !== 'posting') return { data: { action: 'allow', categories: [], reason: '' }, info: text.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 } } as never;
    const next = answers.shift()!;
    if (next instanceof Error) throw next;
    return { data: req.schema.parse(next), info: text.info, usage: { inputTokens: 100, outputTokens: 50, costMicrosUsd: 700 } } as never;
  });
  return { calls: () => spy.mock.calls.map(([r]) => r).filter((r) => r.task === 'posting'), done: () => Object.assign(text.info, info) };
}
const words = { titles: ['He looked so sure', 'Two seconds later…', 'Again, really?'], description: 'It was going so well. Who does this remind you of?', hashtags: ['#football', 'funny football'], headlines: ['So sure!', 'And then…'] };

describe('getting a video ready to post', () => {
  it('waits for the video, belongs to its maker and is not for guests', async () => {
    const m = await mashup();
    expect((await m.a.get(`/api/posting/${m.id}`).expect(409)).body.code).toBe('not_made_yet');
    const other = await fan(app, prisma);
    await other.a.get(`/api/posting/${m.id}`).expect(403);
    const guest = agent(app);
    await guest.post('/api/auth/guest', {}).expect((r) => expect(r.status).toBeLessThan(300));
    for (const url of [`/api/posting/${m.id}`, '/api/posting/dashboard', '/api/posting/history']) expect((await guest.get(url).expect(403)).body.code).toBe('signup_required');
    await agent(app).get('/api/posting/dashboard').expect(401);
  });

  it('has words at once, others when asked, and never replaces the creator’s own unasked', async () => {
    const { a, id, userId, renderId } = await finished({ choices: { format: 'fails' } });
    const first = await posting(a, id);
    expect(first).toMatchObject({ projectId: id, ai: { writes: false, used: 0 }, cover: null, uprightCredits: null, video: { renderId, resolution: 720, exports: [], project: { mashup: true, language: 'en' } } });
    expect(first.pack).toMatchObject({ by: 'rules', language: 'en', title: 'It starts badly and gets worse' });
    expect(first.video.file).toMatchObject({ width: 720, height: 1280, mime: 'video/mp4' });
    // The app's own words are free.
    const second = (await write(a, id).expect(200)).body as PostingDto;
    expect(second.pack.title).not.toBe(first.pack.title);
    expect(second.pack.by).toBe('rules');
    expect(await textsUsed(userId)).toBe(0);

    const mine = { title: 'My very own title', description: 'Watch <till> the end', hashtags: ['#Derby Day', 'derbyday', 'fun'] };
    const saved = (await a.put(`/api/posting/${id}`, mine).expect(200)).body as PostingDto;
    expect(saved.pack).toMatchObject({ by: 'you', title: mine.title, description: 'Watch till the end', hashtags: ['DerbyDay', 'fun'] });
    await prisma.contentProject.update({ where: { id }, data: { language: 'am' } });
    expect((await posting(a, id)).pack.title).toBe(mine.title);
    // Asked for others, they are in the video's language now.
    expect((await write(a, id).expect(200)).body.pack).toMatchObject({ by: 'rules', language: 'am' });
    await a.put(`/api/posting/${id}`, { ...mine, title: '' }).expect(400);
    expect((await a.put(`/api/posting/${id}`, { ...mine, title: 'I will kill you' }).expect(422)).body.code).toBe('moderation_blocked');
  });

  it('are written by an AI where there is one: from the video’s own words, for one of the day’s texts', async () => {
    const { a, id, userId } = await finished();
    const ai = writer({ ...words, titles: ['We won 5–0!', 'x'.repeat(200)] }, words);
    try {
      const key = randomUUID();
      const res = (await write(a, id, key).expect(200)).body as PostingDto;
      expect(res.pack).toEqual({ by: 'ai', language: 'en', title: words.titles[0], titles: words.titles, description: words.description, hashtags: ['football', 'funnyfootball'], headlines: words.headlines });
      expect(res.ai).toMatchObject({ writes: true, used: 1 });
      // The made-up score was sent back, with the reason.
      expect(ai.calls()).toHaveLength(2);
      expect(ai.calls()[0]!.prompt).toContain('LOOK AT THIS NOW');
      expect(ai.calls()[1]!.prompt).toContain('names a score nobody gave: 5–0');
      expect(await prisma.generationJob.findFirstOrThrow({ where: { projectId: id, type: 'POSTING' } })).toMatchObject({ status: 'SUCCEEDED', provider: 'stand-in', inputTokens: 200, costMicrosUsd: 1400 });
      // The same request again is not written, or counted, twice.
      expect((await write(a, id, key).expect(200)).body.pack.title).toBe(words.titles[0]);
      expect(ai.calls()).toHaveLength(2);
      expect(await textsUsed(userId)).toBe(1);
    } finally {
      ai.done();
    }
  });

  it('fall back to the app’s own, and give the text back, when an AI’s can’t be used or it fails', async () => {
    const { a, id, userId } = await finished();
    const ai = writer({ ...words, description: 'It ended 3-1' }, { ...words, description: 'It ended 3-1' }, new ProviderError('down', 'stand-in', false, 'The writer is taking a break. Try again in a minute.'));
    try {
      expect((await write(a, id).expect(200)).body.pack.by).toBe('rules');
      expect(await textsUsed(userId)).toBe(0);
      const before = (await posting(a, id)).pack;
      const key = randomUUID();
      const failed = await write(a, id, key).expect(503);
      expect(failed.body).toMatchObject({ code: 'generation_failed', message: 'The writer is taking a break. Try again in a minute.' });
      expect(await textsUsed(userId)).toBe(0);
      expect((await posting(a, id)).pack).toEqual(before);
    } finally {
      ai.done();
    }
  });
});

describe('a thumbnail', () => {
  it('is a clean picture of the footage with the headline on it; a new one replaces the old', async () => {
    const { a, id, renderId } = await finished();
    const { pictures } = await posting(a, id);
    // The punchline comes first: it is the blue half.
    expect(pictures[0]).toBeGreaterThan(2000);
    const plain = (await a.post(`/api/posting/${id}/cover`, { renderId, atMs: 1000, headline: '', look: 'shout', place: 'top' }).expect(200)).body as PostingDto;
    expect(plain.cover).toMatchObject({ headline: '', atMs: 1000, renderId, file: { width: 1080, height: 1920, mime: 'image/jpeg' } });
    const first = await coverFile(id);
    const red = await pixels(first.body);
    // Red to the edges: the caption that is burnt into the video there is not on it.
    expect(red.share((r, g, b) => r > 150 && g < 80 && b < 80)).toBeGreaterThan(0.999);

    await a.post(`/api/posting/${id}/cover`, { renderId, atMs: pictures[0]!, headline: 'Again?!', look: 'label', place: 'top' }).expect(200);
    const second = await coverFile(id);
    const blue = await pixels(second.body);
    expect(blue.at(0.5, 0.9)[2]).toBeGreaterThan(150);
    expect(blue.at(0.5, 0.9)[0]).toBeLessThan(80);
    // The lime card with its words is in the upper part only.
    expect(blue.share((r, g, b) => r > 170 && g > 215 && b < 110)).toBeGreaterThan(0.03);
    expect(second.asset.bytes).toBeLessThan(2_000_000);
    const old = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: first.asset.id } });
    expect(old.deletedAt).not.toBeNull();
    await expect(worker.get(MediaService).read(old)).rejects.toThrow();

    // The history shows it too, until it is removed.
    expect((await history(a)).items[0]!.thumbnail!.id).toBe(second.asset.id);
    expect(((await a.delete(`/api/posting/${id}/cover`).expect(200)).body as PostingDto).cover).toBeNull();
    await a.delete(`/api/posting/${id}/cover`).expect(404);
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: second.asset.id } })).deletedAt).not.toBeNull();
  });

  it('comes from the finished video when the footage is gone, and goes with the project', async () => {
    const { a, id, sourceId, renderId } = await finished();
    await prisma.videoSource.delete({ where: { id: sourceId } });
    await a.post(`/api/posting/${id}/cover`, { renderId, atMs: 3000, headline: 'Oh no', look: 'shout', place: 'top' }).expect(200);
    const { asset, body } = await coverFile(id);
    expect((await pixels(body)).at(0.05, 0.6)[2]).toBeGreaterThan(130);
    await a.put(`/api/posting/${id}/link`, { renderId, url: 'https://www.tiktok.com/@me/video/7301234567890123456' }).expect(200);
    await a.delete(`/api/studio/projects/${id}`).expect(200);
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } })).deletedAt).not.toBeNull();
    // The words and the link of the post go, too.
    expect((await prisma.contentProject.findUniqueOrThrow({ where: { id } })).posting).toBeNull();
    expect(await prisma.videoExport.findMany({ where: { renderJobId: renderId } })).toMatchObject([{ target: 'tiktok', url: null }]);
  });

  it('is refused for a video that was made again, a headline that crosses the line, or nonsense', async () => {
    const { a, id, renderId } = await finished();
    const cover = { renderId, atMs: 500, headline: 'Again?!', look: 'shout', place: 'top' };
    expect((await a.post(`/api/posting/${id}/cover`, { ...cover, renderId: 'another' }).expect(409)).body.code).toBe('made_again');
    expect((await a.post(`/api/posting/${id}/cover`, { ...cover, headline: 'I will kill you' }).expect(422)).body.code).toBe('moderation_blocked');
    await a.post(`/api/posting/${id}/cover`, { ...cover, headline: 'x'.repeat(41) }).expect(400);
    await a.post(`/api/posting/${id}/cover`, { ...cover, atMs: -1 }).expect(400);
    // Later than the end is the last picture.
    expect(((await a.post(`/api/posting/${id}/cover`, { ...cover, atMs: 60_000 }).expect(200)).body as PostingDto).cover!.atMs).toBeLessThan(4000);
  });

  it('of a cartoon video is taken from the video itself', async () => {
    const f = await fan(app, prisma);
    const { projectId } = await made(f.id);
    const p = await posting(f.a, projectId);
    // The last scenes first; each inside its own scene.
    expect(p.pictures).toEqual([9750, 5200, 1650]);
    expect(p.pack.language).toBe('en');
  });
});

describe('where a video went', () => {
  it('is remembered per platform, with the post it became', async () => {
    const f = await fan(app, prisma);
    const { projectId: id, renderId } = await made(f.id);
    await f.a.post(`/api/posting/${id}/exports`, { renderId, to: 'tiktok' }).expect(200);
    const again = (await f.a.post(`/api/posting/${id}/exports`, { renderId, to: 'tiktok' }).expect(200)).body as FinishedVideoDto;
    expect(again.exports).toMatchObject([{ to: 'tiktok', times: 2, url: null, counts: null }]);
    await f.a.post(`/api/posting/${id}/exports`, { renderId, to: 'facebook' }).expect(400);

    const linked = (await f.a.put(`/api/posting/${id}/link`, { renderId, url: 'https://www.tiktok.com/@fan/video/7300000000000000000?x=1' }).expect(200)).body as FinishedVideoDto;
    expect(linked.exports).toMatchObject([{ to: 'tiktok', times: 2, url: 'https://www.tiktok.com/@fan/video/7300000000000000000' }]);
    expect((await f.a.put(`/api/posting/${id}/link`, { renderId, url: 'https://example.com/video/1' }).expect(422)).body.code).toBe('not_a_post_link');
    // Without a key nobody asks YouTube.
    const yt = (await f.a.put(`/api/posting/${id}/link`, { renderId, url: 'https://youtu.be/dQw4w9WgXcQ' }).expect(200)).body as FinishedVideoDto;
    expect(yt.exports.find((e) => e.to === 'youtube')).toMatchObject({ times: 0, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', counts: null });
    expect(asked).toEqual([]);

    const unlinked = (await f.a.post(`/api/posting/${id}/unlink`, { renderId, to: 'youtube' }).expect(200)).body as FinishedVideoDto;
    expect(unlinked.exports.map((e) => e.to)).toEqual(['tiktok']);
    expect(((await f.a.post(`/api/posting/${id}/unlink`, { renderId, to: 'tiktok' }).expect(200)).body as FinishedVideoDto).exports).toMatchObject([{ to: 'tiktok', times: 2, url: null }]);
  });

  it('is nobody else’s business, and a render belongs to its own project', async () => {
    const [f, other] = [await fan(app, prisma), await fan(app, prisma)];
    const [mine, second, theirs] = [await made(f.id), await made(f.id), await made(other.id)];
    for (const body of [{ renderId: mine.renderId, to: 'file' }]) await other.a.post(`/api/posting/${mine.projectId}/exports`, body).expect(403);
    await f.a.post(`/api/posting/${mine.projectId}/exports`, { renderId: second.renderId, to: 'file' }).expect(404);
    await f.a.post(`/api/posting/${mine.projectId}/exports`, { renderId: theirs.renderId, to: 'file' }).expect(404);
    expect((await history(other.a)).items.map((v) => v.renderId)).toEqual([theirs.renderId]);
    await other.a.get(`/api/posting/history?cursor=${mine.renderId}`).expect(404);
    await prisma.mediaAsset.update({ where: { id: mine.assetId }, data: { deletedAt: new Date() } });
    expect((await f.a.post(`/api/posting/${mine.projectId}/exports`, { renderId: mine.renderId, to: 'file' }).expect(409)).body.code).toBe('file_gone');
  });

  it('is listed newest first, page by page, without deleted projects', async () => {
    const f = await fan(app, prisma);
    const all = [];
    for (let i = 0; i < 14; i++) all.push(await made(f.id, { finishedAt: new Date(Date.now() - i * 60_000) }));
    await f.a.delete(`/api/studio/projects/${all[3]!.projectId}`).expect(200);
    const expected = all.filter((_, i) => i !== 3).map((x) => x.renderId);
    const first = await history(f.a);
    expect(first.items.map((v) => v.renderId)).toEqual(expected.slice(0, 12));
    const second = await history(f.a, first.nextCursor!);
    expect(second.items.map((v) => v.renderId)).toEqual(expected.slice(12));
    expect(second.nextCursor).toBeNull();
  });

  it('shows YouTube’s own counts: asked for at once, again after hours, and never kept a month', async () => {
    Object.assign(env, { YOUTUBE_API_KEY: 'test-key' });
    counts = { dQw4w9WgXcQ: { viewCount: '1204', likeCount: '88' } };
    const f = await fan(app, prisma);
    const { projectId: id, renderId } = await made(f.id);
    const linked = (await f.a.put(`/api/posting/${id}/link`, { renderId, url: 'https://youtube.com/shorts/dQw4w9WgXcQ' }).expect(200)).body as FinishedVideoDto;
    expect(linked.exports[0]!.counts).toMatchObject({ views: 1204, likes: 88, comments: null });
    expect(asked).toEqual(['/v3/videos statistics dQw4w9WgXcQ']);
    await history(f.a);
    expect(asked).toHaveLength(1);

    const row = { where: { userId: f.id } };
    const hoursAgo = (h: number) => prisma.videoExport.updateMany({ ...row, data: { countsAt: new Date(Date.now() - h * 3_600_000) } });
    await hoursAgo(7);
    counts = { dQw4w9WgXcQ: { viewCount: '2000', likeCount: '90', commentCount: '7' } };
    expect((await history(f.a)).items[0]!.exports[0]!.counts).toMatchObject({ views: 2000, likes: 90, comments: 7 });
    // No quota left: what is known stays, for now.
    quota = false;
    await hoursAgo(7);
    expect((await history(f.a)).items[0]!.exports[0]!.counts).toMatchObject({ views: 2000 });
    await hoursAgo(24 * 28);
    await worker.get(MaintenanceProcessor).process('guest-sweep');
    expect(await prisma.videoExport.findFirstOrThrow(row)).toMatchObject({ views: 2000 });
    await hoursAgo(24 * 29 + 1);
    await worker.get(MaintenanceProcessor).process('guest-sweep');
    expect(await prisma.videoExport.findFirstOrThrow(row)).toMatchObject({ views: null, likes: null, comments: null, countsAt: null, youtubeId: 'dQw4w9WgXcQ' });
    // Taken down on YouTube: nothing is claimed about it any more.
    quota = true;
    counts = {};
    expect((await history(f.a)).items[0]!.exports[0]!.counts).toBeNull();
  });
});

describe('the dashboard', () => {
  it('adds up what was made, what it took and what it was made with', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    const fresh = await dashboard(f.a);
    expect(fresh.months).toHaveLength(6);
    expect(fresh.months.at(-1)!.month).toBe(new Date().toISOString().slice(0, 7));
    expect(fresh).toMatchObject({ all: { videos: 0, videoMs: 0, renderMs: 0, exports: 0 }, templates: [], results: null, usage: { credits: 0, projects: { used: 0, limit: 12 }, byUse: [], analysed: { videos: 0, ms: 0 } } });

    const own = (await f.a.post('/api/mashup-formats', { name: 'My Sunday format', recipe: recipeOf('fails', 'en') }).expect(201)).body.id as string;
    const one = await finished({ user: f, choices: { format: `own:${own}` } });
    await made(f.id, { tookMs: 7000 });
    const { renderId, projectId } = await made(f.id, { tookMs: 9000 });
    const now = new Date();
    // The last day of the month before, and one too old for the chart.
    await made(f.id, { finishedAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 1), tookMs: 4000 });
    await made(f.id, { finishedAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 7, 5)), tookMs: 1000 });
    await f.a.post(`/api/posting/${projectId}/exports`, { renderId, to: 'file' }).expect(200);
    // A charge that was given back doesn't count.
    const source = await prisma.videoSource.findFirstOrThrow({ where: { projectId: one.id } });
    const job = await prisma.generationJob.create({ data: { userId: f.id, projectId: one.id, type: 'SOURCE_PREPARE', status: 'SUCCEEDED', idempotencyKey: randomUUID(), input: {}, finishedAt: now } });
    await prisma.videoSource.update({ where: { id: source.id }, data: { jobId: job.id } });
    const charge = (amount: number, more: object) => prisma.creditLedger.create({ data: { userId: f.id, amount, balanceAfter: 0, kind: 'CHARGE', description: 'x', idempotencyKey: randomUUID(), refType: 'generation', refId: job.id, ...more } });
    await charge(-4, {});
    const lost = await charge(-3, { refType: 'render', refId: 'gone' });
    await charge(3, { kind: 'REFUND', reversesId: lost.id });

    const d = await dashboard(f.a);
    const took = await prisma.renderJob.findUniqueOrThrow({ where: { id: one.renderId } });
    expect(d.all).toMatchObject({ videos: 5, exports: 1 });
    expect(d.all.renderMs).toBe(7000 + 9000 + 4000 + 1000 + (took.finishedAt!.getTime() - took.startedAt!.getTime()));
    expect(d.months.at(-1)).toMatchObject({ videos: 3, exports: 1, credits: 4 + took.creditsCharged });
    expect(d.months.at(-2)).toMatchObject({ videos: 1, videoMs: 12_000, renderMs: 4000, credits: 0 });
    expect(d.usage).toMatchObject({ credits: 4 + took.creditsCharged, projects: { used: 5 }, analysed: { videos: 1, ms: 8000 } });
    expect(d.usage.byUse).toEqual(expect.arrayContaining([{ use: 'analysis', credits: 4 }, { use: 'render', credits: took.creditsCharged }]));
    expect(d.usage.byUse).toHaveLength(2);
    expect(d.templates).toEqual([{ kind: 'video', key: 'derby_roast', name: null, count: 4 }, { kind: 'format', key: `own:${own}`, name: 'My Sunday format', count: 1 }]);
  });

  it('shows how each format went down to plans that include it, YouTube’s numbers as they are', async () => {
    Object.assign(env, { YOUTUBE_API_KEY: 'test-key' });
    counts = { aaaaaaaaaaa: { viewCount: '50' }, bbbbbbbbbbb: { viewCount: '900' } };
    const f = await fan(app, prisma);
    const videos = [await made(f.id, { project: { title: 'First' } }), await made(f.id, { project: { title: 'Second' } }), await made(f.id, { project: { videoFormat: 'fan_chant' } })];
    const post = (projectId: string, reactionCount: number, more: object = {}) => prisma.post.create({ data: { authorId: f.id, body: 'x', projectId, reactionCount, commentCount: 2, shareCount: 1, ...more } });
    await post(videos[0]!.projectId, 10);
    await post(videos[1]!.projectId, 5);
    await post(videos[2]!.projectId, 40, { deletedAt: new Date() });
    for (const [i, vid] of ['aaaaaaaaaaa', 'bbbbbbbbbbb'].entries()) await f.a.put(`/api/posting/${videos[i]!.projectId}/link`, { renderId: videos[i]!.renderId, url: `https://youtu.be/${vid}` }).expect(200);
    expect((await dashboard(f.a)).results).toBeNull();

    const plan = await prisma.plan.findFirstOrThrow({ where: { code: 'creator_pro' } });
    await prisma.subscription.updateMany({ where: { userId: f.id }, data: { planId: plan.id } });
    const { results } = await dashboard(f.a);
    expect(results).toEqual({ youtube: true, formats: [{ kind: 'video', key: 'derby_roast', name: null, posts: 2, reactions: 15, comments: 4, shares: 2, topOnYoutube: { title: 'Second', views: 900, url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb' } }] });
  });

  it('goes into the data a creator takes along, and leaves with their account', async () => {
    const f = await fan(app, prisma);
    const { projectId, renderId } = await made(f.id);
    await f.a.post(`/api/posting/${projectId}/exports`, { renderId, to: 'instagram' }).expect(200);
    const data = (await f.a.get('/api/me/export').expect(200)).body;
    expect((typeof data === 'string' ? JSON.parse(data) : data).videoExports).toMatchObject([{ videoId: projectId, target: 'instagram', times: 1, url: null }]);
    await f.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' }).expect(200);
    expect(await prisma.videoExport.count({ where: { userId: f.id } })).toBe(0);
  });
});
