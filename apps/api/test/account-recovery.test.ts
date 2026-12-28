import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import type { MailMessage } from '../src/modules/mail/mailer';
import { Mailer } from '../src/modules/mail/mailer';
import { type Agent, agent, bootApp, fan, onTeam, PASSWORD, shutdown } from './helpers';

/** Someone else knows a fan's password, or got to their address first. */
let app: INestApplication;
let prisma: PrismaService;
let mails: MailMessage[];

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));
afterEach(() => vi.restoreAllMocks());

let i = 0;
const n = () => `${Date.now().toString(36)}${i++}`;
const watchMail = () => {
  mails = [];
  vi.spyOn(app.get(Mailer), 'send').mockImplementation(async (m) => void mails.push(m));
};
/** The link of a page in the latest email to someone. */
const link = (to: string, page: string) => {
  for (const m of [...mails].reverse()) {
    const token = m.to === to && new RegExp(`${page}\\?token=([A-Za-z0-9_-]+)`).exec(m.text)?.[1];
    if (token) return token;
  }
  throw new Error(`no ${page} link for ${to} in: ${mails.map((m) => `${m.to}: ${m.subject}`).join(' | ')}`);
};
const address = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email!;
const login = (email: string, password = PASSWORD, a: Agent = agent(app)) => a.post('/api/auth/login', { email, password });
const NEW = 'A-new-password-9';

/** A thief who knows the password signs in and moves the account to their own address. */
async function stolen(confirm = true) {
  const victim = await fan(app, prisma);
  const old = await address(victim.id);
  const theirs = `thief${n()}@example.test`;
  watchMail();
  const thief = agent(app);
  await login(old, PASSWORD, thief).expect(200);
  await thief.post('/api/auth/email-change', { newEmail: theirs, password: PASSWORD }).expect(202);
  const token = link(theirs, 'email-change/confirm');
  if (confirm) await thief.post('/api/auth/email-change/confirm', { token }).expect(200);
  return { victim, old, theirs, thief, token };
}

describe('an account that somebody moved to their own address', () => {
  it('comes back with the link sent to the old one: everyone out, the known password dead, a new one chosen', async () => {
    const { victim, old, theirs, thief } = await stolen();
    const notice = mails.find((m) => m.to === old && m.subject === 'Your SceneAi email was changed')!;
    expect(notice.text).toContain('within 7 days');
    // They stand in the way with a sign-up nobody confirmed, connect their Telegram, and set up a second step.
    await agent(app).post('/api/auth/register', { email: old, username: `block_${n()}`, displayName: 'Blocker', password: PASSWORD, acceptTerms: true }).expect(202);
    await prisma.telegramAccount.create({ data: { userId: victim.id, telegramId: String(Date.now()) } });
    await prisma.secondStep.create({ data: { userId: victim.id, key: 'x', lastPeriod: 0 } });
    // And ask for a reset to have one more way in.
    await agent(app).post('/api/auth/forgot', { email: theirs }).expect(200);
    const spare = link(theirs, 'reset-password');

    const undo = await agent(app).post('/api/auth/email-change/cancel', { token: link(old, 'email-change/cancel') });
    expect([undo.status, undo.body]).toEqual([200, { ok: true, undone: true }]);
    expect(await address(victim.id)).toBe(old);
    expect((await thief.get('/api/me')).status).toBe(401);
    expect((await thief.post('/api/auth/refresh')).status).toBe(401);
    expect((await login(theirs)).status).toBe(401);
    expect((await login(old)).status).toBe(401);
    expect((await agent(app).post('/api/auth/reset', { token: spare, password: NEW })).body.code).toBe('invalid_token');
    expect(await prisma.telegramAccount.count({ where: { userId: victim.id } })).toBe(0);
    expect(await prisma.secondStep.count({ where: { userId: victim.id } })).toBe(0);

    await agent(app).post('/api/auth/reset', { token: link(old, 'reset-password'), password: NEW }).expect(200);
    const back = agent(app);
    await login(old, NEW, back).expect(200);
    expect((await back.get('/api/me')).body).toMatchObject({ id: victim.id, email: old });
    // The link once more: nothing happens to the new password.
    expect((await agent(app).post('/api/auth/email-change/cancel', { token: link(old, 'email-change/cancel') })).body).toEqual({ ok: true, undone: true });
    await login(old, NEW).expect(200);
  });

  it('comes back from two moves too, and they can’t undo the undoing', async () => {
    const { victim, old, theirs, thief } = await stolen();
    const further = `further${n()}@example.test`;
    await thief.post('/api/auth/email-change', { newEmail: further, password: PASSWORD }).expect(202);
    await thief.post('/api/auth/email-change/confirm', { token: link(further, 'email-change/confirm') }).expect(200);
    await agent(app).post('/api/auth/email-change/cancel', { token: link(old, 'email-change/cancel') }).expect(200);
    expect(await address(victim.id)).toBe(old);
    await agent(app).post('/api/auth/email-change/cancel', { token: link(theirs, 'email-change/cancel') });
    expect(await address(victim.id)).toBe(old);
  });

  it('works with the first email’s link as well, but not over somebody’s real account', async () => {
    const first = await stolen(false);
    const early = link(first.old, 'email-change/cancel');
    await first.thief.post('/api/auth/email-change/confirm', { token: first.token }).expect(200);
    expect((await agent(app).post('/api/auth/email-change/cancel', { token: early })).body).toEqual({ ok: true, undone: true });
    expect(await address(first.victim.id)).toBe(first.old);

    const second = await stolen();
    const other = await fan(app, prisma);
    await prisma.user.update({ where: { id: other.id }, data: { email: second.old } });
    const res = await agent(app).post('/api/auth/email-change/cancel', { token: link(second.old, 'email-change/cancel') });
    expect([res.status, res.body.code]).toEqual([409, 'email_unavailable']);
    expect(await address(second.victim.id)).toBe(second.theirs);
  });
});

