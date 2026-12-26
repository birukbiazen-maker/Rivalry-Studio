import { appLanguage } from '@sceneai/shared';
import { Injectable } from '@nestjs/common';
import { env } from '../../config/env';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { Mailer } from '../mail/mailer';
import { transactional } from '../mail/templates';
import { EMAIL_TEXT } from './messages';

const MAX_ATTEMPTS = 5;
const STUCK_MS = 10 * 60_000;
const STALE_MS = 48 * 3600_000;

/**
 * Drains the notification email outbox. Rows are claimed one at a time with a
 * conditional update, so two workers never send the same email. Failures are
 * retried on later sweeps up to MAX_ATTEMPTS; a claim abandoned by a crashed
 * worker is released after STUCK_MS.
 */
@Injectable()
export class EmailOutboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  async drain(limit = 50): Promise<{ sent: number; failed: number }> {
    const now = Date.now();
    await this.prisma.notification.updateMany({ where: { emailStatus: 'SENDING', emailedAt: { lt: new Date(now - STUCK_MS) } }, data: { emailStatus: 'PENDING' } });
    await this.prisma.notification.updateMany({ where: { emailStatus: 'PENDING', createdAt: { lt: new Date(now - STALE_MS) } }, data: { emailStatus: 'FAILED' } });

    const due = await this.prisma.notification.findMany({ where: { emailStatus: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: limit, select: { id: true } });
    let sent = 0;
    let failed = 0;
    for (const { id } of due) {
      const claimed = await this.prisma.notification.updateMany({ where: { id, emailStatus: 'PENDING' }, data: { emailStatus: 'SENDING', emailedAt: new Date(), emailAttempts: { increment: 1 } } });
      if (claimed.count !== 1) continue;
      const n = await this.prisma.notification.findUniqueOrThrow({ where: { id }, include: { user: { select: { email: true, displayName: true, emailVerifiedAt: true, deletedAt: true, preference: { select: { language: true } } } } } });
      if (!n.user.email || !n.user.emailVerifiedAt || n.user.deletedAt) {
        await this.prisma.notification.update({ where: { id }, data: { emailStatus: 'FAILED' } });
        continue;
      }
      const lang = appLanguage(n.user.preference?.language ?? 'en');
      try {
        await this.mailer.send(
          transactional({
            to: n.user.email,
            subject: n.title,
            name: n.user.displayName,
            lines: [n.title, ...(n.body ? [n.body] : [])],
            action: { label: EMAIL_TEXT.open[lang], url: `${env.APP_URL}${n.href ?? '/notifications'}` },
            footer: EMAIL_TEXT.footer[lang](`${env.APP_URL}/settings`),
            lang,
          }),
        );
        await this.prisma.notification.update({ where: { id }, data: { emailStatus: 'SENT', emailedAt: new Date() } });
        sent++;
        metrics.inc('notification_emails_total', { result: 'sent' });
      } catch (err) {
        const final = n.emailAttempts >= MAX_ATTEMPTS;
        await this.prisma.notification.update({ where: { id }, data: { emailStatus: final ? 'FAILED' : 'PENDING' } });
        failed++;
        metrics.inc('notification_emails_total', { result: final ? 'failed' : 'retry' });
        logger.warn({ err, notificationId: id, attempt: n.emailAttempts }, 'notification email failed');
      }
    }
    return { sent, failed };
  }
}
