import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { recipeOf } from '@sceneai/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { WorkerModule } from '../src/worker.module';
import { type Agent, agent, bootApp, fan, grant, shutdown } from './helpers';

/**
 * Someone else's things, by their real ids. Ids are hard to guess, but they leak (a link, a
 * screenshot, a log), so no route may rely on that.
 */
let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let owner: { a: Agent; id: string };
let stranger: { a: Agent; id: string };
/** The owner's things, by the start of the routes they belong to. */
let ids: Record<string, string>;
const key = () => `stranger-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const text = { title: 'My notes', contentType: 'banter', language: 'en', body: 'Only for me', clubId: null, rivalClubId: null, fixtureId: null, humorStyle: null, meme: null, sourceGenerationId: null };

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  owner = await fan(app, prisma);
  stranger = await fan(app, prisma);
  await grant(prisma, owner.id, 500);
  await grant(prisma, stranger.id, 500);
  const video = await owner.a
    .post('/api/video/projects', { idea: 'My rival celebrates a goal that was offside', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null })
    .set('Idempotency-Key', key())
    .expect(201);
  await worker.get(MediaProcessor).process(video.body.job.id, 1, 3);
  const { scenes } = (await owner.a.get(`/api/video/projects/${video.body.project.id}`).expect(200)).body as { scenes: { id: string }[] };
  const note = await owner.a.post('/api/studio/projects', text).expect(201);
  const image = await owner.a.post('/api/studio/images', { prompt: 'A lonely goalkeeper', visualStyle: 'poster', format: 'square', clubId: null, rivalClubId: null }).set('Idempotency-Key', key()).expect(201);
  const competitionId = (await prisma.league.findFirstOrThrow()).id;
  const league = await prisma.predictionLeague.create({ data: { name: 'Just my friends', token: key().padEnd(24, 'x'), competitionId, ownerId: owner.id, members: { create: { userId: owner.id } } } });
  const five = ['low_left', 'low_left', 'middle', 'high_right', 'low_right'];
  const shootout = await owner.a.post('/api/shootouts', { picks: { shots: five, dives: five } }).expect(201);
  const post = await owner.a.post('/api/posts', { body: 'Coffee first, derby after', language: 'en' }).expect(201);
  const mashup = await owner.a.post('/api/mashups', { language: 'en', aspectRatio: '9:16' }).expect(201);
  const source = await owner.a.post(`/api/mashups/${mashup.body.id}/sources`, { type: 'upload', name: 'derby.mp4', bytes: 1000, role: null, rights: true }).expect(201);
  const moment = await prisma.sourceMoment.create({ data: { sourceId: source.body.sourceId, startMs: 0, endMs: 2000, peakMs: 1000, category: 'other', emotion: 'unknown', signals: {}, comedy: 50, confidence: 30, evidence: 'signals' } });
  const answer = await prisma.copilotMessage.create({ data: { projectId: mashup.body.id, fromCreator: false, notes: [] } });
  const format = await owner.a.post('/api/mashup-formats', { name: 'My own way', recipe: recipeOf('worst', 'en') }).expect(201);
  const comment = await owner.a.post(`/api/posts/${post.body.id}/comments`, { body: 'Buna!' }).expect(201);
  ids = {
    '/api/video/projects/': video.body.project.id,
    '/api/studio/projects/': note.body.id,
    '/api/studio/images/': image.body.id ?? image.body.job?.id,
    '/api/video/shootouts/': shootout.body.token,
    '/api/jobs/': video.body.job.id,
    '/api/predictions/leagues/': league.id,
    '/api/posts/': post.body.id,
    '/api/mashups/': mashup.body.id,
    '/api/mashup-formats/': format.body.id,
    '/api/posting/': mashup.body.id,
    ':sid': source.body.sourceId,
    ':mid': moment.id,
    ':messageId': answer.id,
    '/api/comments/': comment.body.id,
    ':sceneId': scenes[0]!.id,
    ':jobId': video.body.job.id,
    ':userId': owner.id,
  };
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

/** Meant for others: public, by invitation (the token is the key), or about the caller's own things. */
const FOR_OTHERS = /^(post|delete) \/api\/posts\/:id\/(reactions|comments|share|pass)$|\/api\/(fan-invites|prediction-invites|communities|challenges|users|predictions\/matches)\//;
/** A body the route accepts, so that what refuses the call is whose thing it is. */
const BODIES: Record<string, object> = {
  'patch /api/video/projects/:id': { title: 'Mine now' },
  'post /api/video/projects/:id/scenes': { afterSceneId: null },
  'post /api/video/projects/:id/moments': { moment: 'penalty_miss', afterSceneId: null },
  'patch /api/video/projects/:id/scenes/:sceneId': { caption: 'Mine now' },
  'post /api/video/projects/:id/scenes/:sceneId/regenerate': { what: 'image' },
  'put /api/video/projects/:id/scripts/:jobId/rating': { liked: true, reasons: [] },
  'put /api/studio/projects/:id': text,
  'post /api/video/shootouts/:token': { language: 'en' },
  'patch /api/predictions/leagues/:id': { name: 'My league now' },
  'put /api/predictions/leagues/:id/teasing': { teasing: true },
  'patch /api/mashups/:id': { title: 'Mine now' },
  'post /api/mashups/:id/sources/youtube': { url: 'https://youtu.be/dQw4w9WgXcQ' },
  'post /api/mashups/:id/sources/copy': { sourceId: 'any' },
  'post /api/mashups/:id/sources': { type: 'upload', name: 'mine.mp4', bytes: 1000, rights: true },
  'post /api/mashups/:id/sources/:sid/file': { name: 'mine.mp4', bytes: 1000, rights: true },
  'patch /api/mashups/:id/sources/:sid': { title: 'Mine now' },
  'patch /api/mashups/:id/moments/:mid': { hidden: true },
  'post /api/mashups/:id/copilot': { action: 'funnier' },
  'put /api/mashups/:id/timeline': { version: 0, clips: [] },
  'put /api/posting/:id': { title: 'Mine now', description: '', hashtags: [] },
  'post /api/posting/:id/cover': { renderId: 'any', atMs: 0, headline: 'Mine now', look: 'shout', place: 'top' },
  'post /api/posting/:id/exports': { renderId: 'any', to: 'file' },
  'put /api/posting/:id/link': { renderId: 'any', url: 'https://youtu.be/dQw4w9WgXcQ' },
  'post /api/posting/:id/unlink': { renderId: 'any', to: 'youtube' },
  'put /api/mashup-formats/:id': { name: 'Mine now', recipe: recipeOf('fails', 'en') },
};

describe('someone else’s things', () => {
  const routes = () => {
    const http = app.getHttpAdapter().getInstance() as { router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } };
    return http.router.stack.flatMap((l) => (l.route ? Object.keys(l.route.methods).map((method) => ({ method, path: l.route!.path })) : [])).filter((r) => r.path.includes('/:'));
  };
  const call = (a: Agent, method: string, path: string, body?: object) => {
    const r = method === 'get' ? a.get(path) : a[method as 'post' | 'put' | 'patch' | 'delete'](path, body);
    return r.set('Idempotency-Key', key()).timeout(20_000);
  };

  it('are out of reach on every route that takes an id, staff routes included', async () => {
    const watched = ['/api/video/projects/', '/api/studio/projects/', '/api/predictions/leagues/', '/api/mashups/'];
    const before = await Promise.all(watched.map(async (p) => (await owner.a.get(p + ids[p]).expect(200)).body.updatedAt ?? null));
    const tried: string[] = [];
    const wrong: string[] = [];
    for (const { method, path } of routes()) {
      const name = `${method} ${path}`;
      if (FOR_OTHERS.test(name)) continue;
      const start = Object.keys(ids).find((k) => path.startsWith(k));
      const url = path.replace(':sceneId', ids[':sceneId']!).replace(':jobId', ids[':jobId']!).replace(':userId', ids[':userId']!).replace(':sid', ids[':sid']!).replace(':mid', ids[':mid']!).replace(':messageId', ids[':messageId']!).replace(':n', '0').replace(/:\w+/, (start && ids[start]) ?? 'none') + (path.endsWith('/tease') ? `?week=2026-12-22&friendId=${owner.id}` : '');
      if ((await call(agent(app), method, url)).body?.code !== 'unauthorized') continue; // public
      const res = await call(stranger.a, method, url, name === 'post /api/video/projects/:id/scenes/reorder' ? { sceneIds: [ids[':sceneId']] } : name === 'put /api/mashups/:id/sources/order' ? { sourceIds: [ids[':sid']] } : BODIES[name]);
      tried.push(name);
      // Refused for whose it is, not for how it was asked: a 400 would hide a missing check.
      if (![403, 404].includes(res.status)) wrong.push(`${name}: ${res.status} ${JSON.stringify(res.body).slice(0, 160)}`);
    }
    expect(wrong).toEqual([]);
    expect(tried.length).toBeGreaterThan(35);
    expect(tried).toContain('post /api/video/projects/:id/render');
    expect(tried).toContain('get /api/studio/projects/:id/export');
    expect(tried).toContain('get /api/jobs/:id/events');
    expect(tried).toContain('put /api/posting/:id');
    expect(tried).toContain('delete /api/posts/:id');
    expect(tried).toContain('post /api/video/shootouts/:token');
    expect(tried).toContain('put /api/mashups/:id/sources/:sid/parts/:n');
    expect(tried).toContain('post /api/mashups/:id/sources/copy');
    expect(tried).toContain('put /api/mashups/:id/timeline');
    expect(tried).toContain('post /api/mashups/:id/voices');
    expect(tried).toContain('post /api/mashups/:id/copilot');
    expect(tried).toContain('post /api/mashups/:id/copilot/:messageId/undo');
    expect(tried).toContain('put /api/mashup-formats/:id');
    expect(tried).toContain('delete /api/mashup-formats/:id');
    // And nothing happened to them.
    const after = await Promise.all(watched.map(async (p) => (await owner.a.get(p + ids[p]).expect(200)).body.updatedAt ?? null));
    expect(after).toEqual(before);
    expect((await owner.a.get(`/api/mashups/${ids['/api/mashups/']}`).expect(200)).body.sources).toEqual([expect.objectContaining({ id: ids[':sid'], title: 'derby', status: 'uploading' })]);
    expect((await owner.a.get('/api/mashup-formats').expect(200)).body).toEqual([expect.objectContaining({ id: ids['/api/mashup-formats/'], name: 'My own way' })]);
    expect((await owner.a.get(`/api/jobs/${ids['/api/jobs/']}`).expect(200)).body.status).toBe('SUCCEEDED');
  });

  it('can’t be used in one’s own: their picture in a scene, their creation in a post', async () => {
    const theirs = await prisma.mediaAsset.create({ data: { ownerId: owner.id, kind: 'IMAGE', source: 'UPLOAD', storageKey: `none/${key()}`, mime: 'image/png', bytes: 1, checksum: 'x' } });
    const mine = await stranger.a
      .post('/api/video/projects', { idea: 'My rival sings in the shower after a draw', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null })
      .set('Idempotency-Key', key())
      .expect(201);
    await worker.get(MediaProcessor).process(mine.body.job.id, 1, 3);
    const project = mine.body.project.id as string;
    const { scenes } = (await stranger.a.get(`/api/video/projects/${project}`).expect(200)).body as { scenes: { id: string }[] };
    const refused = async (r: ReturnType<Agent['post']>) => expect([403, 404]).toContain((await r).status);
    await refused(stranger.a.patch(`/api/video/projects/${project}/scenes/${scenes[0]!.id}`, { imageAssetId: theirs.id }));
    // Their scene, through a project of one's own.
    await refused(stranger.a.patch(`/api/video/projects/${project}/scenes/${ids[':sceneId']}`, { caption: 'Mine now' }));
    await refused(stranger.a.delete(`/api/video/projects/${project}/scenes/${ids[':sceneId']}`));
    await refused(stranger.a.post('/api/posts', { body: 'Look what I made', language: 'en', projectId: ids['/api/video/projects/'] }));
    await refused(stranger.a.patch('/api/me', { avatarAssetId: theirs.id }));
  });
});
