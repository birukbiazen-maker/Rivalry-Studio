import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
const run = Date.now().toString(36);
const zeru = `zeru${run}@example.test`;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));

describe('authentication', () => {
  it('registers, sets httpOnly cookies and returns the profile', async () => {
    const a = agent(app);
    const res = await a.post('/api/auth/register', { email: zeru.replace('zeru', 'Zeru'), username: `Zeru_${run}`, displayName: 'Zeru', password: PASSWORD, acceptTerms: true });
    expect(res.status).toBe(201);
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => c.startsWith('rv_at=') && /HttpOnly/i.test(c))).toBe(true);
    expect(cookies.some((c) => c.startsWith('rv_rt=') && /Path=\/api\/auth/i.test(c))).toBe(true);
    const me = await a.get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ email: zeru, username: `zeru_${run}`, onboarded: false, plan: { code: 'free' } });
    // Free plan monthly credits are granted lazily, exactly once.
    expect(me.body.credits).toBe(40);
    expect((await a.get('/api/me')).body.credits).toBe(40);
  });

  it('rejects duplicate emails and usernames with clear codes', async () => {
    const a = agent(app);
    const base = { displayName: 'X', password: PASSWORD, acceptTerms: true };
    await a.post('/api/auth/register', { ...base, email: `dup${run}@example.test`, username: `dup_${run}` }).expect(201);
    const e = await agent(app).post('/api/auth/register', { ...base, email: `dup${run}@example.test`, username: `other_${run}` });
    expect(e.status).toBe(409);
    expect(e.body.code).toBe('email_taken');
    const u = await agent(app).post('/api/auth/register', { ...base, email: `other${run}@example.test`, username: `dup_${run}` });
    expect(u.status).toBe(409);
    expect(u.body.code).toBe('username_taken');
  });

  it('validates input', async () => {
    const res = await agent(app).post('/api/auth/register', { email: 'not-an-email', username: 'a', displayName: '', password: 'short', acceptTerms: true });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation_failed');
  });

  it('rejects wrong passwords without revealing which part was wrong', async () => {
    const res = await agent(app).post('/api/auth/login', { email: zeru, password: 'wrong-password-1' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('invalid_credentials');
    const missing = await agent(app).post('/api/auth/login', { email: 'nobody@example.test', password: 'wrong-password-1' });
    expect(missing.body.code).toBe('invalid_credentials');
  });

  it('requires the CSRF header on mutations', async () => {
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email: zeru, password: PASSWORD });
    expect(res.status).toBe(403);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const a = agent(app);
    await a.post('/api/auth/login', { email: zeru, password: PASSWORD }).expect(200);
    const first = await a.post('/api/auth/refresh');
    expect(first.status).toBe(200);
    const oldCookie = (([] as string[]).concat(first.req.getHeader('cookie') as string)[0] ?? '').match(/rv_rt=([^;]+)/)?.[1];
    expect(oldCookie).toBeTruthy();
    await a.post('/api/auth/refresh').expect(200);
    // Replaying an already-rotated token is treated as theft.
    const replay = await request(app.getHttpServer()).post('/api/auth/refresh').set('X-Requested-With', 'rivalry').set('Cookie', `rv_rt=${oldCookie}`);
    expect(replay.status).toBe(401);
    const afterTheft = await a.post('/api/auth/refresh');
    expect(afterTheft.status).toBe(401);
  });

  it('logs out', async () => {
    const a = agent(app);
    await a.post('/api/auth/login', { email: zeru, password: PASSWORD }).expect(200);
    await a.post('/api/auth/logout').expect(200);
    expect((await a.get('/api/me')).status).toBe(401);
  });
});

describe('authorization', () => {
  it('blocks anonymous access to private routes and non-admins from admin routes', async () => {
    expect((await request(app.getHttpServer()).get('/api/me')).status).toBe(401);
    const { a } = await fan(app, prisma);
    expect((await a.get('/api/admin/stats')).status).toBe(403);
  });

  it('isolates projects between users', async () => {
    const owner = await fan(app, prisma);
    const other = await fan(app, prisma);
    const p = await owner.a.post('/api/studio/projects', { title: 'Mine', contentType: 'banter', language: 'en', body: 'Spurs fans in August: this is our year.', clubId: null, rivalClubId: null, fixtureId: null, humorStyle: null, meme: null, sourceGenerationId: null });
    expect(p.status).toBe(201);
    expect((await other.a.get(`/api/studio/projects/${p.body.id}`)).status).toBe(403);
    expect((await other.a.delete(`/api/studio/projects/${p.body.id}`)).status).toBe(403);
  });

  it('blocks suspended accounts', async () => {
    const f = await fan(app, prisma);
    await prisma.user.update({ where: { id: f.id }, data: { suspendedAt: new Date() } });
    expect((await f.a.get('/api/me')).status).toBe(403);
  });
});

describe('onboarding & preferences', () => {
  it("rejects a club as its own rival and moderates profile text", async () => {
    const a = agent(app);
    await a.post('/api/auth/register', { email: `onb${run}@example.test`, username: `onb_${run}`, displayName: 'Onb', password: PASSWORD, acceptTerms: true }).expect(201);
    const ars = (await prisma.club.findUniqueOrThrow({ where: { slug: 'arsenal' } })).id;
    const bad = await a.post('/api/me/onboarding', { favoriteClubId: ars, rivalClubIds: [ars], language: 'am', country: 'ET', humorStyles: ['funny'], contentPreferences: ['memes'] });
    expect(bad.status).toBe(400);
    const sg = (await prisma.club.findUniqueOrThrow({ where: { slug: 'saint-george' } })).id;
    const ok = await a.post('/api/me/onboarding', { favoriteClubId: sg, rivalClubIds: [ars], language: 'am', country: 'ET', humorStyles: ['funny'], contentPreferences: ['memes'] });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ onboarded: true, language: 'am', favoriteClub: { slug: 'saint-george' } });
    const threat = await a.patch('/api/me/profile', { bio: 'I will kill you after the derby' });
    expect(threat.status).toBe(422);
    expect(threat.body.code).toBe('moderation_blocked');
  });
});
