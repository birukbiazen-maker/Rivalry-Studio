import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { MashupDto, MashupSourceDto, TimelineClip } from '@sceneai/shared';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { env } from '../src/config/env';
import { TEXT_PROVIDER, type TextProvider, TRANSCRIBE_PROVIDER, type TranscribeProvider } from '../src/modules/ai/types';
import { OpenAITranscribeProvider } from '../src/modules/ai/transcribe/openai.provider';
import { getQueues } from '../src/modules/jobs/queues';
import { SourcesService } from '../src/modules/mashup/sources.service';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { ffmpeg, matchFootage, webcamFootage } from './footage';
import { type Agent, bootApp, fan, grant, shutdown } from './helpers';
import { colourAt, layoutStarts, loudnessAt, streams } from './mashup-measure';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;
let youtube: Server;
const PART = 4 * 1024 * 1024;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-mashup-test-'));
  matchFootage(`${dir}/derby.mp4`, { seconds: 16, roars: [5], face: '0xd02020' });
  matchFootage(`${dir}/training.mov`, { seconds: 12, roars: [4], face: '0x2030d0', size: '360x640' });
  matchFootage(`${dir}/old.avi`, { seconds: 8, roars: [2] });
  matchFootage(`${dir}/quiet.webm`, { seconds: 6, roars: [2], sound: false });
  webcamFootage(`${dir}/me.webm`, { seconds: 6, talks: [[1.5, 4]] });
  // YouTube, as far as this app ever asks it: titles and pictures.
  youtube = createServer((req, res) => {
    const id = new URL(req.url!, 'http://x').searchParams.get('url')?.split('v=')[1];
    if (id === 'privateVid0') return void res.writeHead(403).end();
    if (id === 'missingVid0') return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ title: `Derby highlights ${id}`, author_name: 'My channel', thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }));
  });
  await new Promise<void>((r) => youtube.listen(0, '127.0.0.1', r));
  Object.assign(env, { YOUTUBE_OEMBED_URL: `http://127.0.0.1:${(youtube.address() as AddressInfo).port}/oembed`, YOUTUBE_API_KEY: undefined });
}, 60_000);
afterAll(async () => {
  youtube.close();
  rmSync(dir, { recursive: true, force: true });
  await worker.close();
  await shutdown(app);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const c of [app, worker]) (c.get(TEXT_PROVIDER) as { sees?: boolean }).sees = false;
});

const work = (jobId: string, attempt = 2) => worker.get(MediaProcessor).process(jobId, attempt, 2);
const read = async (a: Agent, id: string) => (await a.get(`/api/mashups/${id}`).expect(200)).body as MashupDto;
const create = async (a: Agent, body: object = {}) => ((await a.post('/api/mashups', { language: 'en', aspectRatio: '9:16', ...body }).expect(201)).body as MashupDto).id;

const sendPart = (a: Agent, url: string, body: Buffer) => a.raw.put(url).set('X-Requested-With', 'sceneai').set('Content-Type', 'application/octet-stream').send(body);
async function send(a: Agent, id: string, sid: string, file: Buffer) {
  for (let n = 0; n * PART < file.length; n++) await sendPart(a, `/api/mashups/${id}/sources/${sid}/parts/${n}`, file.subarray(n * PART, (n + 1) * PART)).expect(200);
  return (await a.post(`/api/mashups/${id}/sources/${sid}/complete`).expect(200)).body as MashupDto;
}
/** Uploads a file the way the browser does, and lets the worker prepare it. */
async function add(a: Agent, id: string, name: string, extra: object = {}): Promise<MashupSourceDto> {
  const file = readFileSync(path.join(dir, name));
  const start = await a.post(`/api/mashups/${id}/sources`, { type: 'upload', name, bytes: file.length, rights: true, ...extra });
  expect(start.status, JSON.stringify(start.body)).toBe(201);
  const m = await send(a, id, start.body.sourceId, file);
  const s = m.sources.find((x) => x.id === start.body.sourceId)!;
  expect(s).toMatchObject({ status: 'preparing', job: { status: 'QUEUED', type: 'SOURCE_PREPARE' } });
  await work(s.job!.id);
  return (await read(a, id)).sources.find((x) => x.id === s.id)!;
}
async function plan(a: Agent, id: string) {
  const res = await a.post(`/api/mashups/${id}/plan`).set('Idempotency-Key', randomUUID());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await work(res.body.id);
  return read(a, id);
}
async function rendered(a: Agent, id: string) {
  const res = await a.post(`/api/mashups/${id}/render`).set('Idempotency-Key', randomUUID());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await worker.get(RenderProcessor).process(res.body.id, 2, 2);
  const job = await prisma.renderJob.findUniqueOrThrow({ where: { id: res.body.id }, include: { output: true } });
  expect(job, job.error ?? '').toMatchObject({ status: 'SUCCEEDED' });
  const file = path.join(dir, `out-${job.id}.mp4`);
  await worker.get(MediaService).downloadTo(job.output!, file);
  return { file, job };
}
const clip = (sourceId: string, fromMs: number, durationMs: number, more: Partial<TimelineClip> = {}) => ({ sourceId, momentId: null, fromMs, durationMs, caption: '', transition: 'cut', speed: 1, effect: 'none', sound: 'none', volume: 1, fit: 'fill', role: null, ...more });
const saveTimeline = (a: Agent, m: MashupDto, clips: object[]) => a.put(`/api/mashups/${m.id}/timeline`, { version: m.timelineVersion, clips });

