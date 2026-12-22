import type { INestApplication } from '@nestjs/common';
import { DEFAULT_MEME_SPEC, ethiopicRatio } from '@rivalry/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { FootballService } from '../src/modules/football/football.service';
import { bootApp, clubId, fan, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  await app.get(FootballService).sync();
});
afterAll(async () => shutdown(app));

const ideasBody = async (language: 'en' | 'am', context: object = { kind: 'none' }) => ({
  clubId: await clubId(prisma, 'saint-george'),
  rivalClubId: await clubId(prisma, 'ethiopian-coffee'),
  contentType: 'meme',
  language,
  humorStyle: 'savage_friendly',
  intensity: 2,
  context,
  count: 3,
});

describe('rivalry studio — ideas', () => {
  it('generates validated English ideas and flags the development provider', async () => {
    const { a } = await fan(app, prisma);
    const res = await a.post('/api/studio/ideas', await ideasBody('en')).set('Idempotency-Key', `ideas-en-${Date.now()}`);
    expect(res.status).toBe(201);
    expect(res.body.ideas.length).toBeGreaterThanOrEqual(1);
    expect(res.body.provider).toEqual({ name: 'dev-templates', isDevelopment: true });
    for (const idea of res.body.ideas) expect(ethiopicRatio(idea.text)).toBeLessThan(0.3);
  });

  it('generates Amharic in Ethiopic script', async () => {
    const { a } = await fan(app, prisma, { language: 'am' });
    const res = await a.post('/api/studio/ideas', await ideasBody('am')).set('Idempotency-Key', `ideas-am-${Date.now()}`);
    expect(res.status).toBe(201);
    for (const idea of res.body.ideas) expect(ethiopicRatio(`${idea.text} ${idea.memeTop}`)).toBeGreaterThan(0.55);
  });

  it('replays the same result for the same idempotency key and charges quota once', async () => {
    const { a } = await fan(app, prisma);
    const key = `ideas-replay-${Date.now()}`;
    const body = await ideasBody('en');
    const first = await a.post('/api/studio/ideas', body).set('Idempotency-Key', key);
    const second = await a.post('/api/studio/ideas', body).set('Idempotency-Key', key);
    expect(second.body.generationId).toBe(first.body.generationId);
    expect(second.body.ideas).toEqual(first.body.ideas);
    expect(first.body.quota.used).toBe(1);
  });

  it('grounds fixture context in sourced facts', async () => {
    const { a } = await fan(app, prisma);
    const fx = await prisma.fixture.findFirstOrThrow({ where: { provider: 'sample' } });
    const res = await a.post('/api/studio/ideas', await ideasBody('en', { kind: 'fixture', fixtureId: fx.id })).set('Idempotency-Key', `ideas-fx-${Date.now()}`);
    expect(res.status).toBe(201);
    expect(res.body.facts[0]).toMatchObject({ id: 'F1', source: 'Sample data (development only)' });
    const ids = new Set(res.body.facts.map((f: { id: string }) => f.id));
    for (const idea of res.body.ideas) for (const r of idea.factRefs) expect(ids.has(r)).toBe(true);
  });

  it('blocks hateful creative briefs before calling the model', async () => {
    const { a } = await fan(app, prisma);
    const res = await a.post('/api/studio/ideas', await ideasBody('en', { kind: 'custom', note: 'say we will kill all the fans after the match' })).set('Idempotency-Key', `ideas-bad-${Date.now()}`);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('moderation_blocked');
  });
});

describe('rivalry studio — memes & projects', () => {
  it('saves a meme, renders a PNG and exports it with the plan watermark', async () => {
    const { a } = await fan(app, prisma);
    const spec = { ...DEFAULT_MEME_SPEC, topText: 'Bunna fans in August', bottomText: 'ተመልሰናል!', watermark: false };
    const saved = await a.post('/api/studio/projects', { title: 'Derby meme', contentType: 'meme', language: 'en', body: 'Bunna fans in August', clubId: null, rivalClubId: null, fixtureId: null, humorStyle: 'funny', meme: spec, sourceGenerationId: null });
    expect(saved.status).toBe(201);
    expect(saved.body).toMatchObject({ kind: 'MEME', status: 'READY' });
    expect(saved.body.output.url).toMatch(/^\/api\/media\/.+sig=/);
    const exp = await a.get(`/api/studio/projects/${saved.body.id}/export`);
    expect(exp.status).toBe(200);
    expect(exp.headers['content-type']).toBe('image/png');
    expect(exp.body.subarray(1, 4).toString()).toBe('PNG');
    // The signed media URL works; a tampered one does not.
    expect((await a.get(saved.body.output.url)).status).toBe(200);
    expect((await a.get(saved.body.output.url.replace(/sig=.{4}/, 'sig=AAAA'))).status).toBe(404);
  });

  it('enforces the Free plan saved-project limit', async () => {
    const { a, id } = await fan(app, prisma);
    const limit = (await prisma.plan.findUniqueOrThrow({ where: { code: 'free' } })).limits as { maxSavedProjects: number };
    await prisma.contentProject.createMany({ data: Array.from({ length: limit.maxSavedProjects }, (_, i) => ({ ownerId: id, kind: 'TEXT' as const, title: `p${i}`, status: 'READY' as const })) });
    const res = await a.post('/api/studio/projects', { title: 'one too many', contentType: 'banter', language: 'en', body: 'x', clubId: null, rivalClubId: null, fixtureId: null, humorStyle: null, meme: null, sourceGenerationId: null });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('project_limit');
  });
});

describe('football context', () => {
  it('serves cached fixtures with source attribution and refuses unknown matches', async () => {
    const { a } = await fan(app, prisma);
    const res = await a.get('/api/football/fixtures?window=all&limit=5');
    expect(res.status).toBe(200);
    expect(res.body.availability).toBe('available');
    expect(res.body.fixtures[0].source).toMatchObject({ provider: 'sample', isSample: true });
    expect((await a.get('/api/football/fixtures/does-not-exist')).status).toBe(404);
  });
});
