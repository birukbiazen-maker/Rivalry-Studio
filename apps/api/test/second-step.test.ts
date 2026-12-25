import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { RedisService } from '../src/common/redis.service';
import { seal, unseal } from '../src/modules/auth/second-step.service';
import { base32, codeFor, otpauthUri, periodAt, periodOf } from '../src/modules/auth/totp';
import { Mailer } from '../src/modules/mail/mailer';
import { resetSecondStep } from '../src/ops/second-step-reset';
import { type Agent, agent, bootApp, fan, onTeam, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));

/** A code counts once, and only around its half minute: tests move the clock instead of waiting. */
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.now() }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const later = (sec: number) => vi.setSystemTime(Date.now() + sec * 1000);

/** An authenticator app: reads the typed key and shows codes. */
function phone(typed: string) {
  const bits = [...typed].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  return {
    /** The next code: half a minute on, so it was never used. */
    code() {
      later(30);
      return codeFor(key, periodAt(Date.now()));
    },
    now: () => codeFor(key, periodAt(Date.now())),
  };
}

const S = '/api/auth/second-step';
const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email!;

/** On the team, signed in, nothing set up. */
async function newcomer(role: 'ADMIN' | 'MODERATOR' = 'ADMIN') {
  const f = await fan(app, prisma);
  await prisma.user.update({ where: { id: f.id }, data: { role } });
  return { ...f, email: await emailOf(f.id) };
}
async function setUp(a: Agent, body: object = { password: PASSWORD }) {
  const { key, uri } = (await a.post(`${S}/setup`, body).expect(200)).body as { key: string; uri: string };
  const app = phone(key);
  const { backupCodes } = (await a.post(`${S}/confirm`, { code: app.code() }).expect(200)).body as { backupCodes: string[] };
  return { app, backupCodes, uri, key };
}
async function member(role: 'ADMIN' | 'MODERATOR' = 'ADMIN') {
  const f = await newcomer(role);
  return { ...f, ...(await setUp(f.a)) };
}
const signIn = async (email: string) => {
  const a = agent(app);
  await a.post('/api/auth/login', { email, password: PASSWORD }).expect(200);
  return a;
};

