import { Injectable } from '@nestjs/common';
import type { BadgeDto, LeaderboardRowDto } from '@sceneai/shared';
import { logger } from '../../common/logger';
import { ownerNow } from '../../common/owner';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { dayKey, isoWeekKey, monthKey } from '../../common/time';
import { Prisma } from '../../generated/prisma/client';
import type { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';

export const BADGES: Omit<BadgeDto, 'awardedAt'>[] = [
  { code: 'loyal_fan', name: 'Loyal Fan', description: 'Picked a club and declared your rivals.', tier: 'bronze', icon: 'heart' },
  { code: 'first_whistle', name: 'First Whistle', description: 'Published your first creation.', tier: 'bronze', icon: 'megaphone' },
  { code: 'director', name: 'Director’s Cut', description: 'Rendered your first video.', tier: 'bronze', icon: 'clapperboard' },
  { code: 'derby_debut', name: 'Derby Debut', description: 'Entered your first derby battle.', tier: 'bronze', icon: 'swords' },
  { code: 'fair_play', name: 'Fair Play', description: 'Voted in five battles.', tier: 'bronze', icon: 'handshake' },
  { code: 'bilingual_banter', name: 'Bilingual Banter', description: 'Published in both Amharic and English.', tier: 'silver', icon: 'languages' },
  { code: 'crowd_pleaser', name: 'Crowd Pleaser', description: 'A post earned 25 reactions.', tier: 'silver', icon: 'flame' },
  { code: 'community_builder', name: 'Community Builder', description: 'Started a fan community.', tier: 'silver', icon: 'users' },
  { code: 'oracle', name: 'The Oracle', description: 'Predicted an exact scoreline.', tier: 'gold', icon: 'sparkles' },
  { code: 'derby_champion', name: 'Derby Champion', description: 'Won a derby battle.', tier: 'gold', icon: 'trophy' },
];

export const POINTS = {
  post_published: 10,
  reaction_received: 1,
  challenge_entry: 15,
  vote_cast: 2,
  prediction_exact: 50,
  prediction_outcome: 20,
} as const;

/** Daily caps stop point farming. */
const DAILY_CAPS: Partial<Record<string, number>> = { post_published: 5, reaction_received: 50, vote_cast: 10 };

export type Period = 'WEEK' | 'MONTH' | 'ALL_TIME';
export const periodKey = (p: Period, d = new Date()) => (p === 'WEEK' ? isoWeekKey(d) : p === 'MONTH' ? monthKey(d) : 'all');

export interface AwardInput {
  userId: string;
  kind: string;
  points: number;
  refType: string;
  refId: string;
  clubId?: string | null;
}

@Injectable()
export class GamificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Idempotent on (user, kind, refId). Updates denormalised leaderboards in the same transaction. */
  async award(input: AwardInput, tx?: Tx): Promise<boolean> {
    const run = async (db: Tx) => {
      const cap = DAILY_CAPS[input.kind];
      if (cap) {
        const rows = await db.$queryRaw<{ count: number }[]>`
          INSERT INTO usage_counters ("userId", metric, "periodKey", count) VALUES (${input.userId}, ${`points:${input.kind}`}, ${dayKey()}, 1)
          ON CONFLICT ("userId", metric, "periodKey") DO UPDATE SET count = usage_counters.count + 1 RETURNING count`;
        if ((rows[0]?.count ?? 0) > cap) return false;
      }
      const inserted = await db.pointEvent.createMany({ data: [input], skipDuplicates: true });
      if (!inserted.count) return false;
      await db.user.update({ where: { id: input.userId }, data: { points: { increment: input.points } } });
      const clubId =
        input.clubId ?? (await db.userPreference.findUnique({ where: { userId: input.userId }, select: { favoriteClubId: true } }))?.favoriteClubId ?? null;
      const scopes = ['global', ...(clubId ? [`club:${clubId}`] : [])];
      for (const period of ['WEEK', 'MONTH', 'ALL_TIME'] as Period[]) {
        for (const scope of scopes) {
          await db.$executeRaw`
            INSERT INTO leaderboard_entries (id, period, "periodKey", scope, "userId", points, "updatedAt")
            VALUES (${`lb_${period}_${periodKey(period)}_${scope}_${input.userId}`}, ${period}, ${periodKey(period)}, ${scope}, ${input.userId}, ${input.points}, now())
            ON CONFLICT (period, "periodKey", scope, "userId") DO UPDATE SET points = leaderboard_entries.points + ${input.points}, "updatedAt" = now()`;
        }
      }
      return true;
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  async awardBadge(earnedBy: string, code: string, refId?: string) {
    const { id: userId, guest } = await ownerNow(this.prisma, earnedBy);
    if (guest) return false; // awarded when they sign up (GuestsService.claim)
    const badge = await this.prisma.badge.findUnique({ where: { code } });
    if (!badge) {
      logger.warn({ code }, 'unknown badge');
      return false;
    }
    try {
      await this.prisma.userBadge.create({ data: { userId, badgeId: badge.id, refId } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      throw err;
    }
    await this.notifications.create({ userId, type: 'badge', message: { key: 'badge', code, name: badge.name, description: badge.description }, href: '/profile', dedupeKey: `badge:${userId}:${code}` });
    return true;
  }

  /** Re-evaluates creation milestones after a publish. */
  async afterPublish(userId: string) {
    const [posts, languages] = await Promise.all([
      this.prisma.post.count({ where: { authorId: userId, deletedAt: null } }),
      this.prisma.post.findMany({ where: { authorId: userId, deletedAt: null }, distinct: ['language'], select: { language: true } }),
    ]);
    if (posts >= 1) await this.awardBadge(userId, 'first_whistle');
    if (languages.length >= 2) await this.awardBadge(userId, 'bilingual_banter');
  }

  async leaderboard(period: Period, scope: string, media: MediaService, limit = 50): Promise<{ periodKey: string; rows: LeaderboardRowDto[] }> {
    const key = periodKey(period);
    const rows = await this.prisma.leaderboardEntry.findMany({
      where: { period, periodKey: key, scope, user: { deletedAt: null, suspendedAt: null } },
      orderBy: [{ points: 'desc' }, { updatedAt: 'asc' }],
      take: limit,
      include: { user: { include: userSummaryInclude } },
    });
    return {
      periodKey: key,
      rows: await Promise.all(rows.map(async (r, i) => ({ rank: i + 1, points: r.points, user: await userSummary(r.user, media) }))),
    };
  }

  async myRank(userId: string, period: Period, scope: string) {
    const key = periodKey(period);
    const mine = await this.prisma.leaderboardEntry.findUnique({ where: { period_periodKey_scope_userId: { period, periodKey: key, scope, userId } } });
    if (!mine) return { rank: null, points: 0 };
    const ahead = await this.prisma.leaderboardEntry.count({ where: { period, periodKey: key, scope, points: { gt: mine.points } } });
    return { rank: ahead + 1, points: mine.points };
  }
}
