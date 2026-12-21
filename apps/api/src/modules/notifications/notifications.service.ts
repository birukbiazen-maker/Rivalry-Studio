import { Injectable } from '@nestjs/common';
import type { NotificationDto, Paginated } from '@rivalry/shared';
import { logger } from '../../common/logger';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import type { MediaService } from '../media/media.service';

export interface NotifyInput {
  userId: string;
  type: 'comment' | 'reaction' | 'follow' | 'challenge' | 'render' | 'billing' | 'moderation' | 'badge' | 'match';
  title: string;
  body?: string;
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

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: NotifyInput, tx?: Tx) {
    if (input.actorId && input.actorId === input.userId) return null;
    const db = tx ?? this.prisma;
    const prefKey = PREF_KEY[input.type];
    if (prefKey) {
      const pref = await db.userPreference.findUnique({ where: { userId: input.userId }, select: { notifications: true } });
      const settings = (pref?.notifications ?? {}) as Record<string, boolean>;
      if (settings[prefKey] === false) return null;
    }
    try {
      return await db.notification.create({
        data: { userId: input.userId, type: input.type, title: input.title, body: input.body ?? '', href: input.href, actorId: input.actorId ?? null, dedupeKey: input.dedupeKey },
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