describe('mashups: the videos', () => {
  it('takes uploads, a recording and a YouTube link with its file in one project, and finds the moments in each', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const derby = await add(f.a, id, 'derby.mp4');
    expect(derby).toMatchObject({ type: 'upload', title: 'derby', status: 'ready', width: 640, height: 360, hasSound: true, watched: false, transcribed: false, error: null });
    expect(Math.abs(derby.durationMs! - 16_000)).toBeLessThan(100);
    expect(derby.thumbnail).toBeTruthy();
    expect(derby.video!.mime).toBe('video/mp4');
    // The roar at 5 s, and the close-up after it. Nobody watched, so nothing is claimed about what they show.
    const loudest = [...derby.moments].sort((x, y) => y.signals.loudness - x.signals.loudness)[0]!;
    expect(loudest.peakMs).toBeGreaterThan(4800);
    expect(loudest.peakMs).toBeLessThan(6800);
    expect(loudest).toMatchObject({ category: 'other', evidence: 'signals', description: '' });
    expect(derby.moments.some((x) => x.signals.pitch < 0.1 && x.peakMs > 7000 && x.peakMs < 9600)).toBe(true);
    expect(derby.moments.every((x) => x.thumbnail && x.endMs <= derby.durationMs! + 50)).toBe(true);

    const me = await add(f.a, id, 'me.webm', { type: 'recording', role: 'reaction' });
    expect(me).toMatchObject({ type: 'recording', role: 'reaction', status: 'ready' });
    expect(me.moments[0]).toMatchObject({ category: 'fan_reaction', evidence: 'creator' });

    const linked = await f.a.post(`/api/mashups/${id}/sources/youtube`, { url: 'https://youtu.be/dQw4w9WgXcQ?t=5' });
    const yt = (linked.body as MashupDto).sources[2]!;
    expect(yt).toMatchObject({ type: 'youtube', status: 'needs_file', title: 'Derby highlights dQw4w9WgXcQ', thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', youtube: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', channel: 'My channel' }, moments: [] });
    const file = readFileSync(`${dir}/training.mov`);
    expect((await f.a.post(`/api/mashups/${id}/sources/${yt.id}/file`, { name: 'training.mov', bytes: file.length })).status).toBe(400); // without saying they may use it
    await f.a.post(`/api/mashups/${id}/sources/${yt.id}/file`, { name: 'training.mov', bytes: file.length, rights: true }).expect(201);
    await work((await send(f.a, id, yt.id, file)).sources[2]!.job!.id);
    const all = await read(f.a, id);
    expect(all.sources.map((s) => [s.type, s.status])).toEqual([['upload', 'ready'], ['recording', 'ready'], ['youtube', 'ready']]);
    expect(all.sources[2]).toMatchObject({ title: 'Derby highlights dQw4w9WgXcQ', width: 360, height: 640 });
    expect(all.limits.storageUsed).toBeGreaterThan(0);
    // Nothing was charged: no AI watched here. The parts are gone.
    const rows = await prisma.videoSource.findMany({ where: { projectId: id } });
    expect(rows.every((r) => r.uploadId === null && r.parts.length === 0)).toBe(true);
    expect(await prisma.creditLedger.count({ where: { userId: f.id, refType: 'generation' } })).toBe(0);
  });

  it('takes AVI and silent WebM too', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    expect(await add(f.a, id, 'old.avi')).toMatchObject({ status: 'ready', hasSound: true });
    const quiet = await add(f.a, id, 'quiet.webm');
    expect(quiet).toMatchObject({ status: 'ready', hasSound: false });
    expect(quiet.moments.length).toBeGreaterThan(0);
  });

  it('takes what phones and cameras film, held any way, and shows the same colours for all', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const store = (name: string, before: string[], ...after: string[]) => ffmpeg([...before, '-i', `${dir}/derby.mp4`, '-t', '2', ...after, `${dir}/${name}`]);
    const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'copy'];
    // Held upright: phones store the picture lying down, with a note to turn it.
    store('upright.mp4', ['-display_rotation', '90'], '-c', 'copy');
    // HD video that doesn't say how its colours are stored, and a camera that uses the whole range.
    store('hd.mp4', [], '-vf', 'scale=1280:720:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p', ...x264);
    store('full.mov', [], '-vf', 'scale=in_color_matrix=bt601:out_color_matrix=bt601:out_range=pc,format=yuvj420p', '-color_range', 'pc', '-colorspace', 'smpte170m', ...x264);
    // HDR, as newer phones film: ordinary white at 203 nits.
    const hlg = 'scale=in_color_matrix=bt601:out_color_matrix=bt709,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv,zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt2020:t=arib-std-b67:m=bt2020nc:r=tv:npl=203,format=yuv420p10le';
    store('hdr.mov', [], '-vf', hlg, '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-tag:v', 'hvc1', '-c:a', 'copy');
    const files = [['upright.mp4', 360, 640], ['hd.mp4', 1280, 720], ['full.mov', 640, 360], ['hdr.mov', 640, 360]] as const;
    for (const [name, width, height] of files) {
      const source = await add(f.a, id, name);
      expect(source, name).toMatchObject({ status: 'ready', width, height });
      const file = path.join(dir, `prepared-${name}.mp4`);
      await worker.get(MediaService).downloadTo((await prisma.videoSource.findUniqueOrThrow({ where: { id: source.id }, include: { video: true } })).video!, file);
      expect(streams(file)).toMatchObject({ width, height, fps: 30, matrix: 'bt709', hasSound: true });
      // The grass was painted 0x2f8a3a. It must not come out pale, dark or tinted, or clips side by side won't match.
      const px = execFileSync('ffmpeg', ['-v', 'error', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', 'crop=8:8:0:0,scale=1:1,format=rgb24', '-f', 'rawvideo', 'pipe:1']);
      for (const [k, want] of [0x2f, 0x8a, 0x3a].entries()) expect(Math.abs(px[k]! - want), `${name}: rgb(${[...px].join()})`).toBeLessThan(7);
    }
  });

  it('says why a link or a file cannot be used', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const link = (url: string) => f.a.post(`/api/mashups/${id}/sources/youtube`, { url });
    expect((await link('https://vimeo.com/12345')).body.code).toBe('youtube_link');
    expect((await link('http://169.254.169.254/watch?v=dQw4w9WgXcQ')).body.code).toBe('youtube_link');
    expect((await link('https://youtu.be/privateVid0')).body.code).toMatch(/^youtube_(restricted|unavailable)$/);
    expect((await link('https://youtu.be/missingVid0')).body.code).toBe('youtube_unavailable');
    await link('https://youtu.be/dQw4w9WgXcQ').expect(201);
    expect((await link('https://www.youtube.com/shorts/dQw4w9WgXcQ')).body.code).toBe('youtube_twice');

    const start = (body: object) => f.a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'a.mp4', bytes: 1000, rights: true, ...body });
    expect((await start({ name: 'a.mkv' })).body.code).toBe('video_type');
    expect((await start({ bytes: 3_000_000_000 })).body.code).toBe('source_too_big');
    expect((await start({ rights: false })).status).toBe(400);

    // Files that aren't what their name says, or have nothing to cut: refused by what is in them.
    writeFileSync(`${dir}/fake.mp4`, '#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n');
    const fake = await add(f.a, id, 'fake.mp4');
    expect(fake).toMatchObject({ status: 'failed', canRetry: false, error: 'We can’t read that file. Upload an MP4, MOV, WebM or AVI video.' });
    // A list of files that names a video which is really there must not get anyone that video.
    writeFileSync(`${dir}/list.mp4`, `ffconcat version 1.0\nfile '${dir}/derby.mp4'\n`);
    const list = await add(f.a, id, 'list.mp4');
    expect(list).toMatchObject({ status: 'failed', canRetry: false, error: fake.error });
    await f.a.delete(`/api/mashups/${id}/sources/${list.id}`).expect(200);
    ffmpeg(['-f', 'lavfi', '-i', 'sine=d=3', '-c:a', 'aac', `${dir}/song.mp4`]);
    expect(await add(f.a, id, 'song.mp4')).toMatchObject({ status: 'failed', error: 'That file has no picture in it. Upload a video.' });
    writeFileSync(`${dir}/cut-off.mp4`, readFileSync(`${dir}/derby.mp4`).subarray(0, 40_000));
    expect(await add(f.a, id, 'cut-off.mp4')).toMatchObject({ status: 'failed', canRetry: false });
    // Another file can take a failed one's place.
    const file = readFileSync(`${dir}/old.avi`);
    await f.a.post(`/api/mashups/${id}/sources/${fake.id}/file`, { name: 'old.avi', bytes: file.length, rights: true }).expect(201);
    await work((await send(f.a, id, fake.id, file)).sources.find((s) => s.id === fake.id)!.job!.id);
    expect((await read(f.a, id)).sources.find((s) => s.id === fake.id)).toMatchObject({ status: 'ready', error: null });
  });

  it('receives a file in parts, in any order and more than once, and only whole', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const file = Buffer.alloc(PART * 2 + 500, 7);
    const sid = (await f.a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'big.mp4', bytes: file.length, rights: true })).body.sourceId as string;
    const url = `/api/mashups/${id}/sources/${sid}`;
    await sendPart(f.a, `${url}/parts/2`, file.subarray(PART * 2)).expect(200);
    await sendPart(f.a, `${url}/parts/0`, file.subarray(0, PART)).expect(200);
    await sendPart(f.a, `${url}/parts/0`, file.subarray(0, PART)).expect(200);
    expect((await read(f.a, id)).sources[0]!.upload).toEqual({ name: 'big.mp4', bytes: file.length, partBytes: PART, parts: 3, received: [0, 2] });
    expect((await f.a.post(`${url}/complete`)).body.code).toBe('upload_incomplete');
    expect((await sendPart(f.a, `${url}/parts/1`, file.subarray(0, 100))).status).toBe(400);
    expect((await sendPart(f.a, `${url}/parts/3`, file.subarray(0, 100))).status).toBe(400);
    expect((await sendPart(f.a, `${url}/parts/1`, Buffer.alloc(PART + 1))).status).toBe(413);
    expect((await f.a.put(`${url}/parts/1`, { not: 'bytes' })).status).toBe(400);
  });

  it('tries again when it was our fault, keeping the file, and gives up in words', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    vi.spyOn(worker.get(MediaService), 'putFile').mockRejectedValueOnce(new Error('storage away'));
    const s = await add(f.a, id, 'old.avi');
    expect(s).toMatchObject({ status: 'failed', canRetry: true, error: 'Something went wrong on our side while preparing this video. Try again.' });
    const again = (await f.a.post(`/api/mashups/${id}/sources/${s.id}/retry`).expect(200)).body as MashupDto;
    await work(again.sources[0]!.job!.id);
    expect((await read(f.a, id)).sources[0]).toMatchObject({ status: 'ready', error: null });
    expect((await f.a.post(`/api/mashups/${id}/sources/${s.id}/retry`)).body.code).toBe('upload_over');
  });

  it('is only for its owner, and only with an account', async () => {
    const f = await fan(app, prisma);
    const other = await fan(app, prisma);
    const id = await create(f.a);
    const s = await add(f.a, id, 'old.avi');
    for (const res of await Promise.all([other.a.get(`/api/mashups/${id}`), other.a.delete(`/api/mashups/${id}/sources/${s.id}`), other.a.post(`/api/mashups/${id}/plan`).set('Idempotency-Key', randomUUID()), sendPart(other.a, `/api/mashups/${id}/sources/${s.id}/parts/0`, Buffer.from('x'))])) expect([403, 404]).toContain(res.status);
    // A source of one project can't be reached through another.
    const mine = await create(other.a);
    expect((await other.a.patch(`/api/mashups/${mine}/sources/${s.id}`, { title: 'mine' })).status).toBe(404);
    expect((await other.a.patch(`/api/mashups/${mine}/moments/${s.moments[0]!.id}`, { hidden: true })).status).toBe(404);
    const m = await read(other.a, mine);
    expect((await saveTimeline(other.a, m, [clip(s.id, 0, 2000), clip(s.id, 0, 2000)])).status).toBe(400);
  });

  it('deletes the files with a source, a mashup, and an upload nobody finished', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const [one, two] = [await add(f.a, id, 'old.avi'), await add(f.a, id, 'quiet.webm')];
    const storage = worker.get(MediaService).storage;
    const asset = async (sid: string) => prisma.mediaAsset.findFirstOrThrow({ where: { sourceVideo: { id: sid } } });
    const [a, b] = [await asset(one.id), await asset(two.id)];
    await saveTimeline(f.a, await read(f.a, id), [clip(one.id, 0, 2000), clip(two.id, 0, 2000)]).expect(200);
    const left = (await f.a.delete(`/api/mashups/${id}/sources/${one.id}`).expect(200)).body as MashupDto;
    expect(left.clips.map((c) => c.sourceId)).toEqual([two.id]);
    await expect(storage.get(a.storageKey)).rejects.toThrow();
    await f.a.delete(`/api/studio/projects/${id}`).expect(200);
    await expect(storage.get(b.storageKey)).rejects.toThrow();

    const next = await create(f.a);
    const sid = (await f.a.post(`/api/mashups/${next}/sources`, { type: 'upload', name: 'a.mp4', bytes: 500, rights: true })).body.sourceId as string;
    await sendPart(f.a, `/api/mashups/${next}/sources/${sid}/parts/0`, Buffer.alloc(500)).expect(200);
    const { uploadId } = await prisma.videoSource.findUniqueOrThrow({ where: { id: sid } });
    await worker.get(SourcesService).sweep();
    expect((await read(f.a, next)).sources[0]!.status).toBe('uploading');
    await worker.get(SourcesService).sweep(Date.now() + 25 * 3600_000);
    expect((await read(f.a, next)).sources[0]).toMatchObject({ status: 'failed', canRetry: false });
    await expect(storage.get(`parts/${uploadId}/0`)).rejects.toThrow();
  });

  it('stops preparing a video that is removed meanwhile', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const file = readFileSync(`${dir}/old.avi`);
    const sid = (await f.a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'old.avi', bytes: file.length, rights: true })).body.sourceId as string;
    const job = (await send(f.a, id, sid, file)).sources[0]!.job!;
    expect(await getQueues().render.getJob(job.id)).toBeTruthy(); // waits with the renders
    await f.a.delete(`/api/mashups/${id}/sources/${sid}`).expect(200);
    await work(job.id);
    expect(await prisma.generationJob.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: 'CANCELLED' });
    expect((await read(f.a, id)).sources).toEqual([]);
  });
});

