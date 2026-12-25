import { Injectable } from '@nestjs/common';
import { rankTallies, shiftWeek, weekEnds, weekOf, weekRange } from '@sceneai/shared';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { addDays, addMinutes } from '../../common/time';
import { FootballService } from '../football/football.service';
import { NotificationsService, type NotifyInput } from '../notifications/notifications.service';
import { tallies, weekState } from './tallies';

/** The reminder goes out in the hours before the first match, while there is time to guess. */
const REMIND_FROM_MIN = 3 * 60;
const REMIND_UNTIL_MIN = 10;
/** With match data older than this the kick-off may have moved: better no reminder than a wrong one. */
const FRESH_MIN = 45;
/** A week's result is news until this long after its end. */
const NEWS_DAYS = 3;
const FANS = 500;
const LEAGUES = 100;

/**
 * Midweek (Tuesday to Thursday, in Addis Ababa) and the weekend round (Friday to Monday) each get one
 * reminder at most. Named after the week and the part, with the moments it lasts from and to.
 */
export function partOfWeek(at: Date): { key: string; to: Date } {
  const week = weekOf(at);
  const { from, to } = weekRange(week);
  const friday = addDays(from, 3);
  return at < friday ? { key: `${week}:midweek`, to: friday } : { key: `${week}:weekend`, to };
}

/**
 * Keeps prediction leagues going: a reminder before the first match for members who haven't
 * guessed, and, once a week's last match is over, how it went. Runs every few minutes on what the
 * football sync stored; a run that breaks off is repeated and nobody hears it twice.
 */
