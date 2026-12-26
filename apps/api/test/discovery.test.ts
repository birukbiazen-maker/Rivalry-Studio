import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { DashboardDto, MashupDto, OwnFindsDto, PostingDto, TimelineClip, YoutubeFindsDto } from '@sceneai/shared';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { RedisService } from '../src/common/redis.service';
import { env } from '../src/config/env';
import type { Prisma } from '../src/generated/prisma/client';
import { SourcesService } from '../src/modules/mashup/sources.service';
import { MediaService } from '../src/modules/media/media.service';
import { MaintenanceProcessor } from '../src/modules/render/maintenance.processor';
import { WorkerModule } from '../src/worker.module';
import { type Agent, agent, bootApp, fan, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let media: MediaService;
let youtube: Server;

/** YouTube's Data API, as far as this app asks it. */
interface OnYoutube {
  title?: string;
  description?: string;
  duration?: string;
  license?: string;
  live?: string;
  age?: boolean;
  private?: boolean;
}
let videos: Record<string, OnYoutube> = {};
let hits: string[] = [];
let status = 200;
let reason = 'quotaExceeded';
let asked: URL[] = [];
const searches = () => asked.filter((u) => u.pathname === '/v3/search');

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  media = worker.get(MediaService);
  youtube = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    asked.push(url);
    const json = (code: number, body: unknown) => void res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (status !== 200) return json(status, { error: { errors: [{ reason: status === 500 ? 'backendError' : reason }] } });
    if (url.pathname === '/oembed') {
      const id = url.searchParams.get('url')!.split('v=')[1]!;
      return videos[id] ? json(200, { title: videos[id].title ?? id, author_name: 'A channel', thumbnail_url: `https://i.ytimg.com/vi/${id}/hq.jpg` }) : json(404, {});
    }
    if (url.pathname === '/v3/search') return json(200, { items: hits.map((videoId) => ({ id: { kind: 'youtube#video', videoId }, snippet: { title: 'Escaped &amp; short' } })) });
    json(200, {
      items: (url.searchParams.get('id') ?? '').split(',').flatMap((id) => {
        const v = videos[id];
        if (!v) return [];
        return [{
          id,
          snippet: { title: v.title ?? id, description: v.description ?? '', channelTitle: 'A channel', publishedAt: '2026-05-01T10:00:00Z', liveBroadcastContent: v.live ?? 'none', thumbnails: { default: { url: `https://i.ytimg.com/vi/${id}/default.jpg`, width: 120 }, high: { url: `https://i.ytimg.com/vi/${id}/hq.jpg`, width: 480 } } },
          contentDetails: { duration: v.duration ?? 'PT2M', ...(v.age ? { contentRating: { ytRating: 'ytAgeRestricted' } } : {}) },
          status: { privacyStatus: v.private ? 'private' : 'public', license: v.license ?? 'youtube' },
        }];
      }),
    });
  });
  await new Promise<void>((r) => youtube.listen(0, '127.0.0.1', r));
}, 60_000);
afterAll(async () => {
  youtube.close();
  await worker.close();
  await shutdown(app);
});
beforeEach(async () => {
  videos = {};
  hits = [];
  asked = [];
  status = 200;
  reason = 'quotaExceeded';
  const at = `http://127.0.0.1:${(youtube.address() as AddressInfo).port}`;
  Object.assign(env, { YOUTUBE_API_URL: `${at}/v3`, YOUTUBE_OEMBED_URL: `${at}/oembed`, YOUTUBE_API_KEY: 'test-key', YOUTUBE_SEARCHES_PER_DAY: 100 });
  const redis = app.get(RedisService).client;
  const keys = await redis.keys('youtube:*');
  if (keys.length) await redis.del(...keys);
});

