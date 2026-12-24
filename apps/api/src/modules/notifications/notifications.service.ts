import { Injectable } from '@nestjs/common';
import type { NotificationDto, Paginated } from '@sceneai/shared';
import { logger } from '../../common/logger';
import { ownerNow } from '../../common/owner';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { PushService } from './push.service';
import { Prisma } from '../../generated/prisma/client';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import type { MediaService } from '../media/media.service';
import { type NotificationMessage, renderNotification } from './messages';

export interface NotifyInput {
  userId: string;
  type: 'comment' | 'reaction' | 'follow' | 'challenge' | 'render' | 'billing' | 'moderation' | 'badge' | 'match' | 'fan';
  /** Text rendered in the recipient's language (see messages.ts). */
  message: NotificationMessage;
  href?: string;
  actorId?: string | null;
  dedupeKey?: string;
}

/** Maps notification types to the user's opt-out preference keys. */
const PREF_KEY: Partial<Record<NotifyInput['type'], string>> = {
  comment: 'comments',
  reaction: 'reactions',
  follow: 'follows',
  challenge: 'challenges',
  badge: 'challenges',
  render: 'renders',
  match: 'matchReminders',
};

/** Account notices emailed to any verified address, regardless of the email opt-in. */
const TRANSACTIONAL_EMAIL = new Set<NotifyInput['type']>(['billing', 'moderation']);
/** Notices emailed only when the user turned on email notifications. Social activity stays in-app. */
const OPT_IN_EMAIL = new Set<NotifyInput['type']>(['render', 'challenge']);
/** Pushed to the user's subscribed devices (reactions stay in-app: too noisy). */
const PUSH_TYPES = new Set<NotifyInput['type']>(['render', 'challenge', 'badge', 'comment', 'follow', 'billing', 'moderation', 'match', 'fan']);

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(to: NotifyInput, tx?: Tx) {
    if (to.actorId && to.actorId === to.userId) return null;
    const db = tx ?? this.prisma;
    const owner = await ownerNow(db, to.userId);
    if (owner.guest) return null; // no account to read it in
    const input = { ...to, userId: owner.id };
    const recipient = await db.user.findUnique({
      where: { id: input.userId },
      select: { emailVerifiedAt: true, deletedAt: true, preference: { select: { notifications: true, language: true } }, _count: { select: { pushSubscriptions: true } } },
    });
    if (!recipient || recipient.deletedAt) return null;
    const settings = (recipient.preference?.notifications ?? {}) as Record<string, boolean>;
    const prefKey = PREF_KEY[input.type];
    if (prefKey && settings[prefKey] === false) return null;
    // Written in the same transaction as the notification (an outbox); the worker sends it.
    const email = !!recipient.emailVerifiedAt && (TRANSACTIONAL_EMAIL.has(input.type) || (OPT_IN_EMAIL.has(input.type) && settings.email === true));
    const text = renderNotification(input.message, recipient.preference?.language ?? 'en');
    try {
      return await db.notification.create({
        data: {
          userId: input.userId,
          type: input.type,
          title: text.title,
          body: text.body,
          href: input.href,
          actorId: input.actorId ?? null,
          dedupeKey: input.dedupeKey,
          emailStatus: email ? 'PENDING' : null,
          pushStatus: PUSH_TYPES.has(input.type) && recipient._count.pushSubscriptions > 0 && PushService.enabled() ? 'PENDING' : null,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
      if (tx) throw err;
      logger.warn({ err }, 'notification create failed');
      return null;
    }
  }

  async list(userId: string, media: MediaService, cursor?: string): Promise<Paginated<NotificationDto>> {
    const rows = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 31,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { actor: { include: userSummaryInclude } },
    });
    const items = await Promise.all(
      rows.slice(0, 30).map(async (n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        href: n.href,
        actor: n.actor ? await userSummary(n.actor, media) : null,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
    );
    return { items, nextCursor: rows.length > 30 ? rows[29]!.id : null };
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, ids: string[] | 'all') {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null, ...(ids === 'all' ? {} : { id: { in: ids } }) },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }
}