describe('mashups: an AI that watches and listens', () => {
  const watching = (reply: (n: number[]) => object[]) => {
    for (const c of [app, worker]) (c.get(TEXT_PROVIDER) as { sees?: boolean }).sees = true;
    return vi.spyOn(worker.get(TEXT_PROVIDER) as TextProvider, 'generate').mockImplementation((async (req: { task: string; prompt: string; images?: { label: string; jpeg: Buffer }[] }) => {
      const info = { name: 'fake', model: 'fake-1', isDevelopment: false };
      const usage = { inputTokens: 10, outputTokens: 5, costMicrosUsd: 7 };
      expect(req.task).toBe('watch');
      const ns = [...req.prompt.matchAll(/"n": (\d+)/g)].map((x) => Number(x[1]));
      expect(req.images).toHaveLength(ns.length * 3);
      expect(req.images!.every((i) => i.jpeg.subarray(0, 2).toString('hex') === 'ffd8')).toBe(true);
      return { data: { moments: reply(ns) }, info, usage };
    }) as never);
  };

  it('labels the moments, keeps names only when they were said or shown, and is paid for once', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const before = (await f.a.get('/api/me')).body.credits as number;
    const spy = watching((ns) => ns.map((n) => ({ n, category: 'miss', emotion: 'despair', description: 'A shot goes far over the bar.', tags: ['Shot', 'over ', 'shot'], participants: [{ name: 'Abebe', source: 'speech' }, { name: 'Kebede', source: 'speech' }, { name: 'BEKELE 9', source: 'screen' }], comedy: 140, confidence: 88, place: n === 1 ? { x: 1.2, y: 0.25 } : null })));
    const listener = worker.get(TRANSCRIBE_PROVIDER) as { -readonly [K in keyof TranscribeProvider]: TranscribeProvider[K] };
    const silent = listener.available;
    Object.defineProperty(listener, 'available', { value: true, configurable: true });
    vi.spyOn(listener, 'transcribe').mockImplementation(async ({ stretches }) => ({ words: stretches.map((s) => (s.startMs < 5500 && s.endMs > 5500 ? 'Oh Abebe, what was that!' : '')), info: { name: 'fake', model: 'ear', isDevelopment: false }, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 3 } }));
    const id = await create(f.a);
    const s = await add(f.a, id, 'derby.mp4');
    Object.defineProperty(listener, 'available', { value: silent, configurable: true });
    expect(s).toMatchObject({ watched: true, transcribed: true });
    expect(spy).toHaveBeenCalled();
    const said = s.moments.find((m) => m.transcript)!;
    expect(said).toMatchObject({ category: 'miss', emotion: 'despair', evidence: 'ai', comedy: 100, confidence: 88, tags: ['shot', 'over'], transcript: 'Oh Abebe, what was that!', participants: ['Abebe', 'BEKELE 9'] });
    expect(s.moments.find((m) => !m.transcript)!.participants).toEqual(['BEKELE 9']);
    // Where to look, inside the picture whatever the AI says.
    expect(s.moments[0]!.focus).toEqual({ x: 1, y: 0.25 });
    expect((await f.a.get('/api/me')).body.credits).toBe(before - 4);
  });

  it('sends each moment its own sound, nothing silent, and keeps the words with their moment', async () => {
    // Two "voices": a deep one at 4 to 6 seconds and a high one at 14 to 16, with nothing at all in between.
    ffmpeg(['-filter_complex', "color=c=0x2f8a3a:s=320x180:r=25:d=24,drawbox=x='mod(t*60,300)':y=60:w=20:h=20:color=white:t=fill[v];aevalsrc='0.5*sin(2*PI*300*t)*between(t,4,6)+0.5*sin(2*PI*1200*t)*between(t,14,16)':s=44100:d=24[a]", '-map', '[v]', '-map', '[a]', '-t', '24', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${dir}/voices.mp4`]);
    const asked: { model: unknown; format: unknown; seconds: number; hz: number }[] = [];
    // Writes down which voice it really hears in the MP3 it was sent.
    const ears = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type']! } }).formData();
      const mp3 = Buffer.from(await (form.get('file') as File).arrayBuffer());
      const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', 'pipe:0', '-f', 's16le', '-ac', '1', '-ar', '16000', 'pipe:1'], { input: mp3 });
      const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      const loud = pcm.filter((x) => Math.abs(x) > 1000);
      let turns = 0;
      for (let i = 1; i < loud.length; i++) if (loud[i]! > 0 !== loud[i - 1]! > 0) turns++;
      const hz = loud.length ? ((turns / 2) * 16000) / loud.length : 0;
      asked.push({ model: form.get('model'), format: form.get('response_format'), seconds: pcm.length / 16000, hz });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ text: hz > 700 ? 'The high voice.' : 'The deep voice.', languages: [{ code: 'en' }] }));
    });
    await new Promise<void>((r) => ears.listen(0, '127.0.0.1', r));
    const real = new OpenAITranscribeProvider({ name: 'openai', baseUrl: `http://127.0.0.1:${(ears.address() as AddressInfo).port}/v1`, model: 'gpt-transcribe', pricePerMinute: 0.0045 });
    const listener = worker.get(TRANSCRIBE_PROVIDER) as { -readonly [K in keyof TranscribeProvider]: TranscribeProvider[K] };
    const silent = listener.available;
    Object.defineProperty(listener, 'available', { value: true, configurable: true });
    vi.spyOn(listener, 'transcribe').mockImplementation((req) => real.transcribe(req));
    try {
      const f = await fan(app, prisma);
      const id = await create(f.a);
      const s = await add(f.a, id, 'voices.mp4');
      expect(s).toMatchObject({ status: 'ready', transcribed: true });
      const during = (from: number, to: number) => (m: { startMs: number; endMs: number }) => m.startMs < to && m.endMs > from;
      const deep = s.moments.filter(during(4200, 5800));
      const high = s.moments.filter(during(14200, 15800));
      const rest = s.moments.filter((m) => !during(3900, 6100)(m) && !during(13900, 16100)(m));
      expect([deep.length, high.length, rest.length].every((n) => n > 0), JSON.stringify(s.moments)).toBe(true);
      expect(new Set(deep.map((m) => m.transcript))).toEqual(new Set(['The deep voice.']));
      expect(new Set(high.map((m) => m.transcript))).toEqual(new Set(['The high voice.']));
      expect(new Set(rest.map((m) => m.transcript))).toEqual(new Set(['']));
      expect(asked).toHaveLength(s.moments.filter((m) => m.transcript).length);
      expect(asked.every((a) => a.model === 'gpt-transcribe' && a.format === 'json' && a.seconds < 13 && a.hz > 0)).toBe(true);
      const job = await prisma.generationJob.findFirstOrThrow({ where: { projectId: id, type: 'SOURCE_PREPARE' } });
      const heard = s.moments.filter((m) => m.transcript).reduce((ms, m) => ms + m.endMs - m.startMs + 800, 0);
      expect(job.costMicrosUsd).toBeGreaterThan(0);
      expect(job.costMicrosUsd).toBeLessThanOrEqual(Math.ceil((heard / 60_000) * 4500));
    } finally {
      Object.defineProperty(listener, 'available', { value: silent, configurable: true });
      ears.close();
    }
  });

  it('gives the credits back and keeps what was measured when the AI cannot watch', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const before = (await f.a.get('/api/me')).body.credits as number;
    for (const c of [app, worker]) (c.get(TEXT_PROVIDER) as { sees?: boolean }).sees = true;
    vi.spyOn(worker.get(TEXT_PROVIDER) as TextProvider, 'generate').mockRejectedValue(new Error('away'));
    const id = await create(f.a);
    const s = await add(f.a, id, 'old.avi');
    expect(s).toMatchObject({ status: 'ready', watched: false });
    expect(s.moments[0]).toMatchObject({ evidence: 'signals', category: 'other' });
    expect((await f.a.get('/api/me')).body.credits).toBe(before);
  });

  it('refuses a file nobody can pay to have watched before it is sent', async () => {
    const f = await fan(app, prisma);
    const left = (await f.a.get('/api/me')).body.credits as number;
    await grant(prisma, f.id, -left);
    (app.get(TEXT_PROVIDER) as { sees?: boolean }).sees = true;
    const id = await create(f.a);
    expect((await f.a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'a.mp4', bytes: 900, rights: true })).status).toBe(402);
  });
});