describe('the codes', () => {
  it('are the ones every authenticator app shows (RFC 6238)', () => {
    const key = Buffer.from('12345678901234567890');
    const at = (sec: number) => codeFor(key, periodAt(sec * 1000));
    expect([59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000].map(at)).toEqual(['287082', '081804', '050471', '005924', '279037', '353130']);
    expect(base32(key)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(otpauthUri(key, 'abebe')).toBe('otpauth://totp/SceneAi%3Aabebe?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=SceneAi&algorithm=SHA1&digits=6&period=30');
  });

  it('count for their own half minute and the ones beside it', () => {
    const key = Buffer.alloc(20, 7);
    const now = 1_800_000_015_000;
    const p = periodAt(now);
    expect([-2, -1, 0, 1, 2].map((d) => periodOf(key, codeFor(key, p + d), now))).toEqual([null, p - 1, p, p + 1, null]);
    expect(periodOf(key, '12345', now)).toBeNull();
  });

  it('come from a key that is encrypted, for one account', () => {
    const key = Buffer.alloc(20, 9);
    const sealed = seal(key, 'user-1');
    expect(unseal(sealed, 'user-1')).toEqual(key);
    expect(seal(key, 'user-1')).not.toBe(sealed);
    expect(() => unseal(sealed, 'user-2')).toThrow();
  });
});

describe('someone on the team', () => {
  it('sets it up with their phone before anything opens, and is told by email', async () => {
    const f = await newcomer();
    const send = vi.spyOn(app.get(Mailer), 'send');
    expect((await f.a.get('/api/admin/stats')).body).toMatchObject({ code: 'second_step_needed' });
    expect((await f.a.get(S).expect(200)).body).toEqual({ on: false, since: null, openUntil: null, backupCodesLeft: 0 });
    expect((await f.a.post(`${S}/open`, { code: '123456' })).body.code).toBe('second_step_setup');
    expect((await f.a.post(`${S}/setup`, { password: 'not-my-password-1' })).body.code).toBe('invalid_password');
    expect((await f.a.post(`${S}/setup`, {})).body.code).toBe('invalid_password');
    expect((await f.a.post(`${S}/confirm`, { code: '123456' })).body.code).toBe('setup_expired');

    const { key, uri } = (await f.a.post(`${S}/setup`, { password: PASSWORD }).expect(200)).body;
    expect(key).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri).toContain(`secret=${key}`);
    // Not on before the app has shown that it works.
    const wrong = phone(key).now() === '000000' ? '111111' : '000000';
    expect((await f.a.post(`${S}/confirm`, { code: wrong })).body.code).toBe('wrong_code');
    expect(await prisma.secondStep.count({ where: { userId: f.id } })).toBe(0);

    const { backupCodes } = (await f.a.post(`${S}/confirm`, { code: phone(key).code() }).expect(200)).body;
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);
    await f.a.get('/api/admin/stats').expect(200);
    const status = (await f.a.get(S)).body;
    expect(status).toMatchObject({ on: true, backupCodesLeft: 10 });
    expect((Date.parse(status.openUntil) - Date.now()) / 3600_000).toBeCloseTo(12, 1);

    expect(send.mock.calls.map((c) => c[0])).toEqual([expect.objectContaining({ to: f.email, subject: 'Your second SceneAi sign-in step is on' })]);
    // Neither the key nor the codes are readable in the database.
    const row = await prisma.secondStep.findUniqueOrThrow({ where: { userId: f.id } });
    expect(JSON.stringify(row)).not.toContain(key);
    for (const c of backupCodes) expect(JSON.stringify(row)).not.toContain(c.replace('-', ''));
  });

  it('gives a code in each browser, whichever way they signed in, and again after twelve hours', async () => {
    const m = await member('MODERATOR');
    const laptop = await signIn(m.email);
    expect((await laptop.get('/api/admin/reports')).body.code).toBe('second_step_needed');
    expect((await laptop.post(`${S}/open`, { code: m.app.code() }).expect(200)).body.openUntil).toBeTruthy();
    await laptop.get('/api/admin/reports').expect(200);
    // An admin's tools stay closed to a moderator, code or not.
    expect((await laptop.get('/api/admin/audit')).body.code).toBe('forbidden');

    // Renewed sign-ins keep it.
    await laptop.post('/api/auth/refresh').expect(200);
    await laptop.get('/api/admin/reports').expect(200);
    await prisma.session.updateMany({ where: { userId: m.id }, data: { secondStepAt: new Date(Date.now() - 12 * 3600_000 + 60_000) } });
    await laptop.get('/api/admin/reports').expect(200);
    await prisma.session.updateMany({ where: { userId: m.id }, data: { secondStepAt: new Date(Date.now() - 12 * 3600_000 - 1000) } });
    expect((await laptop.get('/api/admin/reports')).body.code).toBe('second_step_needed');

    // A new password (here by email) opens the account, not the staff tools.
    const send = vi.spyOn(app.get(Mailer), 'send');
    await agent(app).post('/api/auth/forgot', { email: m.email }).expect(200);
    const token = /token=([\w-]+)/.exec(send.mock.calls[0]![0].text)![1];
    await agent(app).post('/api/auth/reset', { token, password: 'Another-day-2026' }).expect(200);
    const thief = agent(app);
    await thief.post('/api/auth/login', { email: m.email, password: 'Another-day-2026' }).expect(200);
    expect((await thief.get('/api/admin/reports')).body.code).toBe('second_step_needed');
    expect((await thief.post(`${S}/setup`, { password: 'Another-day-2026' })).body.code).toBe('wrong_code');
  });

  it('is an ordinary fan everywhere until then', async () => {
    const m = await member();
    const locked = await signIn(m.email);
    const author = await fan(app, prisma);
    const { id } = (await author.a.post('/api/posts', { body: 'Our keeper is a wall', language: 'en' }).expect(201)).body;
    expect((await locked.delete(`/api/posts/${id}`)).status).toBe(403);
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    const battle = { title: 'Best derby meme', description: 'Make us laugh before kick-off', rules: '', type: 'funniest_meme', fixtureId: null, communityId: null, homeClubId: null, awayClubId: null, opensAt: day(0), submissionClosesAt: day(1), votingClosesAt: day(2), prizePoints: 0 };
    expect((await author.a.post('/api/challenges', battle)).body.code).toBe('forbidden');
    expect((await locked.post('/api/challenges', battle)).body.code).toBe('second_step_needed');
    await m.a.post('/api/challenges', battle).expect(201);
    // Every staff-only route answers the same way.
    const staffOnly: ['get' | 'post' | 'patch', string][] = [
      ['get', 'admin/stats'], ['get', 'admin/reports'], ['post', 'admin/reports/x/resolve'], ['get', 'admin/users'], ['patch', `admin/users/${author.id}`], ['post', 'admin/credits'], ['get', 'admin/pricing'], ['patch', 'admin/plans/free'],
      ['patch', 'admin/costs/meme'], ['get', 'admin/jobs'], ['get', 'admin/payments'], ['post', 'admin/payments/x/refund'], ['get', 'admin/audit'], ['get', 'admin/script-check'], ['post', 'football/sync'], ['post', 'challenges/x/cancel'],
    ];
    for (const [method, path] of staffOnly) expect((await locked[method](`/api/${path}`)).body.code, path).toBe('second_step_needed');
    await m.a.delete(`/api/posts/${id}`).expect(200);
  });

  it('can use each code once, also when it is sent twice at the same moment', async () => {
    const m = await member();
    const browsers = await Promise.all([signIn(m.email), signIn(m.email), signIn(m.email)]);
    const code = m.app.code();
    const answers = await Promise.all(browsers.map((b) => b.post(`${S}/open`, { code })));
    expect(answers.map((r) => r.body.code ?? 'open').sort()).toEqual(['code_used', 'code_used', 'open']);
    expect((await browsers[0]!.post(`${S}/open`, { code: m.app.now() })).body.code).toBe('code_used');
  });

  it('gets in with a backup code when the phone is not there, once each, and is told', async () => {
    const m = await member();
    const send = vi.spyOn(app.get(Mailer), 'send');
    const [first, second] = m.backupCodes as [string, string];
    const browsers = await Promise.all([signIn(m.email), signIn(m.email)]);
    // Typed in capitals, without the dash.
    const answers = await Promise.all(browsers.map((b) => b.post(`${S}/open`, { code: ` ${first.toUpperCase().replace('-', ' ')} ` })));
    expect(answers.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await m.a.get(S)).body.backupCodesLeft).toBe(9);
    expect(send.mock.calls.map((c) => c[0].text).join()).toContain('Codes left: 9.');

    const { backupCodes } = (await m.a.post(`${S}/backup-codes`, { code: m.app.code() }).expect(200)).body;
    expect((await browsers[0]!.post(`${S}/open`, { code: second })).body.code).toBe('wrong_code');
    await browsers[0]!.post(`${S}/open`, { code: backupCodes[0] }).expect(200);
  });

  it('moves to a new phone with a code from the old one; other browsers are asked again', async () => {
    const m = await member();
    const laptop = await signIn(m.email);
    await laptop.post(`${S}/open`, { code: m.app.code() }).expect(200);
    const send = vi.spyOn(app.get(Mailer), 'send');
    expect((await laptop.post(`${S}/setup`, { password: PASSWORD })).body.code).toBe('wrong_code');
    const moved = await setUp(laptop, { password: PASSWORD, code: m.app.code() });
    expect(send.mock.calls[0]![0].subject).toBe('Your second SceneAi sign-in step moved to a new phone');
    await laptop.get('/api/admin/stats').expect(200);
    expect((await m.a.get('/api/admin/stats')).body.code).toBe('second_step_needed');
    expect((await m.a.post(`${S}/open`, { code: m.app.code() })).body.code).toBe('wrong_code');
    expect((await m.a.post(`${S}/open`, { code: m.backupCodes[0] })).body.code).toBe('wrong_code');
    await m.a.post(`${S}/open`, { code: moved.app.code() }).expect(200);
  });

  it('cannot have it taken over by somebody who began before they finished', async () => {
    const f = await newcomer();
    const thief = await signIn(f.email);
    const { key } = (await thief.post(`${S}/setup`, { password: PASSWORD }).expect(200)).body;
    const mine = await setUp(f.a);
    expect((await thief.post(`${S}/confirm`, { code: phone(key).code() })).body.code).toBe('second_step_on');
    await f.a.post(`${S}/open`, { code: mine.app.code() }).expect(200);

    // The same with a move that somebody else overtakes.
    const slow = (await f.a.post(`${S}/setup`, { password: PASSWORD, code: mine.app.code() }).expect(200)).body.key as string;
    const other = await signIn(f.email);
    await setUp(other, { password: PASSWORD, code: mine.app.code() });
    expect((await f.a.post(`${S}/confirm`, { code: phone(slow).code() })).body.code).toBe('second_step_on');
    // And a setup belongs to the browser that began it: here the codes are of another app.
    expect((await thief.post(`${S}/confirm`, { code: phone(slow).code() })).body.code).toBe('wrong_code');
  });

  it('is told when somebody signed in as them keeps guessing, and no more codes are taken', async () => {
    const m = await member();
    const send = vi.spyOn(app.get(Mailer), 'send');
    const redis = app.get(RedisService).client;
    await redis.set(`rl:second-step:${m.id}:${Math.floor(Date.now() / 1000 / 900)}`, 8 * 200);
    await redis.set(`rl:second-step:${m.id}:${Math.floor((Date.now() + 30_000) / 1000 / 900)}`, 8 * 200);
    const thief = await signIn(m.email);
    // Not even the right one.
    expect((await thief.post(`${S}/open`, { code: m.app.code() })).status).toBe(429);
    expect((await thief.post(`${S}/open`, { code: '000000' })).status).toBe(429);
    expect(send.mock.calls.map((c) => c[0].subject)).toEqual(['Someone is guessing your SceneAi codes']);
    expect(await prisma.auditLog.count({ where: { targetId: m.id, action: 'auth.second_step_locked' } })).toBe(1);
  });

  it('loses it with the role, and sets it up anew when they come back', async () => {
    const boss = await fan(app, prisma);
    await onTeam(prisma, boss.id);
    const m = await member('MODERATOR');
    await boss.a.patch(`/api/admin/users/${m.id}`, { role: 'USER' }).expect(200);
    expect((await m.a.get('/api/admin/reports')).body.code).toBe('forbidden');
    expect((await m.a.get(S)).body.code).toBe('forbidden');
    await boss.a.patch(`/api/admin/users/${m.id}`, { role: 'MODERATOR' }).expect(200);
    expect((await m.a.get('/api/admin/reports')).body.code).toBe('second_step_needed');
    expect((await m.a.get(S)).body.on).toBe(false);
  });
});