describe('a new password', () => {
  it('stops a change of address that is still open, and reset links sent before', async () => {
    const { victim, old, token } = await stolen(false);
    await agent(app).post('/api/auth/forgot', { email: old }).expect(200);
    const one = link(old, 'reset-password');
    await agent(app).post('/api/auth/forgot', { email: old }).expect(200);
    const two = link(old, 'reset-password');
    expect(two).not.toBe(one);
    await agent(app).post('/api/auth/reset', { token: two, password: NEW }).expect(200);
    expect((await agent(app).post('/api/auth/email-change/confirm', { token })).body.code).toBe('invalid_token');
    expect((await agent(app).post('/api/auth/reset', { token: one, password: PASSWORD })).body.code).toBe('invalid_token');
    expect(await address(victim.id)).toBe(old);
  });

  it('chosen in Settings does the same', async () => {
    const { victim, old, token } = await stolen(false);
    await login(old, PASSWORD, victim.a).expect(200);
    const changed = await victim.a.post('/api/auth/password', { currentPassword: PASSWORD, newPassword: NEW });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect((await agent(app).post('/api/auth/email-change/confirm', { token })).body.code).toBe('invalid_token');
    expect(await address(victim.id)).toBe(old);
  });

  it('ends access that was renewed a moment before, not only the newest', async () => {
    const f = await fan(app, prisma);
    const cookies = (await login(await address(f.id)).expect(200)).headers['set-cookie'] as unknown as string[];
    const value = (name: string) => new RegExp(`${name}=([^;]+)`).exec(cookies.join('; '))![1]!;
    const early = () => agent(app).raw.get('/api/me').set('Authorization', `Bearer ${value('rv_at')}`);
    await agent(app).raw.post('/api/auth/refresh').set('X-Requested-With', 'sceneai').set('Cookie', `rv_rt=${value('rv_rt')}`).expect(200);
    // Renewing alone doesn't: requests on their way must not fail.
    expect((await early()).status).toBe(200);
    watchMail();
    await agent(app).post('/api/auth/forgot', { email: await address(f.id) }).expect(200);
    await agent(app).post('/api/auth/reset', { token: link(await address(f.id), 'reset-password'), password: NEW }).expect(200);
    expect((await early()).status).toBe(401);
  });
});

