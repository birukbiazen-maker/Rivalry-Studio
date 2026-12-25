import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { GUEST_CREDITS, GUEST_KEEP_DAYS } from '@sceneai/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { env } from '../src/config/env';
import { GuestsService } from '../src/modules/auth/guests.service';
import { Mailer } from '../src/modules/mail/mailer';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { type Agent, agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let guests: GuestsService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  guests = worker.get(GuestsService);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`;
const DAY = 86_400_000;

async function guest() {
  const a = agent(app);
  await a.post('/api/auth/guest').expect(200);
  const id = (await a.get('/api/me').expect(200)).body.id as string;
  return { a, id };
}
const create = (a: Agent, key = `guest-${uniq()}`) =>
  a
    .post('/api/video/projects', { idea: 'My rival celebrates a goal that was offside', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null })
    .set('Idempotency-Key', key);
/** A guest with a written script: the state in which most of them first see their video. */
async function scripted() {
  const g = await guest();
  const res = await create(g.a).expect(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return { ...g, project: res.body.project.id as string };
}
/** Renders a cut of two scenes: a real video, made sooner. */
const startRender = async (a: Agent, project: string) => {
  const { scenes } = (await a.get(`/api/video/projects/${project}`).expect(200)).body as { scenes: { id: string }[] };
  for (const s of scenes.slice(2)) await a.delete(`/api/video/projects/${project}/scenes/${s.id}`).expect(200);
  return (await a.post(`/api/video/projects/${project}/render`).set('Idempotency-Key', `render-${uniq()}`).expect(201)).body.id as string;
};

async function signUp(a: Agent, next?: string) {
  const send = vi.spyOn(app.get(Mailer), 'send');
  const email = `joined${uniq()}@example.test`;
  await a.post('/api/auth/register', { email, username: `joined_${uniq()}`, displayName: 'Joined', password: PASSWORD, acceptTerms: true, next }).expect(202);
  const text = send.mock.calls.at(-1)![0].text;
  return { email, text, token: /verify-email\?token=([A-Za-z0-9_-]+)/.exec(text)![1]! };
}

describe('starting without an account', () => {
  it('gives a visitor a session with credits for one video, and no way to sign in', async () => {
    const { a, id } = await guest();
    const me = (await a.get('/api/me').expect(200)).body;
    expect(me).toMatchObject({ guest: { projectId: null }, credits: GUEST_CREDITS, email: null, onboarded: false, plan: { code: 'free' } });
    // Asking again keeps the guest, and the credits are not topped up.
    await a.post('/api/auth/guest').expect(200);
    expect((await a.get('/api/me').expect(200)).body).toMatchObject({ id, credits: GUEST_CREDITS });
    const row = await prisma.user.findUniqueOrThrow({ where: { id } });
    await agent(app).post('/api/auth/login', { email: row.email, password: PASSWORD }).expect(401);
    // The database refuses a guest anyone could sign in to.
    await expect(prisma.user.update({ where: { id }, data: { passwordHash: 'x' } })).rejects.toThrow();
  });

  it('never replaces the session of someone already signed in', async () => {
    const { a, id } = await fan(app, prisma);
    await a.post('/api/auth/guest').expect(200);
    expect((await a.get('/api/me').expect(200)).body).toMatchObject({ id, guest: null });
  });

  it('needs the same-site header, and stops when the day’s allowance is used or it is turned off', async () => {
    await agent(app).raw.post('/api/auth/guest').expect(403);
    const before = { ...env };
    try {
      env.GUEST_VIDEOS_PER_DAY = 0;
      expect((await agent(app).post('/api/auth/guest').expect(429)).body.code).toBe('guest_limit');
      // Asked of the service: the route's own limiter would answer first at these numbers.
      Object.assign(env, before, { GUEST_VIDEOS_PER_IP_PER_DAY: 1, GUEST_VIDEOS_PER_DAY: 1_000_000, RATE_LIMIT_MULTIPLIER: 1 });
      const [here, there] = [`test-${uniq()}`, `test-${uniq()}`];
      await guests.create({ ip: here, language: 'en' });
      await expect(guests.create({ ip: here, language: 'en' })).rejects.toMatchObject({ code: 'guest_limit' });
      await guests.create({ ip: there, language: 'am' });
    } finally {
      Object.assign(env, before);
    }
  });

  it('is one video each, even for two requests at once; a script that failed does not count', async () => {
    const { a } = await guest();
    const both = await Promise.all([create(a), create(a)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 403]);
    expect(both.find((r) => r.status === 403)!.body.code).toBe('signup_required');
    const made = both.find((r) => r.status === 201)!.body.project.id;
    await prisma.contentProject.update({ where: { id: made }, data: { status: 'FAILED' } });
    await create(a).expect(201);
    expect((await create(a)).body.code).toBe('signup_required');
    // So that someone who comes back finds it: not the failed one, the one that worked.
    const { projectId } = (await a.get('/api/me').expect(200)).body.guest;
    expect(projectId).toBeTruthy();
    expect(projectId).not.toBe(made);
  });

  it('keeps to what the Free plan makes: 15 seconds, with the watermark', async () => {
    const { a, project } = await scripted();
    const p = await a.patch(`/api/video/projects/${project}`, { settings: { watermark: false } });
    expect(p.status === 200 ? p.body.settings.watermark : p.body.code).toEqual(p.status === 200 ? true : 'plan_limit');
    const other = await guest();
    const long = await other.a.post('/api/video/projects', { idea: 'A minute-long derby epic', format: 'derby_roast', durationSec: 60, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null }).set('Idempotency-Key', `long-${uniq()}`);
    expect([long.status, long.body.code]).toEqual([402, 'plan_limit']);
  });
});

describe('what a guest can reach', () => {
  /** Every route of the running app, so one added later is covered without anyone remembering to. */
  const routes = () => {
    const http = app.getHttpAdapter().getInstance() as { router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } };
    return http.router.stack.flatMap((l) => (l.route ? Object.keys(l.route.methods).map((m) => ({ method: m, path: l.route!.path })) : []));
  };
  const call = (a: Agent, r: { method: string; path: string }) => {
    const url = r.path.replace(/:\w+/g, 'none');
    return r.method === 'get' ? a.get(url) : (a[r.method as 'post' | 'put' | 'patch' | 'delete'])(url);
  };

  it('is their video and nothing else: every other signed-in route asks them to sign up', async () => {
    const { a } = await guest();
    const all = routes();
    expect(all.length).toBeGreaterThan(100);
    const open: string[] = [];
    const wrong: string[] = [];
    for (const r of all) {
      if ((await call(agent(app), r)).body?.code !== 'unauthorized') continue; // public
      const res = await call(a, r);
      if (res.body?.code === 'signup_required') continue;
      open.push(`${r.method} ${r.path}`);
      if (res.body?.code === 'unauthorized') wrong.push(r.path);
    }
    expect(wrong).toEqual([]);
    // (Refreshing is how a guest's session lasts; it says "unauthorized" to those with none.)
    const allowed = /^(post \/api\/auth\/refresh|get \/api\/me|post \/api\/media\/upload|(get|post) \/api\/jobs\/:id(\/cancel|\/events)?|\w+ \/api\/video\/projects(\/.*)?)$/;
    expect(open.filter((o) => !allowed.test(o))).toEqual([]);
    expect(open).toContain('post /api/video/projects/:id/render');
    // The two that matter most, by name.
    expect(open).not.toContain('get /api/studio/projects/:id/export');
    expect(open).not.toContain('post /api/posts');
    expect(open.filter((o) => o.includes('friend'))).toEqual([]);
  });

  it('is only their own video, and a few files of their own', async () => {
    const [mine, theirs] = [await scripted(), await guest()];
    await theirs.a.get(`/api/video/projects/${mine.project}`).expect((r) => expect([403, 404]).toContain(r.status));
    await prisma.mediaAsset.createMany({ data: Array.from({ length: 12 }, (_, i) => ({ ownerId: mine.id, kind: 'IMAGE' as const, source: 'UPLOAD' as const, storageKey: `none/${mine.id}/${i}`, mime: 'image/png', bytes: 1, checksum: 'x' })) });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const up = await mine.a.raw.post('/api/media/upload?purpose=scene').set('X-Requested-With', 'sceneai').attach('file', png, 'a.png');
    expect([up.status, up.body.code]).toEqual([403, 'signup_required']);
  });

  it('leaves no trace of guests among fans', async () => {
    const { a, id } = await guest();
    const row = await prisma.user.findUniqueOrThrow({ where: { id } });
    await agent(app).get(`/api/users/${row.username}`).expect(404);
    expect((await agent(app).get('/api/users/search?q=guest').expect(200)).body.map((u: { id: string }) => u.id)).not.toContain(id);
    // On public pages they are a visitor like any other.
    await a.get('/api/feed').expect(200);
    const admin = await fan(app, prisma);
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    expect((await admin.a.get('/api/admin/users?q=guest_').expect(200)).body.items).toEqual([]);
    expect((await admin.a.get('/api/admin/stats').expect(200)).body.users.guests7d).toBeGreaterThan(0);
  });
});

describe('signing up', () => {
  it('brings the finished video along when the email is confirmed on another device', async () => {
    const { a, id, project } = await scripted();
    const render = await startRender(a, project);
    await worker.get(RenderProcessor).process(render, 1, 2);
    const done = (await a.get(`/api/jobs/${render}`).expect(200)).body;
    expect(done).toMatchObject({ status: 'SUCCEEDED', output: { mime: 'video/mp4' } });
    // Watching is free; taking or posting it is not.
    expect((await a.get(`/api/studio/projects/${project}/export`).expect(403)).body.code).toBe('signup_required');
    expect((await a.post('/api/posts', { body: 'Look', projectId: project, language: 'en' }).expect(403)).body.code).toBe('signup_required');
    expect(await prisma.notification.count({ where: { userId: id } })).toBe(0);

    const next = `/studio/video/${project}/render/${render}`;
    const { token, text } = await signUp(a, next);
    expect(text).toContain(encodeURIComponent(next));
    // Signing up is not enough: the address has to be theirs.
    await a.get(`/api/studio/projects/${project}/export`).expect(403);

    const phone = agent(app);
    await phone.post('/api/auth/verify-email', { token }).expect(200);
    const me = (await phone.get('/api/me').expect(200)).body;
    expect(me).toMatchObject({ guest: null, emailVerified: true, credits: 40 });
    expect((await phone.get(`/api/jobs/${render}`).expect(200)).body.output.id).toBe(done.output.id);
    const file = await phone.get(`/api/studio/projects/${project}/export`).expect(200);
    expect(file.headers['content-type']).toContain('video/mp4');
    expect((await phone.get('/api/studio/projects').expect(200)).body.items.map((p: { id: string }) => p.id)).toEqual([project]);
    await phone.post('/api/posts', { body: 'Made before I even had an account', projectId: project, language: 'en' }).expect(201);
    expect(await prisma.userBadge.count({ where: { userId: me.id, badge: { code: 'director' } } })).toBe(1);

    // The guest is over, on the first device too, and its row keeps only the ledger.
    await a.get('/api/me').expect(401);
    await a.post('/api/auth/refresh').expect(401);
    expect(await prisma.user.findUniqueOrThrow({ where: { id } })).toMatchObject({ claimedById: me.id, guest: true });
    expect(await prisma.mediaAsset.count({ where: { ownerId: id } })).toBe(0);
    expect(await prisma.renderJob.count({ where: { userId: id } })).toBe(0);
  });

  it('answers the same for an address that already has an account, whose owner gets the video by logging in', async () => {
    const { a, project } = await scripted();
    const owner = await fan(app, prisma);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
    const res = await a.post('/api/auth/register', { email, username: `again_${uniq()}`, displayName: 'Again', password: PASSWORD, acceptTerms: true });
    expect([res.status, res.body]).toEqual([202, { ok: true, next: 'verify_email' }]);
    await owner.a.get(`/api/video/projects/${project}`).expect((r) => expect(r.status).not.toBe(200));
    // A wrong password moves nothing.
    await a.post('/api/auth/login', { email, password: 'not-the-password-1' }).expect(401);
    expect((await prisma.contentProject.findUniqueOrThrow({ where: { id: project } })).ownerId).not.toBe(owner.id);
    await a.post('/api/auth/login', { email, password: PASSWORD }).expect(200);
    expect((await a.get('/api/me')).body).toMatchObject({ id: owner.id, guest: null });
    await a.get(`/api/video/projects/${project}`).expect(200);
  });

  it('works while the video is still being made: what the worker finishes is the account’s', async () => {
    const { a, id, project } = await scripted();
    const render = await startRender(a, project);
    const { token } = await signUp(a);
    const phone = agent(app);
    const media = worker.get(MediaService);
    const put = media.put.bind(media);
    let joined = false;
    vi.spyOn(media, 'put').mockImplementation(async (input, tx) => {
      if (input.source === 'RENDER' && !joined) {
        joined = true; // the very moment the render is stored
        await phone.post('/api/auth/verify-email', { token }).expect(200);
      }
      return put(input, tx);
    });
    await worker.get(RenderProcessor).process(render, 1, 2);
    expect(joined).toBe(true);
    const me = (await phone.get('/api/me').expect(200)).body;
    const job = (await phone.get(`/api/jobs/${render}`).expect(200)).body;
    expect(job.status).toBe('SUCCEEDED');
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: job.output.id } })).ownerId).toBe(me.id);
    expect(await prisma.notification.count({ where: { userId: me.id, type: 'render' } })).toBe(1);
    expect(await prisma.userBadge.count({ where: { userId: me.id, badge: { code: 'director' } } })).toBe(1);
    expect(await prisma.mediaAsset.count({ where: { ownerId: id } })).toBe(0);
    await phone.get(`/api/studio/projects/${project}/export`).expect(200);
  });

  it('hands over once, to one account, and picks up anything left behind', async () => {
    const { id, project } = await scripted();
    const [one, two] = [await fan(app, prisma), await fan(app, prisma)];
    const won = await Promise.all([guests.claim(id, one.id), guests.claim(id, two.id)]);
    expect(won.filter(Boolean)).toHaveLength(1);
    const winner = won[0] ? one : two;
    expect((await prisma.contentProject.findUniqueOrThrow({ where: { id: project } })).ownerId).toBe(winner.id);
    // Stored for the guest in the same instant: the next sweep moves it.
    const late = await prisma.mediaAsset.create({ data: { ownerId: id, kind: 'VIDEO', source: 'RENDER', storageKey: `none/${id}/late`, mime: 'video/mp4', bytes: 1, checksum: 'x' } });
    await guests.sweep();
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: late.id } })).ownerId).toBe(winner.id);
    // An account is never claimed, whatever id is given.
    expect(await guests.claim(one.id, two.id)).toBe(false);
  });
});

describe('videos nobody signed up for', () => {
  const age = (id: string, days: number) => prisma.user.update({ where: { id }, data: { createdAt: new Date(Date.now() - days * DAY) } });

  it('are deleted with their files after a week, not before', async () => {
    const { a, id, project } = await scripted();
    const files = await prisma.mediaAsset.findMany({ where: { ownerId: id } });
    expect(files.length).toBeGreaterThan(0);
    await age(id, GUEST_KEEP_DAYS - 1);
    await guests.sweep();
    await a.get(`/api/video/projects/${project}`).expect(200);

    await age(id, GUEST_KEEP_DAYS + 1);
    await guests.sweep();
    expect(await prisma.contentProject.count({ where: { id: project } })).toBe(0);
    expect(await prisma.contentScene.count({ where: { projectId: project } })).toBe(0);
    expect(await prisma.mediaAsset.count({ where: { ownerId: id } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
    for (const f of files) await expect(worker.get(MediaService).storage.get(f.storageKey)).rejects.toThrow();
    await a.get('/api/me').expect(401);
  });

  it('wait for a confirmation email that is on its way, and for a render that is running', async () => {
    const waiting = await scripted();
    const { token } = await signUp(waiting.a);
    const busy = await scripted();
    const render = await startRender(busy.a, busy.project);
    for (const g of [waiting, busy]) await age(g.id, GUEST_KEEP_DAYS + 1);
    await guests.sweep();
    expect(await prisma.contentProject.count({ where: { id: { in: [waiting.project, busy.project] } } })).toBe(2);
    const phone = agent(app);
    await phone.post('/api/auth/verify-email', { token }).expect(200);
    await phone.get(`/api/video/projects/${waiting.project}`).expect(200);
    await prisma.renderJob.update({ where: { id: render }, data: { status: 'FAILED' } });
    await guests.sweep();
    expect(await prisma.contentProject.count({ where: { id: busy.project } })).toBe(0);
  });
});
