import { Injectable } from '@nestjs/common';
import { isPlayed, matchResult } from '@sceneai/shared';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { addMinutes } from '../../common/time';
import type { Club, Fixture } from '../../generated/prisma/client';
import type { NotificationMessage } from '../notifications/messages';
import { NotificationsService } from '../notifications/notifications.service';
import { FootballService } from './football.service';

/** A reminder goes out in the hour before kick-off, but not in the last minutes (they are watching by then). */
const REMIND_FROM_MIN = 60;
const REMIND_UNTIL_MIN = 5;
/** With match data older than this the kick-off may have moved: better no reminder than a wrong one. */
const FRESH_MIN = 45;
/** A result is news until this long after kick-off; after an outage nobody is told of yesterday's match. */
const NEWS_MIN = 6 * 60;
/** A match put back by less than this is still the match they were reminded of. */
const SAME_MATCH_MS = 6 * 3600_000;
const BATCH = 500;

type Match = Fixture & { homeClub: Club | null; awayClub: Club | null };
type Side = 'home' | 'away';

/**
 * Tells the fans of both clubs that their match is about to start, and the score at the final
 * whistle, with a link to a video about it. Runs every minute on what the football sync stored, so
 * a result is never told before the provider confirmed it. Each match is marked when all its fans
 * have been told; a run that breaks off is repeated and nobody hears it twice.
 */
@Injectable()
export class MatchNoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly football: FootballService,
    private readonly notifications: NotificationsService,
  ) {}

  async tick(now = new Date()): Promise<{ reminders: number; results: number }> {
    const known = { provider: this.football.provider.name, OR: [{ homeClubId: { not: null } }, { awayClubId: { not: null } }] };
    const include = { homeClub: true, awayClub: true };
    let reminders = 0;
    let results = 0;

    const soon = await this.prisma.fixture.findMany({
      where: { ...known, status: 'SCHEDULED', kickoffAt: { gt: addMinutes(now, REMIND_UNTIL_MIN), lte: addMinutes(now, REMIND_FROM_MIN) }, retrievedAt: { gte: addMinutes(now, -FRESH_MIN) } },
      include,
    });
    for (const f of soon) {
      if (f.remindedFor && Math.abs(f.remindedFor.getTime() - f.kickoffAt.getTime()) < SAME_MATCH_MS) continue;
      // The day is part of the key: a match moved to another one is worth a new reminder.
      reminders += await this.tell(f, `match-soon:${f.id}:${f.kickoffAt.toISOString().slice(0, 10)}`, () => ({ key: 'match_soon', kickoffAt: f.kickoffAt, ...sides(f) }));
      await this.prisma.fixture.update({ where: { id: f.id }, data: { remindedFor: f.kickoffAt } });
    }

    const over = await this.prisma.fixture.findMany({
      where: { ...known, status: 'FINISHED', awarded: false, homeScore: { not: null }, awayScore: { not: null }, resultSentAt: null, kickoffAt: { gte: addMinutes(now, -NEWS_MIN), lte: now } },
      include,
    });
    for (const f of over) {
      if (!isPlayed(f)) continue;
      results += await this.tell(f, `match-over:${f.id}`, (side, rival) => ({
        key: 'match_over',
        homeScore: f.homeScore,
        awayScore: f.awayScore,
        outcome: matchResult(f, side)!.outcome,
        rival,
        ...sides(f),
      }));
      await this.prisma.fixture.update({ where: { id: f.id }, data: { resultSentAt: now } });
    }

    if (reminders) metrics.inc('match_notices_total', { kind: 'reminder' }, reminders);
    if (results) metrics.inc('match_notices_total', { kind: 'result' }, results);
    if (reminders || results) logger.info({ reminders, results }, 'fans told about their matches');
    return { reminders, results };
  }

  /** Tells every fan of either club, a few hundred at a time; how many were told. */
  private async tell(f: Match, key: string, message: (side: Side, rival: boolean) => NotificationMessage): Promise<number> {
    let told = 0;
    for (const side of ['home', 'away'] as const) {
      const [clubId, opponentId] = side === 'home' ? [f.homeClubId, f.awayClubId] : [f.awayClubId, f.homeClubId];
      if (!clubId) continue;
      for (let after: string | undefined; ; ) {
        const fans = await this.prisma.user.findMany({
          where: { guest: false, deletedAt: null, suspendedAt: null, preference: { favoriteClubId: clubId } },
          select: { id: true, rivalClubs: { where: { clubId: opponentId ?? '' }, select: { clubId: true } } },
          orderBy: { id: 'asc' },
          take: BATCH,
          ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        });
        told += await this.notifications.createMany(
          fans.map((u) => ({ userId: u.id, type: 'match' as const, message: message(side, u.rivalClubs.length > 0), href: `/studio/video/new?fixture=${f.id}`, dedupeKey: `${key}:${u.id}` })),
        );
        if (fans.length < BATCH) break;
        after = fans[fans.length - 1]!.id;
      }
    }
    return told;
  }
}

const name = (c: Club | null, fallback: string) => ({ name: c?.name ?? fallback, nameAm: c?.nameAm ?? null });
const sides = (f: Match) => ({ home: name(f.homeClub, f.homeName), away: name(f.awayClub, f.awayName), sample: f.isSample });
