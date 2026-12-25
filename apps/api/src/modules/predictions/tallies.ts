import { shiftWeek, type Tally, weekRange } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import { Prisma } from '../../generated/prisma/client';

export interface MemberTally extends Tally {
  leagueId: string;
  userId: string;
}

/**
 * What every member's guesses have earned in these prediction leagues, in one week or since they
 * joined. Worked out from the results as they are now, so a score the provider corrects is
 * corrected here too. Not counted: matches not played out (walkovers), guesses changed after
 * kick-off, and matches from before the member joined.
 */
export async function tallies(prisma: PrismaService, leagueIds: string[], week?: string): Promise<MemberTally[]> {
  if (!leagueIds.length) return [];
  const range = week ? weekRange(week) : null;
  const inWeek = range ? Prisma.sql`AND f."kickoffAt" >= ${range.from} AND f."kickoffAt" < ${range.to}` : Prisma.empty;
  return prisma.$queryRaw<MemberTally[]>`
    SELECT m."leagueId", m."userId", count(f.id)::int AS guesses,
      count(f.id) FILTER (WHERE p."homeScore" = f."homeScore" AND p."awayScore" = f."awayScore")::int AS exact,
      count(f.id) FILTER (WHERE sign(p."homeScore" - p."awayScore") = sign(f."homeScore" - f."awayScore"))::int AS right
    FROM prediction_league_members m
    JOIN prediction_leagues l ON l.id = m."leagueId"
    JOIN users u ON u.id = m."userId" AND u."deletedAt" IS NULL AND u."suspendedAt" IS NULL
    LEFT JOIN (predictions p JOIN fixtures f ON f.id = p."fixtureId" AND f.status = 'FINISHED' AND NOT f.awarded
        AND f."homeScore" IS NOT NULL AND f."awayScore" IS NOT NULL AND p."guessedAt" < f."kickoffAt" ${inWeek})
      ON p."userId" = m."userId" AND f."leagueId" = l."competitionId" AND f."kickoffAt" >= m."joinedAt"
    WHERE m."leagueId" IN (${Prisma.join(leagueIds)})
    GROUP BY m."leagueId", m."userId"
    ORDER BY m."joinedAt", m."userId"`; // those level on points stay in the order they joined
}

/** Hours after a week's end when it is called over, whatever the provider still says of its matches. */
const PATIENCE_MS = 12 * 3600_000;

export interface WeekState {
  /** Every match of the week has been played, or won't be. */
  over: boolean;
  /** Matches there were, and matches played to the end. */
  matches: number;
  played: number;
}

/** How far a football league's week has got, by what the provider in use says. */
export async function weekState(prisma: PrismaService, provider: string, competitionId: string, week: string, now: Date): Promise<WeekState> {
  const { from, to } = weekRange(week);
  const rows = await prisma.fixture.groupBy({ by: ['status', 'awarded'], where: { provider, leagueId: competitionId, kickoffAt: { gte: from, lt: to } }, _count: true });
  const sum = (match: (r: (typeof rows)[number]) => boolean) => rows.filter(match).reduce((n, r) => n + r._count, 0);
  const pending = sum((r) => ['SCHEDULED', 'LIVE', 'HALFTIME'].includes(r.status));
  const played = sum((r) => r.status === 'FINISHED' && !r.awarded);
  return { matches: sum(() => true), played, over: (played > 0 && pending === 0) || now.getTime() > to.getTime() + PATIENCE_MS };
}

/** Whether a football league has matches in the week after this one. */
export const hasNextWeek = async (prisma: PrismaService, provider: string, competitionIds: string[], week: string) => {
  const { from, to } = weekRange(shiftWeek(week, 1));
  return !!(await prisma.fixture.findFirst({ where: { provider, leagueId: { in: competitionIds }, kickoffAt: { gte: from, lt: to } }, select: { id: true } }));
};