@Injectable()
export class PredictionNoticesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly football: FootballService,
    private readonly notifications: NotificationsService,
  ) {}

  async tick(now = new Date()): Promise<{ reminders: number; results: number }> {
    const competitions = await this.prisma.league.findMany({ where: { predictionLeagues: { some: {} } }, select: { id: true, guessRemindedFor: true } });
    let reminders = 0;
    let results = 0;
    for (const c of competitions) {
      reminders += await this.remind(c, now);
      for (const week of [shiftWeek(weekOf(now), -1), weekOf(now)]) results += await this.tellWeek(c.id, week, now);
    }
    if (reminders) metrics.inc('prediction_notices_total', { kind: 'reminder' }, reminders);
    if (results) metrics.inc('prediction_notices_total', { kind: 'week' }, results);
    if (reminders || results) logger.info({ reminders, results }, 'prediction leagues told');
    return { reminders, results };
  }

  private async remind(c: { id: string; guessRemindedFor: string | null }, now: Date): Promise<number> {
    const provider = this.football.provider.name;
    const next = await this.prisma.fixture.findFirst({
      where: { provider, leagueId: c.id, status: 'SCHEDULED', kickoffAt: { gt: addMinutes(now, REMIND_UNTIL_MIN), lte: addMinutes(now, REMIND_FROM_MIN) }, retrievedAt: { gte: addMinutes(now, -FRESH_MIN) } },
      orderBy: { kickoffAt: 'asc' },
      select: { kickoffAt: true },
    });
    if (!next) return 0;
    const part = partOfWeek(next.kickoffAt);
    if (c.guessRemindedFor === part.key) return 0;
    let told = 0;
    for (let after = ''; ; ) {
      // What each member can still guess in this part of the week and hasn't, over all their leagues.
      const fans = await this.prisma.$queryRaw<{ userId: string; missing: number; first: string }[]>`
        SELECT t."userId", count(*)::int AS missing, (array_agg(f.id ORDER BY f."kickoffAt", f.id))[1] AS first
        FROM (SELECT DISTINCT m."userId", l."competitionId" FROM prediction_league_members m JOIN prediction_leagues l ON l.id = m."leagueId"
              WHERE m."userId" > ${after} AND EXISTS (SELECT 1 FROM prediction_league_members mm JOIN prediction_leagues ll ON ll.id = mm."leagueId" WHERE mm."userId" = m."userId" AND ll."competitionId" = ${c.id})) t
        JOIN users u ON u.id = t."userId" AND u."deletedAt" IS NULL AND u."suspendedAt" IS NULL
        JOIN fixtures f ON f."leagueId" = t."competitionId" AND f.provider = ${provider} AND f.status = 'SCHEDULED' AND f."kickoffAt" > ${now} AND f."kickoffAt" < ${part.to}
        WHERE NOT EXISTS (SELECT 1 FROM predictions p WHERE p."userId" = t."userId" AND p."fixtureId" = f.id)
        GROUP BY t."userId" ORDER BY t."userId" LIMIT ${FANS}`;
      const matches = new Map((await this.prisma.fixture.findMany({ where: { id: { in: [...new Set(fans.map((f) => f.first))] } }, include: { homeClub: true, awayClub: true } })).map((f) => [f.id, f]));
      told += await this.notifications.createMany(
        fans.map((u) => {
          const f = matches.get(u.first)!;
          const side = (club: { name: string; nameAm: string | null } | null, fallback: string) => ({ name: club?.name ?? fallback, nameAm: club?.nameAm ?? null });
          return {
            userId: u.userId,
            type: 'league' as const,
            message: { key: 'guess_soon' as const, missing: u.missing, kickoffAt: f.kickoffAt, home: side(f.homeClub, f.homeName), away: side(f.awayClub, f.awayName), sample: f.isSample },
            href: `/predictions?week=${weekOf(f.kickoffAt)}`,
            dedupeKey: `guess-soon:${part.key}:${u.userId}`,
          };
        }),
      );
      if (fans.length < FANS) break;
      after = fans[fans.length - 1]!.userId;
    }
    await this.prisma.league.update({ where: { id: c.id }, data: { guessRemindedFor: part.key } });
    return told;
  }

  /** Once a week is over: who won, who came last and where the reader finished, to all who guessed. */
  private async tellWeek(competitionId: string, week: string, now: Date): Promise<number> {
    const { from, to } = weekRange(week);
    if (now >= addDays(to, NEWS_DAYS)) return 0;
    const untold = { competitionId, createdAt: { lt: to }, OR: [{ toldWeek: null }, { toldWeek: { lt: week } }] };
    if (!(await this.prisma.predictionLeague.findFirst({ where: untold, select: { id: true } }))) return 0;
    const provider = this.football.provider.name;
    const state = await weekState(this.prisma, provider, competitionId, week, now);
    if (!state.over || !state.played) return 0;
    const sample = !!(await this.prisma.fixture.findFirst({ where: { provider, leagueId: competitionId, isSample: true, kickoffAt: { gte: from, lt: to } }, select: { id: true } }));
    let told = 0;
    for (;;) {
      // Each batch is marked when it has been told, so the next one starts behind it.
      const leagues = await this.prisma.predictionLeague.findMany({ where: untold, orderBy: { id: 'asc' }, take: LEAGUES, select: { id: true, name: true } });
      if (!leagues.length) break;
      const ids = leagues.map((l) => l.id);
      const rows = await tallies(this.prisma, ids, week);
      const people = new Map((await this.prisma.predictionLeagueMember.findMany({ where: { leagueId: { in: ids } }, select: { leagueId: true, userId: true, teasing: true, user: { select: { displayName: true } } } })).map((m) => [`${m.leagueId}:${m.userId}`, m]));
      const news: (NotifyInput & { dedupeKey: string })[] = [];
      for (const league of leagues) {
        const played = rankTallies(rows.filter((r) => r.leagueId === league.id && r.guesses > 0));
        if (played.length < 2) continue;
        const ends = weekEnds(played);
        const who = (list: typeof played) => ({ name: people.get(`${league.id}:${list[0]!.userId}`)?.user.displayName ?? '', others: list.length - 1, points: list[0]!.points });
        const teasable = (list: typeof played) => list.some((r) => people.get(`${league.id}:${r.userId}`)?.teasing);
        for (const r of played) {
          const place = !ends ? 'level' : r.rank === 1 ? 'first' : ends.last.some((l) => l.userId === r.userId) ? 'last' : 'between';
          news.push({
            userId: r.userId,
            type: 'league',
            message: {
              key: 'league_week',
              league: league.name,
              place,
              rank: r.rank,
              points: r.points,
              winner: ends ? who(ends.first) : null,
              loser: ends ? who(ends.last) : null,
              video: !!ends && (place === 'last' ? !!people.get(`${league.id}:${r.userId}`)?.teasing : teasable(ends.last)),
              sample,
            },
            href: `/predictions/${league.id}?week=${week}`,
            dedupeKey: `league-week:${league.id}:${week}:${r.userId}`,
          });
        }
      }
      for (let i = 0; i < news.length; i += FANS) told += await this.notifications.createMany(news.slice(i, i + FANS));
      await this.prisma.predictionLeague.updateMany({ where: { id: { in: ids } }, data: { toldWeek: week } });
    }
    return told;
  }
}