describe('signing up with an address somebody else used first', () => {
  it('confirms one’s own sign-up: their password and names, and none of the other links', async () => {
    watchMail();
    const email = `wanted${n()}@example.test`;
    const sneaky = { email, username: `sneaky_${n()}`, displayName: 'Sneaky', password: 'I-was-here-first-1', acceptTerms: true };
    await agent(app).post('/api/auth/register', sneaky).expect(202);
    const theirs = link(email, 'verify-email');
    const real = { email, username: `real_${n()}`, displayName: 'The Real One', password: PASSWORD, acceptTerms: true };
    await agent(app).post('/api/auth/register', real).expect(202);
    const a = agent(app);
    await a.post('/api/auth/verify-email', { token: link(email, 'verify-email') }).expect(200);
    expect((await a.get('/api/me')).body).toMatchObject({ email, username: real.username, displayName: 'The Real One' });
    expect((await login(email, sneaky.password)).status).toBe(401);
    await login(email).expect(200);
    expect((await agent(app).post('/api/auth/verify-email', { token: theirs })).body.code).toBe('invalid_token');
    // The passwords typed at the sign-ups are not kept around.
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect((await prisma.emailVerification.findMany({ where: { userId: id } })).map((v) => v.signUp)).toEqual([null, null]);
  });

  it('also with the link sent again, and when the name was taken in the meantime', async () => {
    watchMail();
    const email = `again${n()}@example.test`;
    const first = { email, username: `first_${n()}`, displayName: 'First', password: 'I-was-here-first-1', acceptTerms: true };
    const second = { ...first, username: `second_${n()}`, displayName: 'Second', password: PASSWORD };
    await agent(app).post('/api/auth/register', first).expect(202);
    await agent(app).post('/api/auth/register', second).expect(202);
    const other = await fan(app, prisma);
    await prisma.user.update({ where: { id: other.id }, data: { username: second.username } });
    await agent(app).post('/api/auth/verify-email/request', { email }).expect(200);
    const a = agent(app);
    await a.post('/api/auth/verify-email', { token: link(email, 'verify-email') }).expect(200);
    expect((await a.get('/api/me')).body).toMatchObject({ email, username: first.username });
    await login(email).expect(200);
  });
});

describe('reports about the team', () => {
  const report = async (targetUserId: string) =>
    (await prisma.moderationReport.create({ data: { targetType: 'user', targetId: targetUserId, targetUserId, reason: 'spam', source: 'user' } })).id;
  const resolve = (a: Agent, id: string, action: string) => a.post(`/api/admin/reports/${id}/resolve`, { action });

  it('can’t be used by a moderator to put an admin out, nor by anyone to clear themselves', async () => {
    const [admin, moderator, fanOne] = [await fan(app, prisma), await fan(app, prisma), await fan(app, prisma)];
    await onTeam(prisma, admin.id, 'ADMIN');
    await onTeam(prisma, moderator.id, 'MODERATOR');
    const aboutAdmin = await report(admin.id);
    expect((await resolve(moderator.a, aboutAdmin, 'suspend_user')).status).toBe(403);
    expect((await resolve(admin.a, aboutAdmin, 'suspend_user')).status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).suspendedAt).toBeNull();
    const aboutModerator = await report(moderator.id);
    expect((await resolve(moderator.a, aboutModerator, 'dismiss')).status).toBe(403);
    expect((await prisma.moderationReport.findUniqueOrThrow({ where: { id: aboutModerator } })).status).toBe('OPEN');
    // What they are there for still works; and an admin may suspend a moderator.
    expect((await resolve(moderator.a, await report(fanOne.id), 'suspend_user')).status).toBeLessThan(300);
    expect((await resolve(admin.a, aboutModerator, 'suspend_user')).status).toBeLessThan(300);
    expect((await moderator.a.get('/api/admin/reports')).status).toBeGreaterThanOrEqual(401);
  });
});