const id11 = (name: string) => name.padEnd(11, '0').slice(0, 11);
const mine = async (a: Agent, q = '', target?: string) => (await a.get(`/api/discovery/mine?${new URLSearchParams({ q, ...(target ? { for: target } : {}) })}`).expect(200)).body as OwnFindsDto;
const search = (a: Agent, body: object) => a.post('/api/discovery/youtube', body);
const found = async (a: Agent, body: object) => {
  const res = await search(a, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as YoutubeFindsDto;
};
const mashup = async (a: Agent, title?: string) => ((await a.post('/api/mashups', { language: 'en', aspectRatio: '9:16', ...(title ? { title } : {}) }).expect(201)).body as MashupDto).id;
const clip = (sourceId: string, fromMs: number, more: Partial<TimelineClip> = {}) => ({ sourceId, momentId: null, fromMs, durationMs: 2000, caption: 'LOOK AT THIS NOW', transition: 'cut', speed: 1, effect: 'none', sound: 'none', role: 'build', volume: 1, fit: 'fill', ...more });
const copy = (a: Agent, id: string, sourceId: string) => a.post(`/api/mashups/${id}/sources/copy`, { sourceId });

/** A video that is ready, with its moments, without preparing one. */
async function ready(userId: string, projectId: string, title: string, moments: Partial<Prisma.SourceMomentUncheckedCreateInput>[], more: Partial<Prisma.VideoSourceUncheckedCreateInput> = {}) {
  const image = () => media.put({ ownerId: userId, kind: 'IMAGE', source: 'UPLOAD', body: Buffer.from(randomUUID()), mime: 'image/jpeg', width: 64, height: 36 });
  const video = await media.put({ ownerId: userId, kind: 'VIDEO', source: 'UPLOAD', body: Buffer.from(randomUUID()), mime: 'video/mp4', width: 640, height: 360, durationMs: 60_000 });
  const s = await prisma.videoSource.create({
    data: { projectId, type: 'UPLOAD', status: 'READY', order: await prisma.videoSource.count({ where: { projectId } }), title, durationMs: 60_000, width: 640, height: 360, hasSound: true, rightsAt: new Date('2026-12-01'), analysis: { watched: true }, videoAssetId: video.id, thumbnailAssetId: (await image()).id, ...more },
  });
  for (const [i, m] of moments.entries())
    await prisma.sourceMoment.create({ data: { sourceId: s.id, startMs: i * 5000, endMs: i * 5000 + 3000, peakMs: i * 5000 + 1500, comedy: 50, confidence: 80, signals: { loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0, cuts: 0 }, evidence: 'ai', thumbnailAssetId: (await image()).id, ...m } });
  return s.id;
}

describe('searching one’s own videos', () => {
  it('finds moments by what they show, who is in them, what is said and what their video is called', async () => {
    const f = await fan(app, prisma);
    const a = await mashup(f.a, 'Sunday league');
    const b = await mashup(f.a, 'Derby day');
    await ready(f.id, a, 'Training in the rain', [
      { category: 'miss', emotion: 'despair', description: 'Skies it over an empty goal', comedy: 90 },
      { category: 'save', description: 'The goalkeeper drops the ball', comedy: 60 },
      { category: 'goal', description: 'A tap-in', comedy: 10, hidden: true },
    ]);
    await ready(f.id, b, 'አርሰናል ከ ቼልሲ', [
      { category: 'coach_reaction', emotion: 'anger', description: 'He kicks a bottle', transcript: 'What was that, Dawit?', comedy: 80 },
      { category: 'penalty', participants: ['Bekele'], comedy: 40 },
    ]);
    const what = async (q: string) => (await mine(f.a, q)).moments.map((m) => m.moment.category);

    // Nothing asked: everything, the funniest first, but not what was left out.
    expect(await what('')).toEqual(['miss', 'coach_reaction', 'save', 'penalty']);
    expect(await what('open goal miss')).toEqual(['miss']);
    expect(await what('ግብ ጠባቂ')).toEqual(['save']);
    expect(await what('angry coach')).toEqual(['coach_reaction']);
    expect(await what('Dawit')).toEqual(['coach_reaction']);
    expect(await what('Bekele penalty')).toEqual(['penalty']);
    // The club is written in Amharic and searched for in English.
    expect(await what('Arsenal')).toEqual(['coach_reaction', 'penalty']);
    expect(await what('rain')).toEqual(['miss', 'save']);
    expect(await what('basketball')).toEqual([]);

    const { moments: [top], total, videos: n } = await mine(f.a, 'miss');
    expect({ total, n }).toEqual({ total: 1, n: 2 });
    expect(top).toMatchObject({ source: { title: 'Training in the rain', type: 'upload', durationMs: 60_000 }, project: { id: a, title: 'Sunday league' }, here: false });
    expect(top!.moment.thumbnail).toMatch(/^\/api\/media\//);
    expect(top!.source.video!.url).toMatch(/^\/api\/media\//);
    expect((await mine(f.a, 'miss', a)).moments[0]!.here).toBe(true);
    expect((await mine(f.a, 'miss', b)).moments[0]!.here).toBe(false);
  });

  it('never shows anybody else’s, nor what was deleted', async () => {
    const [f, other] = [await fan(app, prisma), await fan(app, prisma)];
    const p = await mashup(f.a);
    await ready(f.id, p, 'Mine', [{ category: 'miss' }]);
    expect(await mine(other.a, 'miss')).toMatchObject({ moments: [], total: 0, videos: 0 });
    await other.a.get(`/api/discovery/mine?for=${p}`).expect(403);
    await other.a.get('/api/discovery/mine?for=nothing').expect(404);
    await f.a.delete(`/api/studio/projects/${p}`).expect(200);
    expect(await mine(f.a, 'miss')).toMatchObject({ moments: [], videos: 0 });
  });

  it('is for accounts, and says what it doesn’t take', async () => {
    await agent(app).get('/api/discovery/mine').expect(401);
    const guest = agent(app);
    await guest.post('/api/auth/guest', {}).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await guest.get('/api/discovery/mine').expect(403)).body.code).toBe('signup_required');
    const f = await fan(app, prisma);
    await f.a.get(`/api/discovery/mine?q=${'x'.repeat(121)}`).expect(400);
    await f.a.get('/api/discovery/mine?owner=someone').expect(400);
  });
});

describe('using a video again', () => {
  it('copies the file, the moments and what was found out, without another analysis', async () => {
    const f = await fan(app, prisma);
    const from = await mashup(f.a, 'First');
    const to = await mashup(f.a, 'Second');
    const sid = await ready(f.id, from, 'Derby', [{ category: 'miss', description: 'Over the bar', tags: ['bar'], transcript: 'Oh no' }, { category: 'goal', hidden: true }]);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: f.id }, include: { creditAccount: true } });
    const res = await copy(f.a, to, sid);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const m = res.body as MashupDto;
    expect(m.sources).toMatchObject([{ title: 'Derby', status: 'ready', type: 'upload', durationMs: 60_000, watched: true, hasSound: true, moments: [{ category: 'miss', description: 'Over the bar', tags: ['bar'], transcript: 'Oh no', evidence: 'ai', hidden: false }, { category: 'goal', hidden: true }] }]);
    const [was, now] = [await prisma.videoSource.findUniqueOrThrow({ where: { id: sid }, include: { video: true, moments: true } }), await prisma.videoSource.findUniqueOrThrow({ where: { id: m.sources[0]!.id }, include: { video: true, moments: true } })];
    expect(now.video!.id).not.toBe(was.video!.id);
    expect(now.video!.storageKey).not.toBe(was.video!.storageKey);
    expect(await media.read(now.video!)).toEqual(await media.read(was.video!));
    expect(now.rightsAt).toEqual(was.rightsAt);
    expect(now.moments.map((x) => x.thumbnailAssetId)).not.toEqual(was.moments.map((x) => x.thumbnailAssetId));
    // Nothing was charged or put in the queue.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: f.id }, include: { creditAccount: true } })).creditAccount?.balance).toBe(before.creditAccount?.balance);
    expect(await prisma.generationJob.count({ where: { projectId: to } })).toBe(0);
    // It counts as kept twice, because it is.
    expect(m.limits.storageUsed).toBe(was.video!.bytes * 2);

    // The two live on their own.
    await f.a.delete(`/api/mashups/${from}/sources/${sid}`).expect(200);
    expect((await media.read(now.video!)).length).toBe(now.video!.bytes);
    expect((await mine(f.a, 'miss')).moments).toHaveLength(1);
  });

  it('once per mashup, also when asked twice at the same moment, and shown once in a search', async () => {
    const f = await fan(app, prisma);
    const from = await mashup(f.a);
    const to = await mashup(f.a);
    const sid = await ready(f.id, from, 'Derby', [{ category: 'miss' }]);
    expect((await copy(f.a, from, sid).expect(409)).body.code).toBe('source_twice');
    const both = await Promise.all([copy(f.a, to, sid), copy(f.a, to, sid)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.videoSource.count({ where: { projectId: to } })).toBe(1);
    // The loser's files went, too.
    expect(await prisma.mediaAsset.count({ where: { ownerId: f.id, kind: 'VIDEO', deletedAt: null } })).toBe(2);
    expect((await mine(f.a, 'miss', to)).moments).toMatchObject([{ project: { id: to }, here: true }]);
    expect((await mine(f.a, 'miss')).total).toBe(1);
  });

  it('only one’s own, only when ready, and only while there is room', async () => {
    const [f, other] = [await fan(app, prisma), await fan(app, prisma)];
    const from = await mashup(f.a);
    const to = await mashup(f.a);
    const theirs = await mashup(other.a);
    const sid = await ready(f.id, from, 'Derby', []);
    await copy(other.a, theirs, sid).expect(403);
    await copy(other.a, to, sid).expect(403);
    await copy(f.a, to, 'nothing').expect(404);
    await prisma.videoSource.update({ where: { id: sid }, data: { status: 'PREPARING' } });
    expect((await copy(f.a, to, sid).expect(409)).body.code).toBe('source_busy');
    await prisma.videoSource.update({ where: { id: sid }, data: { status: 'READY', durationMs: 6 * 60_000 } });
    expect((await copy(f.a, to, sid).expect(402)).body.code).toBe('source_too_long');
    const { videoAssetId } = await prisma.videoSource.update({ where: { id: sid }, data: { durationMs: 60_000 } });
    await prisma.mediaAsset.update({ where: { id: videoAssetId! }, data: { bytes: 600 * 1024 * 1024 } });
    expect((await copy(f.a, to, sid).expect(402)).body.code).toBe('storage_full');
    expect(await prisma.videoSource.count({ where: { projectId: to } })).toBe(0);
    await f.a.delete(`/api/studio/projects/${from}`).expect(200);
    await copy(f.a, to, sid).expect(404);
  });
});

