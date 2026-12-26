import { createECDH, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type BrowserContext, chromium, expect, test } from '@playwright/test';
import { freshFan } from './helpers';

/**
 * Web Push needs a persistent (non-incognito) profile in full Chromium:
 * Playwright's default contexts deny notification permission to service workers.
 * Requires the API and worker to run with WEB_PUSH_* keys (CI generates them).
 */
async function pushBrowser(): Promise<{ context: BrowserContext; done: () => Promise<void> }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'sceneai-push-'));
  const base = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
  const context = await chromium.launchPersistentContext(dir, {
    baseURL: base,
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : { channel: 'chromium' }),
  });
  await context.grantPermissions(['notifications'], { origin: base });
  return { context, done: async () => (await context.close(), rmSync(dir, { recursive: true, force: true })) };
}

test.describe('push notifications', () => {
  test('turning push on registers this device, and a new follower reaches it through the worker', async () => {
    // A stand-in for the browser's push service, on this machine.
    const hits: { path: string; headers: IncomingHttpHeaders; bytes: number }[] = [];
    const service = createServer((req, res) => {
      let bytes = 0;
      req.on('data', (c: Buffer) => (bytes += c.length));
      req.on('end', () => {
        hits.push({ path: req.url ?? '', headers: req.headers, bytes });
        res.writeHead(201).end();
      });
    });
    await new Promise<void>((r) => service.listen(0, '127.0.0.1', r));
    const endpoint = `http://127.0.0.1:${(service.address() as AddressInfo).port}/e2e-device`;
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const keys = { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') };

    const { context, done } = await pushBrowser();
    try {
      // Real subscriptions need Google's push service; hand the page one that points at our stand-in.
      await context.addInitScript(
        ({ endpoint, keys }) => {
          let current: PushSubscription | null = null;
          const fake = { endpoint, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => ((current = null), true) } as unknown as PushSubscription;
          PushManager.prototype.subscribe = async () => (current = fake);
          PushManager.prototype.getSubscription = async () => current;
        },
        { endpoint, keys },
      );
      const page = await context.newPage();
      const fan = await freshFan(page);
      const cfg = await (await page.request.get('/api/push/config')).json();
      expect(cfg.enabled, 'run the API with WEB_PUSH_* keys for this test').toBe(true);

      await page.goto('/settings#notifications');
      const toggle = page.getByRole('switch', { name: 'Push notifications on this device' });
      await expect(toggle).toBeVisible();
      await toggle.click();
      await expect(page.getByText('Push notifications on').first()).toBeVisible();
      await expect(toggle).toBeChecked();

      // Someone follows the fan → follow notification → push outbox → worker → push service.
      // The follower uses a separate browser so the fan stays signed in here.
      const followerBrowser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
      try {
        const other = await (await followerBrowser.newContext({ baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000' })).newPage();
        await freshFan(other);
        const followed = await other.request.post(`/api/users/${fan.username}/follow`, { headers: { 'X-Requested-With': 'sceneai' } });
        expect(followed.ok(), await followed.text()).toBe(true);
      } finally {
        await followerBrowser.close();
      }
      await expect.poll(() => hits.length, { timeout: 30_000, message: 'the worker should deliver within its 10 s cycle' }).toBeGreaterThan(0);
      expect(hits[0]!.path).toBe('/e2e-device');
      expect(hits[0]!.headers.authorization).toMatch(/^vapid t=/);
      expect(hits[0]!.headers['content-encoding']).toBe('aes128gcm');
      expect(hits[0]!.bytes).toBeGreaterThan(0);

      // Turning it off removes the device.
      await toggle.click();
      await expect(toggle).not.toBeChecked();
    } finally {
      await done();
      service.close();
    }
  });

  test('the service worker shows a pushed notification with its link', async () => {
    const { context, done } = await pushBrowser();
    try {
      const page = await context.newPage();
      await page.goto('/login');
      await page.evaluate(async () => {
        await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
      });
      const cdp = await context.newCDPSession(page);
      const registrations: { registrationId: string }[] = [];
      cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => registrations.push(...e.registrations));
      await cdp.send('ServiceWorker.enable');
      await expect.poll(() => registrations.length).toBeGreaterThan(0);
      // Asked for its notifications at the very moment one goes up, Chromium can lose it from the list: ask once it is up.
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      await worker.evaluate(() => {
        const scope = self as unknown as { up: number; registration: ServiceWorkerRegistration };
        const show = scope.registration.showNotification.bind(scope.registration);
        scope.up = 0;
        scope.registration.showNotification = (...what) => show(...what).then(() => void scope.up++);
      });
      await cdp.send('ServiceWorker.deliverPushMessage', {
        origin: new URL(page.url()).origin,
        registrationId: registrations[0]!.registrationId,
        data: JSON.stringify({ title: 'Your video is ready', body: 'Derby day', url: '/creations', tag: 'render' }),
      });
      await expect.poll(() => worker.evaluate(() => (self as unknown as { up: number }).up)).toBe(1);
      await expect
        .poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, data: n.data }))))
        .toEqual([{ title: 'Your video is ready', body: 'Derby day', tag: 'render', data: { url: '/creations' } }]);
    } finally {
      await done();
    }
  });
});
