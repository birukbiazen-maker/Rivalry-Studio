import { appLanguage } from '@sceneai/shared';
import { Injectable } from '@nestjs/common';
import type { NotificationDto, Paginated } from '@sceneai/shared';
import { logger } from '../../common/logger';
import { ownerNow } from '../../common/owner';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { PushService } from './push.service';
import { telegramEnabled } from '../telegram/telegram.gateway';
import { Prisma } from '../../generated/prisma/client';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import type { MediaService } from '../media/media.service';
import { type NotificationMessage, renderNotification } from './messages';

export interface NotifyInput {
  userId: string;
  type: 'comment' | 'reaction' | 'follow' | 'challenge' | 'render' | 'billing' | 'moderation' | 'badge' | 'match' | 'fan' | 'reply' | 'league';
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
  reply: 'replies',
  league: 'predictions',
};

/** Account notices emailed to any verified address, regardless of the email opt-in. */
const TRANSACTIONAL_EMAIL = new Set<NotifyInput['type']>(['billing', 'moderation']);
/** Notices emailed only when the user turned on email notifications. Social activity stays in-app. */
const OPT_IN_EMAIL = new Set<NotifyInput['type']>(['render', 'challenge']);
/** Pushed to the user's subscribed devices (reactions stay in-app: too noisy). */
const PUSH_TYPES = new Set<NotifyInput['type']>(['render', 'challenge', 'badge', 'comment', 'follow', 'billing', 'moderation', 'match', 'fan', 'reply', 'league']);
/** Sent to the user's Telegram: news from people and about their videos. A badge isn't worth a message. */
const TELEGRAM_TYPES = new Set<NotifyInput['type']>([...PUSH_TYPES].filter((t) => t !== 'badge'));

/** What decides whether, how and in which language someone is told. */
const recipientSelect = {
  id: true,
  emailVerifiedAt: true,
  deletedAt: true,
  preference: { select: { notifications: true, language: true } },
  telegram: { select: { messages: true } },
  _count: { select: { pushSubscriptions: true } },
} satisfies Prisma.UserSelect;
type Recipient = Prisma.UserGetPayload<{ select: typeof recipientSelect }>;

/** The notification as it is stored, or null when this person doesn't want it. */
function rowFor(input: NotifyInput, recipient: Recipient) {
  if (recipient.deletedAt) return null;
  const settings = (recipient.preference?.notifications ?? {}) as Record<string, boolean>;
  const prefKey = PREF_KEY[input.type];
  if (prefKey && settings[prefKey] === false) return null;
  // Written in the same transaction as the notification (an outbox); the worker sends it.
  const email = !!recipient.emailVerifiedAt && (TRANSACTIONAL_EMAIL.has(input.type) || (OPT_IN_EMAIL.has(input.type) && settings.email === true));
  const text = renderNotification(input.message, appLanguage(recipient.preference?.language ?? 'en'));
  return {
    userId: recipient.id,
    type: input.type,
    title: text.title,
    body: text.body,
    href: input.href,
    actorId: input.actorId ?? null,
    dedupeKey: input.dedupeKey,
    emailStatus: email ? 'PENDING' : null,
    pushStatus: PUSH_TYPES.has(input.type) && recipient._count.pushSubscriptions > 0 && PushService.enabled() ? 'PENDING' : null,
    telegramStatus: TELEGRAM_TYPES.has(input.type) && recipient.telegram?.messages && telegramEnabled() ? 'PENDING' : null,
  } satisfies Prisma.NotificationCreateManyInput;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * News for many people at once, in a few queries. Each needs a dedupeKey: whoever has been told
   * already is skipped, so a run that broke off can simply be repeated.
   */
  async createMany(inputs: (NotifyInput & { dedupeKey: string })[]): Promise<number> {
    if (!inputs.length) return 0;
    const people = await this.prisma.user.findMany({ where: { id: { in: inputs.map((i) => i.userId) }, guest: false }, select: recipientSelect });
    const byId = new Map(people.map((p) => [p.id, p]));
    const data = inputs.flatMap((i) => {
      const recipient = byId.get(i.userId);
      const row = recipient && rowFor(i, recipient);
      return row ? [row] : [];
    });
    return data.length ? (await this.prisma.notification.createMany({ data, skipDuplicates: true })).count : 0;
  }

  async create(to: NotifyInput, tx?: Tx) {
    if (to.actorId && to.actorId === to.userId) return null;
    const db = tx ?? this.prisma;
    const owner = await ownerNow(db, to.userId);
    if (owner.guest) return null; // no account to read it in
    const input = { ...to, userId: owner.id };
    const recipient = await db.user.findUnique({ where: { id: input.userId }, select: recipientSelect });
    const data = recipient && rowFor(input, recipient);
    if (!data) return null;
    try {
      return await db.notification.create({ data });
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