describe('searching YouTube', () => {
  it('shows its results in its order, with what may be done with each', async () => {
    const f = await fan(app, prisma);
    const to = await mashup(f.a);
    videos = {
      [id11('short')]: { title: 'Keeper & the ball', description: '0:00 Intro\n0:20 Goalkeeper lets it through\n1:10 Fans can’t look\nhttps://x.test' },
      [id11('free')]: { license: 'creativeCommon', duration: 'PT45S' },
      [id11('long')]: { duration: 'PT1H2M' },
      [id11('live')]: { live: 'live', duration: 'P0D' },
      [id11('age')]: { age: true },
      [id11('private')]: { private: true },
    };
    hits = ['free', 'short', 'gone', 'long', 'live', 'age', 'private'].map(id11);
    await f.a.post(`/api/mashups/${to}/sources/youtube`, { url: `https://youtu.be/${id11('free')}` }).expect(201);
    asked = [];
    const r = await found(f.a, { q: 'የበረኛ ስህተት', for: to });
    expect(r).toMatchObject({ words: 'goalkeeper mistake', url: 'https://www.youtube.com/results?search_query=goalkeeper%20mistake', used: 1, limit: 5 });
    expect(r.videos.map((v) => [v.id, v.problem, v.reusable, v.here])).toEqual([
      [id11('free'), null, true, true],
      [id11('short'), null, false, false],
      [id11('long'), 'too_long', false, false],
      [id11('live'), 'live', false, false],
      [id11('age'), 'age', false, false],
    ]);
    expect(r.videos[1]).toMatchObject({ title: 'Keeper & the ball', channel: 'A channel', durationMs: 120_000, publishedAt: '2026-05-01T10:00:00Z', thumbnail: `https://i.ytimg.com/vi/${id11('short')}/hq.jpg`, mine: null, url: `https://www.youtube.com/watch?v=${id11('short')}` });
    expect(r.videos[1]!.chapters).toEqual([{ atMs: 20_000, label: 'Goalkeeper lets it through', url: `https://www.youtube.com/watch?v=${id11('short')}&t=20s` }, { atMs: 70_000, label: 'Fans can’t look', url: expect.stringContaining('&t=70s') }]);
    // What YouTube was asked: videos only, safely, in one search and one look at them all.
    expect(asked.map((u) => u.pathname)).toEqual(['/v3/search', '/v3/videos']);
    expect(Object.fromEntries(searches()[0]!.searchParams)).toMatchObject({ q: 'goalkeeper mistake', type: 'video', safeSearch: 'strict', videoDuration: 'any', maxResults: '12' });
    expect(searches()[0]!.searchParams.has('videoLicense')).toBe(false);
  });

  it('asks once for the same search, whoever asks, and filters are another search', async () => {
    const [f, g] = [await fan(app, prisma), await fan(app, prisma)];
    videos = { [id11('one')]: {} };
    hits = [id11('one')];
    expect((await found(f.a, { q: 'Own goals' })).used).toBe(1);
    expect((await found(f.a, { q: 'own  goals' })).used).toBe(1);
    expect((await found(g.a, { q: 'own goals' })).used).toBe(0);
    expect(searches()).toHaveLength(1);
    await found(f.a, { q: 'own goals', reusable: true, length: 'short' });
    expect(Object.fromEntries(searches()[1]!.searchParams)).toMatchObject({ videoLicense: 'creativeCommon', videoDuration: 'short' });
    expect((await mine(f.a)).youtube).toMatchObject({ here: true, used: 2, limit: 5 });
    expect(((await f.a.get('/api/posting/dashboard').expect(200)).body as DashboardDto).usage.searches).toEqual({ used: 2, limit: 5 });
  });

  it('stops at the plan’s searches for the day', async () => {
    const f = await fan(app, prisma);
    for (let i = 0; i < 5; i++) await found(f.a, { q: `own goal ${i}` });
    const no = await search(f.a, { q: 'own goal 6' });
    expect([no.status, no.body.code]).toEqual([429, 'quota_exceeded']);
    expect(searches()).toHaveLength(5);
    // What was found before is still there.
    await found(f.a, { q: 'own goal 0' });
  });

  it('stops at what YouTube allows the whole site, and takes nothing from anybody for it', async () => {
    const f = await fan(app, prisma);
    Object.assign(env, { YOUTUBE_SEARCHES_PER_DAY: 1 });
    await found(f.a, { q: 'first' });
    for (const q of ['second', 'third']) expect((await search(f.a, { q })).body.code).toBe('youtube_searches_used');
    expect(searches()).toHaveLength(1);
    expect((await mine(f.a)).youtube.used).toBe(1);

    // YouTube itself says so first: it isn't asked again that day.
    await app.get(RedisService).client.del(...(await app.get(RedisService).client.keys('youtube:searches:*')));
    Object.assign(env, { YOUTUBE_SEARCHES_PER_DAY: 100 });
    status = 403;
    asked = [];
    for (const q of ['fourth', 'fifth']) expect((await search(f.a, { q }).expect(503)).body.code).toBe('youtube_searches_used');
    expect(searches()).toHaveLength(1);
    expect((await mine(f.a)).youtube.used).toBe(1);
  });

  it('goes on searching after too many at the same moment', async () => {
    const f = await fan(app, prisma);
    videos = { [id11('later')]: {} };
    hits = [id11('later')];
    reason = 'rateLimitExceeded';
    for (status of [403, 429]) expect((await search(f.a, { q: 'too fast' }).expect(503)).body.code).toBe('youtube_unreachable');
    status = 200;
    expect((await found(f.a, { q: 'too fast' })).videos).toHaveLength(1);
    // Google also words the end of the day this way.
    reason = "rateLimitExceeded: Quota exceeded for quota metric 'Search Queries' and limit 'Search Queries per day'";
    status = 429;
    expect((await search(f.a, { q: 'no more today' }).expect(503)).body.code).toBe('youtube_searches_used');
  });

  it('says so when YouTube doesn’t answer, and gives the search back', async () => {
    const f = await fan(app, prisma);
    status = 500;
    expect((await search(f.a, { q: 'own goal' }).expect(503)).body.code).toBe('youtube_unreachable');
    expect((await mine(f.a)).youtube.used).toBe(0);
    status = 200;
    expect((await found(f.a, { q: 'own goal' })).videos).toEqual([]);
  });

  it('without a key: the words, and the way to YouTube’s own page', async () => {
    const f = await fan(app, prisma);
    Object.assign(env, { YOUTUBE_API_KEY: undefined });
    expect((await search(f.a, { q: 'own goal' }).expect(503)).body.code).toBe('youtube_search_off');
    expect((await mine(f.a, 'አስቂኝ ዳኛ')).youtube).toMatchObject({ here: false, words: 'funny referee football', url: 'https://www.youtube.com/results?search_query=funny%20referee%20football' });
    expect(((await f.a.get('/api/posting/dashboard').expect(200)).body as DashboardDto).usage.searches).toBeNull();
    expect(asked).toEqual([]);
    expect((await search(f.a, { q: 'x' }).expect(400)).body.code).toBeTruthy();
  });

  it('knows when the creator has given that video’s file before', async () => {
    const f = await fan(app, prisma);
    const from = await mashup(f.a);
    const to = await mashup(f.a);
    videos = { [id11('mine')]: {} };
    hits = [id11('mine')];
    const sid = await ready(f.id, from, 'Our match', [{ category: 'goal' }], { type: 'YOUTUBE', youtubeId: id11('mine') });
    expect((await found(f.a, { q: 'our match', for: to })).videos).toMatchObject([{ mine: sid, here: false }]);
    await copy(f.a, to, sid).expect(201);
    expect((await found(f.a, { q: 'our match', for: to })).videos).toMatchObject([{ here: true }]);
    await f.a.post(`/api/mashups/${to}/sources/youtube`, { url: `https://youtu.be/${id11('mine')}` }).expect(409);
    const other = await fan(app, prisma);
    expect((await found(other.a, { q: 'our match' })).videos).toMatchObject([{ mine: null }]);
  });
});