describe('everyone else', () => {
  it('has no second step', async () => {
    const f = await fan(app, prisma);
    expect((await f.a.get(S)).body.code).toBe('forbidden');
    expect((await f.a.post(`${S}/setup`, { password: PASSWORD })).body.code).toBe('forbidden');
    expect((await agent(app).get(S)).status).toBe(401);
    const guest = agent(app);
    await guest.post('/api/auth/guest').expect(200);
    expect((await guest.get(S)).body.code).toBe('signup_required');
  });
});

describe('a lost phone and lost backup codes', () => {
  it('are put right on the server: signed out everywhere, then set up anew', async () => {
    const m = await member();
    const done = await resetSecondStep(prisma, ` ${m.email.toUpperCase()} `);
    expect(done).toMatchObject({ ok: true, message: expect.stringContaining('signed out everywhere'), mail: { to: m.email, subject: 'Your second SceneAi sign-in step was reset' } });
    expect((await m.a.get('/api/me')).status).toBe(401);
    const again = await signIn(m.email);
    expect((await again.get('/api/admin/stats')).body.code).toBe('second_step_needed');
    await setUp(again);
    await again.get('/api/admin/stats').expect(200);
    expect(await prisma.auditLog.count({ where: { targetId: m.id, action: 'auth.second_step_reset_on_server', actorId: null } })).toBe(1);

    const f = await fan(app, prisma);
    expect(await resetSecondStep(prisma, await emailOf(f.id))).toMatchObject({ ok: true, message: expect.stringContaining('no second step') });
    expect((await f.a.get('/api/me')).status).toBe(200);
    expect(await resetSecondStep(prisma, 'nobody@example.test')).toMatchObject({ ok: false });
  });

  it('says so when the keys of the site were changed', async () => {
    const m = await member();
    await prisma.secondStep.update({ where: { userId: m.id }, data: { key: seal(Buffer.alloc(20), 'someone-else') } });
    expect((await m.a.post(`${S}/open`, { code: m.app.code() })).body.code).toBe('second_step_unreadable');
  });
});
