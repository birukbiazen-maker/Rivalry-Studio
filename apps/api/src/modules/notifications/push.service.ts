import { Injectable } from '@nestjs/common';
import * as webpush from 'web-push';
import { env, isProd } from '../../config/env';
import { AppError } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';

const MAX_ATTEMPTS = 3;
const MAX_SUBSCRIPTION_FAILURES = 5;
const STUCK_MS = 5 * 60_000;
/** Older than this, a notification isn't worth a buzz any more. */
const STALE_MS = 6 * 3600_000;
/** Notifications sent at the same time. */
const PARALLEL = 10;

/**
 * Push services browsers actually use. Subscription endpoints are URLs chosen
 * by the client, and the worker POSTs to them, so anything else is refused
 * (otherwise a user could aim our server at internal addresses).
 */
const PUSH_HOST_SUFFIXES = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

export function allowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol === 'https:' && PUSH_HOST_SUFFIXES.some((s) => url.hostname === s || url.hostname.endsWith(`.${s}`))) return true;
  // Local test receivers, never in production.
  return !isProd && url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
}

class PushDeliveryError extends Error {
  constructor(readonly status: number) {
    super(`push service answered ${status}`);
  }
}

/**
 * web-push builds the request (VAPID-signed, aes128gcm-encrypted); we send it
 * with fetch for explicit timeouts and status handling.
 */
async function deliver(subscription: webpush.PushSubscription, payload: string) {
  const req = webpush.generateRequestDetails(subscription, payload, { TTL: 3600, urgency: 'normal' });
  const res = await fetch(req.endpoint, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    body: req.body ? new Uint8Array(req.body as Buffer) : undefined,
    signal: AbortSignal.timeout(10_000),
    // The address was checked; where it might send us on was not.
    redirect: 'error',
  });
  if (res.status < 200 || res.status >= 300) throw new PushDeliveryError(res.status);
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * Web Push (VAPID). Subscriptions belong to one browser each. Notifications
 * marked for push are sent by the worker from an outbox (`notifications.pushStatus`),
 * so a push only goes out for a notification that was actually committed.
 */
@Injectable()
export class PushService {
  constructor(private readonly prisma: PrismaService) {
    if (PushService.enabled()) webpush.setVapidDetails(env.WEB_PUSH_SUBJECT!, env.WEB_PUSH_PUBLIC_KEY!, env.WEB_PUSH_PRIVATE_KEY!);
  }

  static enabled() {
    return !!(env.WEB_PUSH_PUBLIC_KEY && env.WEB_PUSH_PRIVATE_KEY);
  }

  config() {
    return { enabled: PushService.enabled(), publicKey: env.WEB_PUSH_PUBLIC_KEY ?? null };
  }

  async subscribe(userId: string, input: PushSubscriptionInput, userAgent: string | null) {
    if (!PushService.enabled()) throw new AppError(503, 'push_unavailable', 'Push notifications are not enabled on this server.');
    if (!allowedPushEndpoint(input.endpoint)) throw new AppError(400, 'invalid_endpoint', 'That push subscription is not from a supported browser push service.');
    // An endpoint identifies one browser; if someone else signed in there before, it moves to this account.
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 300) },
      update: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 300), failures: 0 },
    });
    return { ok: true as const };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
    return { ok: true as const };
  }

  async drain(limit = 500): Promise<{ sent: number; failed: number }> {
    if (!PushService.enabled()) return { sent: 0, failed: 0 };
    const now = Date.now();
    await this.prisma.notification.updateMany({ where: { pushStatus: 'SENDING', pushedAt: { lt: new Date(now - STUCK_MS) } }, data: { pushStatus: 'PENDING' } });
    await this.prisma.notification.updateMany({ where: { pushStatus: 'PENDING', createdAt: { lt: new Date(now - STALE_MS) } }, data: { pushStatus: 'FAILED' } });
    const due = await this.prisma.notification.findMany({ where: { pushStatus: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: limit, select: { id: true } });
    let sent = 0;
    let failed = 0;
    // Several at a time: at full time thousands of phones are waiting for the same news.
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let next = due.shift(); next; next = due.shift()) {
          const status = await this.send(next.id);
          if (status === 'SENT') sent++;
          else if (status === 'FAILED') failed++;
        }
      }),
    );
    return { sent, failed };
  }

  /** Sends one notification to every device of its reader; null when another worker has it. */
  private async send(id: string): Promise<'SENT' | 'PENDING' | 'FAILED' | null> {
    const claimed = await this.prisma.notification.updateMany({ where: { id, pushStatus: 'PENDING' }, data: { pushStatus: 'SENDING', pushedAt: new Date(), pushAttempts: { increment: 1 } } });
    if (claimed.count !== 1) return null;
    const n = await this.prisma.notification.findUniqueOrThrow({ where: { id } });
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId: n.userId } });
    const payload = JSON.stringify({ id: n.id, title: n.title.slice(0, 120), body: n.body.slice(0, 300), url: n.href ?? '/notifications', tag: n.type });
    let delivered = 0;
    let transient = 0;
    for (const sub of subs) {
      try {
        await deliver({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
        delivered++;
        await this.prisma.pushSubscription.updateMany({ where: { id: sub.id }, data: { failures: 0, lastSuccessAt: new Date() } });
      } catch (err) {
        const status = err instanceof PushDeliveryError ? err.status : 0;
        if (status === 404 || status === 410) {
          // The browser unsubscribed or the subscription expired.
          await this.prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
        } else {
          transient++;
          // (Another notification for the same device, sent at the same time, may have removed it.)
          await this.prisma.pushSubscription.updateMany({ where: { id: sub.id }, data: { failures: { increment: 1 } } });
          await this.prisma.pushSubscription.deleteMany({ where: { id: sub.id, failures: { gte: MAX_SUBSCRIPTION_FAILURES } } });
          logger.warn({ status, notificationId: id, err: (err as Error).message }, 'push delivery failed');
        }
      }
    }
    const status = delivered ? 'SENT' : transient && n.pushAttempts < MAX_ATTEMPTS ? 'PENDING' : 'FAILED';
    await this.prisma.notification.update({ where: { id }, data: { pushStatus: status, pushedAt: new Date() } });
    metrics.inc('push_notifications_total', { result: status.toLowerCase() });
    return status;
  }
}
