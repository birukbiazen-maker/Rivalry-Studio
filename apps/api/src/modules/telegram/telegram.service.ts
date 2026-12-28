import { appLanguage } from '@sceneai/shared';
import { Injectable } from '@nestjs/common';
import type { TelegramConfigDto, TelegramLinkDto } from '@sceneai/shared';
import { env } from '../../config/env';
import { AppError, serviceUnavailable } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import type { TelegramAccount } from '../../generated/prisma/client';
import { TELEGRAM_TEXT } from '../notifications/messages';
import { DevTelegram, RealTelegram, telegramEnabled, type TelegramGateway, type TelegramMessage, TelegramSendError } from './telegram.gateway';

const MAX_ATTEMPTS = 3;
const STUCK_MS = 5 * 60_000;
/** Older than this, news isn't worth a message any more. */
const STALE_MS = 6 * 3600_000;
/** Telegram allows a bot about 30 messages a second in all; this leaves some room. */
const PER_SECOND = 20;
/** Set while Telegram asked us to wait. */
const PAUSED = 'telegram:paused';

export const telegramLink = (a: TelegramAccount | null): TelegramLinkDto | null => (a ? { name: a.name, username: a.username, messages: a.messages, refused: !!a.refusedAt } : null);

/**
 * News for fans in their Telegram. Written with the notification (an outbox, like email and
 * push) and sent by the worker. Someone who blocks the bot is not written to again until
 * they turn messages back on.
 */
@Injectable()
export class TelegramService {
  readonly gateway: TelegramGateway;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {
    this.gateway = env.TELEGRAM_PROVIDER === 'dev' ? new DevTelegram(redis.client) : new RealTelegram();
  }

  static enabled() {
    return telegramEnabled();
  }

  async config(signedIn: boolean): Promise<TelegramConfigDto> {
    const enabled = telegramEnabled();
    const botUrl = enabled && signedIn ? await this.gateway.botUrl().catch((err: Error) => (logger.warn({ err: err.message }, 'telegram bot lookup failed'), null)) : null;
    return { enabled, botUrl };
  }

  /** Turns messages on or off. Turning them on sends one straight away: only Telegram knows whether the fan allows them. */
  async setMessages(userId: string, on: boolean): Promise<TelegramLinkDto> {
    const account = await this.prisma.telegramAccount.findUnique({ where: { userId } });
    if (!account) throw new AppError(409, 'telegram_not_connected', 'Connect Telegram first.');
    if (!on) return telegramLink(await this.prisma.telegramAccount.update({ where: { userId }, data: { messages: false, refusedAt: null } }))!;
    if (!telegramEnabled()) throw serviceUnavailable('Telegram is not enabled on this server.', 'telegram_unavailable');
    const outcome = await this.hello(userId);
    if (outcome === 'refused') throw new AppError(409, 'telegram_refused', "Telegram doesn't let us write to you yet. Open our bot, tap Start, then turn this on again.");
    if (outcome !== 'sent') throw serviceUnavailable('Telegram did not answer. Please try again in a moment.', 'telegram_no_answer');
    return telegramLink(await this.prisma.telegramAccount.findUniqueOrThrow({ where: { userId } }))!;
  }

  /** The first message: says what will come and how to stop it, and finds out whether the fan allows messages. */
  async hello(userId: string): Promise<'sent' | 'refused' | 'failed'> {
    const account = await this.prisma.telegramAccount.findUnique({ where: { userId }, include: { user: { select: { displayName: true, preference: { select: { language: true } } } } } });
    if (!account) return 'failed';
    const lang = appLanguage(account.user.preference?.language ?? 'en');
    try {
      await this.gateway.send(account.telegramId, { ...TELEGRAM_TEXT.hello[lang](account.user.displayName), button: { text: TELEGRAM_TEXT.open[lang], url: `${env.APP_URL}/home` } });
      await this.prisma.telegramAccount.updateMany({ where: { userId, telegramId: account.telegramId }, data: { messages: true, refusedAt: null } });
      return 'sent';
    } catch (err) {
      if (err instanceof TelegramSendError && err.kind === 'refused') {
        await this.refused(userId, account.telegramId);
        return 'refused';
      }
      logger.warn({ err: (err as Error).message }, 'telegram hello failed');
      return 'failed';
    }
  }

