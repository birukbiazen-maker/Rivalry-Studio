import type { INestApplication } from '@nestjs/common';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as webpush from 'web-push';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import type { PrismaService } from '../src/common/prisma.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { allowedPushEndpoint, PushService } from '../src/modules/notifications/push.service';
import { agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

// http_ece is web-push's own encryption library; use it to decrypt like a browser would.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ece = require(require.resolve('http_ece', { paths: [require.resolve('web-push')] })) as {
  decrypt: (buf: Buffer, params: { version: string; privateKey: ReturnType<typeof createECDH>; authSecret: Buffer }) => Buffer;
};

let app: INestApplication;
let prisma: PrismaService;
let server: Server;
let base = '';
const received: { path: string; headers: IncomingHttpHeaders; body: Buffer }[] = [];
/** Status the fake push service answers with, per path. */
const answer = new Map<string, number>();

/** A browser-like subscription: real P-256 keys, endpoint on the local fake push service. */
function browserSubscription(path: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, body: { endpoint: `${base}${path}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } };
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      received.push({ path: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(answer.get(req.url ?? '') ?? 201).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const keys = webpush.generateVAPIDKeys();
  Object.assign(env, { WEB_PUSH_PUBLIC_KEY: keys.publicKey, WEB_PUSH_PRIVATE_KEY: keys.privateKey, WEB_PUSH_SUBJECT: 'mailto:push-test@example.test' });
  ({ app, prisma } = await bootApp());
});
afterAll(async () => {
  await shutdown(app);
  server.close();
  Object.assign(env, { WEB_PUSH_PUBLIC_KEY: undefined, WEB_PUSH_PRIVATE_KEY: undefined, WEB_PUSH_SUBJECT: undefined });
});
beforeEach(async () => {
  received.length = 0;
  answer.clear();
  await app.get(PushService).drain(); // flush anything other tests queued
  received.length = 0;
});

describe('web push', () => {
  it('exposes the public key and only accepts real push-service endpoints', async () => {
    const cfg = await agent(app).get('/api/push/config').expect(200);
    expect(cfg.body).toEqual({ enabled: true, publicKey: env.WEB_PUSH_PUBLIC_KEY });
    expect(allowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(allowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
    expect(allowedPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(allowedPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=abc')).toBe(true);
    expect(allowedPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
    expect(allowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
    expect(allowedPushEndpoint('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(allowedPushEndpoint('https://internal.example/hook')).toBe(false);

    const f = await fan(app, prisma);
    const bad = await f.a.post('/api/push/subscriptions', { endpoint: 'http://169.254.169.254/latest', keys: browserSubscription('/x').body.keys });
    expect([bad.status, bad.body.code]).toEqual([400, 'invalid_endpoint']);
    expect((await agent(app).post('/api/push/subscriptions', browserSubscription('/anon').body)).status).toBe(401);
  });

  it('pushes an encrypted, signed notification that decrypts to the title and link', async () => {
    const f = await fan(app, prisma);
    const device = browserSubscription(`/device-${f.id}`);
    await f.a.post('/api/push/subscriptions', device.body).expect(201);
    const notes = app.get(NotificationsService);
    const n = await notes.create({ userId: f.id, type: 'render', message: { key: 'render_ready', title: 'Derby day' }, href: '/studio/video/x' });
    expect(n!.pushStatus).toBe('PENDING');

    expect(await app.get(PushService).drain()).toEqual({ sent: 1, failed: 0 });
    const hit = received.find((r) => r.path === `/device-${f.id}`)!;
    expect(hit.headers.authorization).toMatch(/^vapid t=.+, k=/);
    expect(hit.headers['content-encoding']).toBe('aes128gcm');
    expect(hit.headers.ttl).toBe('3600');
    const payload = JSON.parse(ece.decrypt(hit.body, { version: 'aes128gcm', privateKey: device.ecdh, authSecret: device.auth }).toString('utf8'));
    expect(payload).toMatchObject({ id: n!.id, title: 'Your video is ready', body: 'Derby day', url: '/studio/video/x', tag: 'render' });
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n!.id } })).pushStatus).toBe('SENT');
    expect((await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: device.body.endpoint } })).lastSuccessAt).not.toBeNull();
  });

  it('only pushes chosen types, and only to users with a subscribed device', async () => {
    const f = await fan(app, prisma);
    const noDevice = await fan(app, prisma);
    await f.a.post('/api/push/subscriptions', browserSubscription(`/types-${f.id}`).body).expect(201);
    const notes = app.get(NotificationsService);
    expect((await notes.create({ userId: f.id, type: 'comment', message: { key: 'comment', actor: 'Abebe', comment: 'Nice' } }))!.pushStatus).toBe('PENDING');
    expect((await notes.create({ userId: f.id, type: 'reaction', message: { key: 'reaction', actor: 'Abebe' } }))!.pushStatus).toBeNull();
    expect((await notes.create({ userId: noDevice.id, type: 'comment', message: { key: 'comment', actor: 'Abebe', comment: 'Nice' } }))!.pushStatus).toBeNull();
  });

  it('drops a subscription the push service says is gone (410)', async () => {
    const f = await fan(app, prisma);
    const device = browserSubscription(`/gone-${f.id}`);
    answer.set(`/gone-${f.id}`, 410);
    await f.a.post('/api/push/subscriptions', device.body).expect(201);
    const n = await app.get(NotificationsService).create({ userId: f.id, type: 'follow', message: { key: 'follow', actor: 'Abebe' } });
    await app.get(PushService).drain();
    expect(await prisma.pushSubscription.count({ where: { endpoint: device.body.endpoint } })).toBe(0);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n!.id } })).pushStatus).toBe('FAILED');
  });

  it('retries a temporarily failing push service, then gives up', async () => {
    const f = await fan(app, prisma);
    const device = browserSubscription(`/flaky-${f.id}`);
    answer.set(`/flaky-${f.id}`, 503);
    await f.a.post('/api/push/subscriptions', device.body).expect(201);
    const n = await app.get(NotificationsService).create({ userId: f.id, type: 'billing', message: { key: 'payment_received', description: 'Pro plan' } });
    const push = app.get(PushService);
    await push.drain();
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: n!.id } })).pushStatus).toBe('PENDING');
    await push.drain();
    await push.drain();
    const row = await prisma.notification.findUniqueOrThrow({ where: { id: n!.id } });
    expect([row.pushStatus, row.pushAttempts]).toEqual(['FAILED', 3]);
    expect((await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: device.body.endpoint } })).failures).toBe(3);
  });

  it('moves a device to the account that signs in on it; unsubscribing and deletion remove it', async () => {
    const first = await fan(app, prisma);
    const second = await fan(app, prisma);
    const device = browserSubscription(`/shared-${first.id}`);
    await first.a.post('/api/push/subscriptions', device.body).expect(201);
    await second.a.post('/api/push/subscriptions', device.body).expect(201);
    expect((await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: device.body.endpoint } })).userId).toBe(second.id);

    // Someone else can't remove your device.
    await first.a.delete('/api/push/subscriptions', { endpoint: device.body.endpoint }).expect(200);
    expect(await prisma.pushSubscription.count({ where: { endpoint: device.body.endpoint } })).toBe(1);
    await second.a.delete('/api/push/subscriptions', { endpoint: device.body.endpoint }).expect(200);
    expect(await prisma.pushSubscription.count({ where: { endpoint: device.body.endpoint } })).toBe(0);

    const leaving = await fan(app, prisma);
    await leaving.a.post('/api/push/subscriptions', browserSubscription(`/leaving-${leaving.id}`).body).expect(201);
    await leaving.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' }).expect(200);
    expect(await prisma.pushSubscription.count({ where: { userId: leaving.id } })).toBe(0);
  });
});