describe('mashups: plan, timeline and render', () => {
  it('plans, takes the creator’s changes, and renders exactly the timeline as it stands', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    const id = await create(f.a, { title: 'Derby mashup', aspectRatio: '16:9' });
    expect((await f.a.post(`/api/mashups/${id}/plan`).set('Idempotency-Key', randomUUID())).body.code).toBe('no_moments');
    const [red, blue, me] = [await add(f.a, id, 'derby.mp4'), await add(f.a, id, 'training.mov'), await add(f.a, id, 'me.webm', { type: 'recording', role: 'reaction' })];

    const before = (await f.a.get('/api/me')).body.credits as number;
    const planned = await plan(f.a, id);
    expect(planned.planJob).toBeNull();
    expect(planned).toMatchObject({ status: 'READY', kind: 'VIDEO', mashup: true, title: 'Derby mashup' });
    expect(new Set(planned.clips.map((c) => c.sourceId))).toEqual(new Set([red.id, blue.id, me.id]));
    expect(planned.clips.every((c) => c.momentId)).toBe(true);
    expect(planned.clips.some((c) => c.caption)).toBe(true);
    expect((await f.a.get('/api/me')).body.credits).toBe(before - 1);

    // The three directions really differ, over the same analysis.
    const jobs = await prisma.generationJob.count({ where: { projectId: id, type: 'SOURCE_PREPARE' } });
    const orders: string[] = [];
    for (const mode of ['similar', 'opposite', 'chaotic'] as const) {
      await f.a.patch(`/api/mashups/${id}`, { choices: { mode } }).expect(200);
      orders.push((await plan(f.a, id)).clips.map((c) => `${c.momentId}/${c.transition}/${c.caption}`).join('|'));
    }
    expect(new Set(orders).size).toBe(3);
    expect(await prisma.generationJob.count({ where: { projectId: id, type: 'SOURCE_PREPARE' } })).toBe(jobs);

    // The creator's own cut: the red face, the blue face at double speed, themselves, the red pitch frozen at its end.
    const m = await read(f.a, id);
    const clips = [
      clip(red.id, 7200, 2000, { caption: 'Watch this' }),
      clip(blue.id, 6100, 1000, { speed: 2, volume: 0, transition: 'fade', fit: 'fit' }),
      clip(me.id, 1600, 2000, { transition: 'cut' }),
      clip(red.id, 4900, 2400, { effect: 'freeze', sound: 'boing', transition: 'cut' }),
    ];
    const saved = await saveTimeline(f.a, m, clips);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.version).toBe(m.timelineVersion + 1);
    expect(saved.body.clips).toHaveLength(4);
    // An old copy can't overwrite it.
    expect((await saveTimeline(f.a, m, clips.slice(0, 2))).body.code).toBe('timeline_changed');
    // Moved around, the clips keep their ids.
    const ids = saved.body.clips.map((c: TimelineClip) => c.id) as string[];
    const turned = await saveTimeline(f.a, { ...m, timelineVersion: saved.body.version }, [...saved.body.clips].reverse());
    expect(turned.body.clips.map((c: TimelineClip) => c.id)).toEqual([...ids].reverse());
    const back = await saveTimeline(f.a, { ...m, timelineVersion: turned.body.version }, [...turned.body.clips].reverse());
    await f.a.patch(`/api/mashups/${id}`, { settings: { musicTrack: 'none' } }).expect(200);

    const { file, job } = await rendered(f.a, id);
    const at = layoutStarts(back.body.clips);
    const info = streams(file);
    expect(info).toMatchObject({ width: 1280, height: 720, fps: 30, matrix: 'bt709', hasSound: true });
    expect(Math.abs(info.seconds - at.total)).toBeLessThan(0.15);
    // Each clip is where the timeline says, showing what was cut.
    expect(colourAt(file, at.starts[0]! + 1)).toBe('red');
    expect(colourAt(file, at.starts[1]! + 0.7)).toBe('blue');
    expect(colourAt(file, at.starts[2]! + 1)).toBe('skin');
    expect(colourAt(file, at.starts[3]! + 0.5)).toBe('green');
    // Its own sound: the muted clip is silent, the recording talks, the roar roars and stops as the picture freezes.
    expect(loudnessAt(file, at.starts[1]! + 0.5, 0.4)).toBeLessThan(-45);
    expect(loudnessAt(file, at.starts[2]! + 0.5, 1)).toBeGreaterThan(-30);
    expect(loudnessAt(file, at.starts[3]! + 0.4, 1)).toBeGreaterThan(-30);
    // Rendered, it is a video like any other: on the project, in the list, with a page for the render.
    const done = await read(f.a, id);
    expect(done).toMatchObject({ status: 'RENDERED', latestRender: { status: 'SUCCEEDED' } });
    expect(done.output!.id).toBe(job.outputAssetId);
    expect((await prisma.notification.findFirstOrThrow({ where: { userId: f.id, type: 'render' } })).href).toBe(`/studio/mashup/${id}`);
    expect((await f.a.get(`/api/video/projects/${id}`)).body).toMatchObject({ mashup: true, status: 'RENDERED' });
    expect((await f.a.get(`/api/video/projects/${id}/renders`)).body).toHaveLength(1);
    // But the video editor doesn't touch it.
    expect((await f.a.patch(`/api/video/projects/${id}`, { title: 'x' })).body.code).toBe('mashup');
    expect((await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', randomUUID())).body.code).toBe('mashup');
  }, 120_000);

  it('checks a timeline before keeping it', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const s = await add(f.a, id, 'old.avi');
    const m = await read(f.a, id);
    expect((await saveTimeline(f.a, m, [clip(s.id, 7000, 3000), clip(s.id, 0, 2000)])).status).toBe(400); // past the end
    expect((await saveTimeline(f.a, m, [clip('nope', 0, 2000), clip(s.id, 0, 2000)])).status).toBe(400);
    expect((await saveTimeline(f.a, m, [clip(s.id, 0, 200)])).status).toBe(400); // too short
    expect((await saveTimeline(f.a, m, [clip(s.id, 0, 2000, { caption: 'I will kill you, come outside' })])).status).toBe(422);
    const one = await saveTimeline(f.a, m, [clip(s.id, 0, 2000)]);
    expect(one.status).toBe(200);
    expect((await f.a.post(`/api/mashups/${id}/render`).set('Idempotency-Key', randomUUID())).status).toBe(400);
  });

  it('lets the creator say what a moment is, and leave one out', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const s = await add(f.a, id, 'derby.mp4');
    const [first, second] = s.moments;
    const label = await f.a.patch(`/api/mashups/${id}/moments/${first!.id}`, { category: 'miss', description: 'Over the stand' });
    expect(label.body).toMatchObject({ category: 'miss', description: 'Over the stand', evidence: 'creator', confidence: 95 });
    expect((await f.a.patch(`/api/mashups/${id}/moments/${second!.id}`, { hidden: true })).body).toMatchObject({ hidden: true, evidence: 'signals' });
    expect((await plan(f.a, id)).clips.some((c) => c.momentId === second!.id)).toBe(false);
  });

  it('uses the AI’s plan when it keeps the rules, and its own when it does not', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await create(f.a);
    const s = await add(f.a, id, 'derby.mp4');
    const text = worker.get(TEXT_PROVIDER) as TextProvider;
    const real = text.info;
    Object.defineProperty(text, 'info', { value: { name: 'fake', model: 'fake-1', isDevelopment: false }, configurable: true });
    const usage = { inputTokens: 1, outputTokens: 1, costMicrosUsd: 1 };
    const pick = (moment: string, role: string, caption: string, seconds: number, more: object = {}) => ({ moment, role, caption, seconds, say: '', by: 'a', replay: false, ...more });
    const reply = (over: object) => ({ data: { storyline: 'He believed. The ball did not.', clips: [pick('m2', 'setup', 'He believed', 2), pick('m1', 'punchline', 'The ball did not', 2.5)], ...over }, info: text.info, usage });
    const spy = vi.spyOn(text, 'generate').mockResolvedValueOnce(reply({}) as never);
    try {
      const good = await plan(f.a, id);
      expect(good.storyline).toBe('He believed. The ball did not.');
      expect(good.clips.map((c) => [c.momentId, c.caption])).toEqual([[s.moments[1]!.id, 'He believed'], [s.moments[0]!.id, 'The ball did not']]);
      // An invented score, then a moment that isn't there: refused twice, so the app's own plan stands.
      spy.mockResolvedValueOnce(reply({ clips: [pick('m1', 'setup', 'It ended 4-0', 2), pick('m2', 'punchline', '', 2)] }) as never);
      spy.mockResolvedValueOnce(reply({ clips: [pick('m1', 'setup', 'a', 2), pick('m99', 'punchline', '', 2)] }) as never);
      const own = await plan(f.a, id);
      expect(own.storyline).toBeNull();
      expect(own.clips.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(own.clips)).not.toContain('4-0');
      expect(spy.mock.calls.at(-1)![0].prompt).toContain('names a score nobody gave');
      // A format's story, with somebody talking: the writer hears about both, and its lines are kept.
      await f.a.patch(`/api/mashups/${id}`, { choices: { format: 'worst', voices: 'one', style: 'elder' } }).expect(200);
      spy.mockResolvedValueOnce(reply({ clips: [pick('m1', 'setup', 'Number 2', 2, { say: 'My child… I have *seen* things.' }), pick('m1', 'build', '', 2, { replay: true }), pick('m2', 'punchline', 'Number 1', 3, { by: 'b' })] }) as never);
      const told = await plan(f.a, id);
      expect(spy.mock.calls.at(-1)![0].prompt).toMatch(/A COUNTDOWN[\s\S]*One commentator[\s\S]*wise old fan/);
      expect(told.clips.map((c) => [c.say, c.by, c.replay, c.speed, c.look])).toEqual([['My child… I have *seen* things.', 'a', false, 1, 'meme'], ['', 'a', true, 0.5, 'plain'], ['', 'a', false, 1, 'meme']]);
      // Lines nobody asked for are refused, like anything else that breaks the rules.
      await f.a.patch(`/api/mashups/${id}`, { choices: { voices: 'none' } }).expect(200);
      const chatty = reply({ clips: [pick('m1', 'setup', 'a', 2, { say: 'Hello there' }), pick('m2', 'punchline', 'b', 2)] });
      spy.mockResolvedValueOnce(chatty as never).mockResolvedValueOnce(chatty as never);
      const quiet = await plan(f.a, id);
      expect(spy.mock.calls.at(-1)![0].prompt).toContain('has lines although nobody speaks');
      expect(quiet.clips.every((c) => !c.say)).toBe(true);
    } finally {
      Object.defineProperty(text, 'info', { value: real, configurable: true });
    }
  });

  it('keeps to the plan’s limits', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    const s = await add(f.a, id, 'derby.mp4');
    const limits = (await read(f.a, id)).limits;
    const m = await read(f.a, id);
    const many = Array.from({ length: Math.ceil(limits.videoSeconds / 8) + 1 }, () => clip(s.id, 0, 9000));
    await saveTimeline(f.a, m, many).expect(200);
    expect((await f.a.post(`/api/mashups/${id}/render`).set('Idempotency-Key', randomUUID())).body.code).toBe('plan_limit');
    expect((await f.a.patch(`/api/mashups/${id}`, { settings: { watermark: false } })).body.code).toBe('plan_limit');
  });

  it('exports the videos’ details with a person’s data', async () => {
    const f = await fan(app, prisma);
    const id = await create(f.a);
    await add(f.a, id, 'old.avi');
    const data = (await f.a.get('/api/me/export')).body as { projects: { id: string; sources: { title: string; rightsAt: string }[] }[] };
    expect(data.projects.find((p) => p.id === id)!.sources[0]).toMatchObject({ title: 'old', rightsAt: expect.any(String) });
  });
});