  /** This fan gets no messages: nothing more is tried, and Settings says why. */
  private async refused(userId: string, telegramId: string) {
    await this.prisma.telegramAccount.updateMany({ where: { userId, telegramId }, data: { messages: false, refusedAt: new Date() } });
    await this.prisma.notification.updateMany({ where: { userId, telegramStatus: { in: ['PENDING', 'SENDING'] } }, data: { telegramStatus: 'FAILED' } });
  }

  /** Sends what is waiting, no faster than Telegram allows. Run by the worker every few seconds. */
  async drain(limit = 200): Promise<{ sent: number; failed: number }> {
    if (!telegramEnabled()) return { sent: 0, failed: 0 };
    const now = Date.now();
    await this.prisma.notification.updateMany({ where: { telegramStatus: 'SENDING', telegramAt: { lt: new Date(now - STUCK_MS) } }, data: { telegramStatus: 'PENDING' } });
    await this.prisma.notification.updateMany({ where: { telegramStatus: 'PENDING', createdAt: { lt: new Date(now - STALE_MS) } }, data: { telegramStatus: 'FAILED' } });
    const due = await this.prisma.notification.findMany({ where: { telegramStatus: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: limit, select: { id: true } });
    const count = { sent: 0, failed: 0 };
    const running = new Set<Promise<void>>();
    for (const [i, { id }] of due.entries()) {
      // One is started every 50 ms, without waiting for the answer to the one before.
      const wait = now + (i * 1000) / PER_SECOND - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (await this.redis.client.exists(PAUSED)) break;
      const one: Promise<void> = this.deliver(id)
        .then((status) => {
          if (status === 'SENT') count.sent++;
          else if (status === 'FAILED') count.failed++;
        })
        .catch((err) => logger.error({ err, notificationId: id }, 'telegram delivery broke off'))
        .finally(() => running.delete(one));
      running.add(one);
    }
    await Promise.all(running);
    return count;
  }

  /** Sends one notification; null when another worker has it. */
  private async deliver(id: string): Promise<'SENT' | 'PENDING' | 'FAILED' | null> {
    const claimed = await this.prisma.notification.updateMany({ where: { id, telegramStatus: 'PENDING' }, data: { telegramStatus: 'SENDING', telegramAt: new Date(), telegramAttempts: { increment: 1 } } });
    if (claimed.count !== 1) return null;
    const n = await this.prisma.notification.findUniqueOrThrow({ where: { id }, include: { user: { select: { deletedAt: true, suspendedAt: true, telegram: true, preference: { select: { language: true } } } } } });
    const to = n.user.telegram;
    let status: 'SENT' | 'PENDING' | 'FAILED' = 'FAILED';
    // They may have turned messages off, or left, since this was written.
    if (to?.messages && !n.user.deletedAt && !n.user.suspendedAt) {
      try {
        await this.gateway.send(to.telegramId, this.message(n, appLanguage(n.user.preference?.language ?? 'en')));
        status = 'SENT';
      } catch (err) {
        const e = err instanceof TelegramSendError ? err : new TelegramSendError('unavailable', (err as Error).message);
        if (e.kind === 'busy') {
          // Not this message's fault, so it doesn't count as a try. Everyone waits as long as Telegram says.
          await this.redis.client.set(PAUSED, '1', 'EX', e.retryAfterSec);
          await this.prisma.notification.update({ where: { id }, data: { telegramStatus: 'PENDING', telegramAttempts: { decrement: 1 } } });
          metrics.inc('telegram_messages_total', { result: 'pending' });
          return 'PENDING';
        }
        if (e.kind === 'refused') await this.refused(n.userId, to.telegramId);
        else if (e.kind === 'unavailable' && n.telegramAttempts < MAX_ATTEMPTS) status = 'PENDING';
        if (e.kind !== 'refused') logger.warn({ kind: e.kind, notificationId: id, err: e.message }, 'telegram message failed');
      }
    }
    await this.prisma.notification.update({ where: { id }, data: { telegramStatus: status, telegramAt: new Date() } });
    metrics.inc('telegram_messages_total', { result: status.toLowerCase() });
    return status;
  }

  private message(n: { type: string; title: string; body: string; href: string | null }, lang: 'en' | 'am'): TelegramMessage {
    const url = `${env.APP_URL}${n.href ?? '/notifications'}`;
    return {
      title: n.title,
      body: n.body,
      button: { text: TELEGRAM_TEXT.open[lang], url },
      // A video made for them shows its picture; everything else stays a short text.
      ...(['reply', 'fan'].includes(n.type) && n.href?.startsWith('/p/') ? { preview: url } : {}),
    };
  }
}