describe('what is kept from YouTube', () => {
  const day = 24 * 3600_000;
  const row = (id: string) => prisma.videoSource.findUniqueOrThrow({ where: { id } });
  const linked = async (a: Agent, to: string, name: string) => ((await a.post(`/api/mashups/${to}/sources/youtube`, { url: `https://youtu.be/${id11(name)}` }).expect(201)).body as MashupDto).sources.at(-1)!;

  it('is read again within a month, or forgotten', async () => {
    const f = await fan(app, prisma);
    const to = await mashup(f.a);
    videos = { [id11('stays')]: { title: 'Old name', license: 'creativeCommon' }, [id11('named')]: { title: 'Other' }, [id11('goes')]: { title: 'Soon gone' } };
    const [stays, named, goes] = [await linked(f.a, to, 'stays'), await linked(f.a, to, 'named'), await linked(f.a, to, 'goes')];
    expect(stays).toMatchObject({ title: 'Old name', youtube: { reusable: true } });
    expect(named.youtube!.reusable).toBe(false);
    await f.a.patch(`/api/mashups/${to}/sources/${named.id}`, { title: 'My own name' }).expect(200);
    videos = { [id11('stays')]: { title: 'New name', duration: 'PT3M' }, [id11('named')]: { title: 'Another' } };
    const sources = worker.get(SourcesService);
    asked = [];
    await sources.refreshYoutube(Date.now() + 20 * day);
    expect(asked).toEqual([]);

    await prisma.videoSource.updateMany({ where: { projectId: to }, data: { youtubeAt: new Date(Date.now() - 26 * day) } });
    await worker.get(MaintenanceProcessor).process('guest-sweep');
    expect(asked.map((u) => u.pathname)).toEqual(['/v3/videos']);
    expect(await row(stays.id)).toMatchObject({ title: 'New name', youtubeTitle: 'New name', externalMs: 180_000, license: 'youtube' });
    expect(await row(named.id)).toMatchObject({ title: 'My own name', youtubeTitle: 'Another' });
    expect(await row(goes.id)).toMatchObject({ title: `YouTube ${id11('goes')}`, youtubeTitle: null, channel: null, thumbnailUrl: null, externalMs: null, youtubeAt: null, youtubeId: id11('goes') });

    // YouTube can't be asked for days: at the end of the month it goes all the same.
    status = 500;
    await prisma.videoSource.update({ where: { id: stays.id }, data: { youtubeAt: new Date(Date.now() - 28 * day) } });
    await sources.refreshYoutube();
    expect(await row(stays.id)).toMatchObject({ title: 'New name', channel: 'A channel' });
    await prisma.videoSource.update({ where: { id: stays.id }, data: { youtubeAt: new Date(Date.now() - 29.5 * day) } });
    await sources.refreshYoutube();
    expect(await row(stays.id)).toMatchObject({ title: `YouTube ${id11('stays')}`, channel: null });
  });

  it('without a key, too; and goes at once with its mashup', async () => {
    Object.assign(env, { YOUTUBE_API_KEY: undefined });
    const f = await fan(app, prisma);
    const to = await mashup(f.a);
    videos = { [id11('open')]: { title: 'Before' } };
    const s = await linked(f.a, to, 'open');
    await prisma.videoSource.update({ where: { id: s.id }, data: { youtubeAt: new Date(Date.now() - 26 * day) } });
    videos = { [id11('open')]: { title: 'After' } };
    await worker.get(SourcesService).refreshYoutube();
    expect(await row(s.id)).toMatchObject({ title: 'After', license: null });
    await f.a.delete(`/api/studio/projects/${to}`).expect(200);
    expect(await row(s.id)).toMatchObject({ title: 'YouTube', youtubeId: null, youtubeTitle: null, channel: null, thumbnailUrl: null, youtubeAt: null });
  });

  it('names the reused videos in the words a finished one is posted with, and only those that are in it', async () => {
    const f = await fan(app, prisma);
    const p = await mashup(f.a);
    const cc = await ready(f.id, p, 'Renamed', [], { type: 'YOUTUBE', youtubeId: id11('credit'), youtubeTitle: 'Village cup final', channel: 'Village TV', license: 'creativeCommon' });
    await ready(f.id, p, 'Unused', [], { type: 'YOUTUBE', youtubeId: id11('unused'), youtubeTitle: 'Unused', channel: 'Nobody', license: 'creativeCommon' });
    const own = await ready(f.id, p, 'My phone', []);
    const m = (await f.a.get(`/api/mashups/${p}`).expect(200)).body as MashupDto;
    const saved = (await f.a.put(`/api/mashups/${p}/timeline`, { version: m.timelineVersion, clips: [clip(cc, 0), clip(own, 0)] }).expect(200)).body as { clips: object[] };
    const out = await media.put({ ownerId: f.id, kind: 'VIDEO', source: 'RENDER', body: Buffer.from(randomUUID()), mime: 'video/mp4', width: 720, height: 1280, durationMs: 4000 });
    await prisma.renderJob.create({ data: { userId: f.id, projectId: p, status: 'SUCCEEDED', idempotencyKey: randomUUID(), resolution: 720, outputAssetId: out.id, startedAt: new Date(), finishedAt: new Date(), snapshot: { settings: m.settings, scenes: [], mashup: { clips: saved.clips, style: 'deadpan' } } as unknown as Prisma.InputJsonValue } });
    const kit = (await f.a.get(`/api/posting/${p}`).expect(200)).body as PostingDto;
    expect(kit.credit).toBe(`With clips from these videos (Creative Commons BY, edited):\n“Village cup final”, Village TV: https://youtu.be/${id11('credit')}`);
  });
});
