import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { Mailer } from '../src/modules/mail/mailer';
import { EmailOutboxService } from '../src/modules/notifications/email-outbox.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));
afterEach(() => vi.restoreAllMocks());

const tokenIn = (text: string) => /verify-email\?token=([A-Za-z0-9_-]+)/.exec(text)![1]!;

describe('email verification', () => {
  it('emails a link at signup that verifies the address exactly once and signs in', async () => {
    const send = vi.spyOn(app.get(Mailer), 'send');
    const a = agent(app);
    const n = Date.now().toString(36);
    await a.post('/api/auth/register', { email: `verify${n}@example.test`, username: `verify_${n}`, displayName: 'Verify Me', password: PASSWORD, acceptTerms: true }).expect(202);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toBe(`verify${n}@example.test`);

    const token = tokenIn(mail.text);
    await a.post('/api/auth/verify-email', { token }).expect(200);
    expect((await a.get('/api/me')).body.emailVerified).toBe(true);
    const again = await agent(app).post('/api/auth/verify-email', { token });
    expect(again.body.code).toBe('invalid_token');
    expect((await a.post('/api/auth/verify-email/resend')).body.code).toBe('already_verified');
  });

  it('rejects unknown and expired links, and resend issues a fresh one', async () => {
    const f = await fan(app, prisma, { verified: false });
    expect((await agent(app).post('/api/auth/verify-email', { token: 'x'.repeat(43) })).body.code).toBe('invalid_token');
    await prisma.emailVerification.updateMany({ where: { userId: f.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const send = vi.spyOn(app.get(Mailer), 'send');
    await f.a.post('/api/auth/verify-email/resend').expect(200);
    await agent(app).post('/api/auth/verify-email', { token: tokenIn(send.mock.calls[0]![0].text) }).expect(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).emailVerifiedAt).not.toBeNull();
  });

  it('requires a verified email to buy or to turn on email notifications', async () => {
    const f = await fan(app, prisma, { verified: false });
    const co = await f.a.post('/api/billing/checkout', { product: { kind: 'credit_pack', packCode: 'pack_100' }, provider: 'chapa' });
    expect(co.status).toBe(403);
    expect(co.body.code).toBe('email_unverified');
    const pref = await f.a.patch('/api/me/preferences', { notifications: { email: true } });
    expect(pref.status).toBe(403);
    expect(pref.body.code).toBe('email_unverified');
  });
});

describe('notification emails (outbox)', () => {
  it('queues only what the user should get by email, then sends it once', async () => {
    const notes = app.get(NotificationsService);
    const outbox = new EmailOutboxService(prisma, app.get(Mailer));
    await outbox.drain(); // flush anything left by other tests

    const optedIn = await fan(app, prisma);
    await optedIn.a.patch('/api/me/preferences', { notifications: { email: true } }).expect(200);
    const optedOut = await fan(app, prisma);
    const unverified = await fan(app, prisma, { verified: false });

    const render = await notes.create({ userId: optedIn.id, type: 'render', message: { key: 'render_ready', title: 'Derby day' }, href: '/creations' });
    const comment = await notes.create({ userId: optedIn.id, type: 'comment', message: { key: 'comment', actor: 'Abebe', comment: 'Nice' } });
    const outRender = await notes.create({ userId: optedOut.id, type: 'render', message: { key: 'render_ready', title: 'Derby day' } });
    const receipt = await notes.create({ userId: optedOut.id, type: 'billing', message: { key: 'payment_received', description: 'Pro plan' } });
    const unverifiedReceipt = await notes.create({ userId: unverified.id, type: 'billing', message: { key: 'payment_received', description: 'Pro plan' } });
    expect(render!.emailStatus).toBe('PENDING');
    expect(comment!.emailStatus).toBeNull();
    expect(outRender!.emailStatus).toBeNull();
    expect(receipt!.emailStatus).toBe('PENDING');
    expect(unverifiedReceipt!.emailStatus).toBeNull();

    const send = vi.spyOn(app.get(Mailer), 'send');
    const result = await outbox.drain();
    expect(result.sent).toBe(2);
    expect(send.mock.calls.map((c) => c[0].subject).sort()).toEqual(['Payment received', 'Your video is ready']);
    expect(send.mock.calls.find((c) => c[0].subject === 'Your video is ready')![0].text).toContain('http://localhost:3000/creations');
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: render!.id } })).emailStatus).toBe('SENT');
    expect((await outbox.drain()).sent).toBe(0);
  });

  it('writes notifications and their emails in the recipient’s language', async () => {
    const notes = app.get(NotificationsService);
    const outbox = new EmailOutboxService(prisma, app.get(Mailer));
    await outbox.drain();
    const f = await fan(app, prisma, { language: 'am' });
    const n = await notes.create({ userId: f.id, type: 'billing', message: { key: 'payment_received', description: 'Pro plan' } });
    expect(n!.title).toBe('ክፍያዎ ደርሷል');
    expect(n!.body).toBe('Pro plan'); // what people or the system named stays as written
    const badge = await notes.create({ userId: f.id, type: 'badge', message: { key: 'badge', code: 'oracle', name: 'The Oracle', description: 'Predicted an exact scoreline.' } });
    expect(badge!.title).toBe('አዲስ ባጅ፦ ነቢዩ');
    const send = vi.spyOn(app.get(Mailer), 'send');
    await outbox.drain();
    const mail = send.mock.calls.find((c) => c[0].to === `${f.username.replace('_', '')}@example.test`)![0];
    expect(mail.subject).toBe('ክፍያዎ ደርሷል');
    expect(mail.text).toContain('ወደ SceneAi ሂድ');
    expect(mail.html).toContain('lang="am"');
  });

  it('retries a failed send and gives up after the attempt limit', async () => {
    const outbox = new EmailOutboxService(prisma, app.get(Mailer));
    await outbox.drain();
    const f = await fan(app, prisma);
    const n = await app.get(NotificationsService).create({ userId: f.id, type: 'billing', message: { key: 'payment_received', description: 'Pro plan' } });
    vi.spyOn(app.get(Mailer), 'send').mockRejectedValue(new Error('mail provider 503'));
    await outbox.drain();
    let row = await prisma.notification.findUniqueOrThrow({ where: { id: n!.id } });
    expect(row.emailStatus).toBe('PENDING');
    expect(row.emailAttempts).toBe(1);
    for (let i = 0; i < 4; i++) await outbox.drain();
    row = await prisma.notification.findUniqueOrThrow({ where: { id: n!.id } });
    expect(row.emailStatus).toBe('FAILED');
    expect(row.emailAttempts).toBe(5);
  });
});
