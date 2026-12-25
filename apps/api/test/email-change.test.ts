import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { Mailer } from '../src/modules/mail/mailer';
import { agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));
afterEach(() => vi.restoreAllMocks());

const linkToken = (text: string, path: string) => new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`).exec(text)?.[1];
const n = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

describe('email change', () => {
  it('confirms from the new address, notifies the old one, and signs out other devices', async () => {
    const f = await fan(app, prisma);
    const old = (await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email;
    const otherDevice = agent(app);
    await otherDevice.post('/api/auth/login', { email: old, password: PASSWORD }).expect(200);
    const send = vi.spyOn(app.get(Mailer), 'send');
    const next = `moved${n()}@example.test`;

    const req = await f.a.post('/api/auth/email-change', { newEmail: next.toUpperCase(), password: PASSWORD });
    expect(req.status).toBe(202);
    expect(req.body).toMatchObject({ ok: true, pendingEmail: next });
    expect((await f.a.get('/api/me')).body).toMatchObject({ email: old, pendingEmail: next });

    const toOld = send.mock.calls.find((c) => c[0].to === old)![0];
    expect(toOld.subject).toBe('Your SceneAi email is about to change');
    expect(toOld.text).toContain('m•••@example.test');
    expect(toOld.text).not.toContain(next);
    const token = linkToken(send.mock.calls.find((c) => c[0].to === next)![0].text, 'email-change/confirm')!;

    const browser = agent(app);
    await browser.post('/api/auth/email-change/confirm', { token }).expect(200);
    const me = await browser.get('/api/me');
    expect(me.body).toMatchObject({ email: next, emailVerified: true, pendingEmail: null });
    expect((await f.a.get('/api/me')).status).toBe(401);
    expect((await otherDevice.get('/api/me')).status).toBe(401);
    expect(send.mock.calls.some((c) => c[0].to === old && c[0].subject === 'Your SceneAi email was changed')).toBe(true);

    expect((await agent(app).post('/api/auth/login', { email: old, password: PASSWORD })).status).toBe(401);
    await agent(app).post('/api/auth/login', { email: next, password: PASSWORD }).expect(200);
    expect((await agent(app).post('/api/auth/email-change/confirm', { token })).body.code).toBe('invalid_token');
  });

  it('needs the current password and a different address', async () => {
    const f = await fan(app, prisma);
    const own = (await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email;
    expect((await f.a.post('/api/auth/email-change', { newEmail: `x${n()}@example.test`, password: 'wrong-password-1' })).body.code).toBe('invalid_password');
    expect((await f.a.post('/api/auth/email-change', { newEmail: own, password: PASSWORD })).body.code).toBe('same_email');
    expect((await agent(app).post('/api/auth/email-change', { newEmail: `x${n()}@example.test`, password: PASSWORD })).status).toBe(401);
  });

  it('answers the same for a taken address and tells only that address', async () => {
    const owner = await fan(app, prisma);
    const taken = (await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).email;
    const f = await fan(app, prisma);
    const send = vi.spyOn(app.get(Mailer), 'send');

    const free = await f.a.post('/api/auth/email-change', { newEmail: `free${n()}@example.test`, password: PASSWORD });
    const busy = await f.a.post('/api/auth/email-change', { newEmail: taken, password: PASSWORD });
    expect(busy.status).toBe(free.status);
    expect(Object.keys(busy.body).sort()).toEqual(Object.keys(free.body).sort());
    expect((await f.a.get('/api/me')).body.pendingEmail).toBe(taken);

    const toTaken = send.mock.calls.filter((c) => c[0].to === taken).map((c) => c[0]);
    expect(toTaken).toHaveLength(1);
    expect(toTaken[0]!.subject).toBe('This email already has a SceneAi account');
    expect(linkToken(toTaken[0]!.text, 'email-change/confirm')).toBeUndefined();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).email).toBe(taken);
  });

  it('can be cancelled from the old address, which also signs out every device', async () => {
    const f = await fan(app, prisma);
    const old = (await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email;
    const send = vi.spyOn(app.get(Mailer), 'send');
    const next = `cancel${n()}@example.test`;
    await f.a.post('/api/auth/email-change', { newEmail: next, password: PASSWORD }).expect(202);
    const cancel = linkToken(send.mock.calls.find((c) => c[0].to === old)![0].text, 'email-change/cancel')!;
    const confirm = linkToken(send.mock.calls.find((c) => c[0].to === next)![0].text, 'email-change/confirm')!;

    await agent(app).post('/api/auth/email-change/cancel', { token: cancel }).expect(200);
    expect((await f.a.get('/api/me')).status).toBe(401);
    expect((await agent(app).post('/api/auth/email-change/confirm', { token: confirm })).body.code).toBe('invalid_token');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email).toBe(old);
  });

  it('says so when a cancel link arrives long after the change was confirmed', async () => {
    const f = await fan(app, prisma);
    const old = (await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email;
    const send = vi.spyOn(app.get(Mailer), 'send');
    const next = `late${n()}@example.test`;
    await f.a.post('/api/auth/email-change', { newEmail: next, password: PASSWORD }).expect(202);
    const cancel = linkToken(send.mock.calls.find((c) => c[0].to === old)![0].text, 'email-change/cancel')!;
    await agent(app).post('/api/auth/email-change/confirm', { token: linkToken(send.mock.calls.find((c) => c[0].to === next)![0].text, 'email-change/confirm')! }).expect(200);
    await prisma.emailChange.updateMany({ where: { userId: f.id }, data: { closedAt: new Date(Date.now() - 8 * 86_400_000) } });
    const late = await agent(app).post('/api/auth/email-change/cancel', { token: cancel });
    expect([late.status, late.body.code]).toEqual([409, 'already_changed']);
  });

  it('a newer request replaces an older one; expired and withdrawn links fail', async () => {
    const f = await fan(app, prisma);
    const send = vi.spyOn(app.get(Mailer), 'send');
    const first = `first${n()}@example.test`;
    const second = `second${n()}@example.test`;
    await f.a.post('/api/auth/email-change', { newEmail: first, password: PASSWORD }).expect(202);
    await f.a.post('/api/auth/email-change', { newEmail: second, password: PASSWORD }).expect(202);
    const t1 = linkToken(send.mock.calls.find((c) => c[0].to === first)![0].text, 'email-change/confirm')!;
    const t2 = linkToken(send.mock.calls.find((c) => c[0].to === second)![0].text, 'email-change/confirm')!;
    expect((await agent(app).post('/api/auth/email-change/confirm', { token: t1 })).body.code).toBe('invalid_token');
    expect((await f.a.get('/api/me')).body.pendingEmail).toBe(second);

    await prisma.emailChange.updateMany({ where: { userId: f.id, closedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await agent(app).post('/api/auth/email-change/confirm', { token: t2 })).body.code).toBe('invalid_token');
    expect((await f.a.get('/api/me')).body.pendingEmail).toBeNull();

    const third = `third${n()}@example.test`;
    await f.a.post('/api/auth/email-change', { newEmail: third, password: PASSWORD }).expect(202);
    await f.a.post('/api/auth/email-change/withdraw').expect(200);
    const t3 = linkToken(send.mock.calls.find((c) => c[0].to === third)![0].text, 'email-change/confirm')!;
    expect((await agent(app).post('/api/auth/email-change/confirm', { token: t3 })).body.code).toBe('invalid_token');
  });

  it('refuses to confirm if another account took the address in the meantime', async () => {
    const f = await fan(app, prisma);
    const send = vi.spyOn(app.get(Mailer), 'send');
    const next = `race${n()}@example.test`;
    await f.a.post('/api/auth/email-change', { newEmail: next, password: PASSWORD }).expect(202);
    const token = linkToken(send.mock.calls.find((c) => c[0].to === next)![0].text, 'email-change/confirm')!;
    const thief = await fan(app, prisma);
    await prisma.user.update({ where: { id: thief.id }, data: { email: next } });
    const res = await agent(app).post('/api/auth/email-change/confirm', { token });
    expect([res.status, res.body.code]).toEqual([409, 'email_unavailable']);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email).not.toBe(next);
    expect((await f.a.get('/api/me')).status).toBe(200);
  });

  it('account deletion removes pending changes', async () => {
    const f = await fan(app, prisma);
    await f.a.post('/api/auth/email-change', { newEmail: `gone${n()}@example.test`, password: PASSWORD }).expect(202);
    const del = await f.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' });
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    expect(await prisma.emailChange.count({ where: { userId: f.id } })).toBe(0);
  });
});
