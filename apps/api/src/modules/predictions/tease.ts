import type { PrismaService } from '../../common/prisma.service';

/** The two in a prediction league, and that the friend doesn't mind videos about coming last. */
export async function mayTease(prisma: PrismaService, t: { leagueId: string | null; userId: string; friendId: string | null }): Promise<boolean> {
  if (!t.leagueId || !t.friendId || t.friendId === t.userId) return false;
  const [me, friend] = await Promise.all([
    prisma.predictionLeagueMember.findUnique({ where: { leagueId_userId: { leagueId: t.leagueId, userId: t.userId } }, select: { userId: true } }),
    prisma.predictionLeagueMember.findFirst({ where: { leagueId: t.leagueId, userId: t.friendId, teasing: true, user: { deletedAt: null, suspendedAt: null } }, select: { userId: true } }),
  ]);
  return !!me && !!friend;
}

/** What a script needs to know of the friend it is about. Every number here is real. */
export interface TeasedFriend {
  league: string;
  /** What the two call themselves. */
  me: string;
  friend: string;
  myPoints: number;
  theirPoints: number;
  /** The guess that went most wrong, and how the match ended. */
  worst: { home: { name: string; nameAm: string | null }; away: { name: string; nameAm: string | null }; guess: [number, number]; result: [number, number] } | null;
  /** The facts (see PredictionsService.tease) that state the points, and that guess. */
  factIds: string[];
}

/** How the facts about the friend are worded (also in the script check). `days`: "15 September to 21 September". */
export const pointsFact = (t: { league: string; days: string; me: string; myPoints: number; friend: string; theirPoints: number }) => `Prediction league "${t.league}", ${t.days}: ${t.me} got ${t.myPoints} points, ${t.friend} came last with ${t.theirPoints}`;
export const worstGuessFact = (t: { friend: string; home: string; away: string; guess: [number, number]; result: [number, number] }) => `${t.friend} guessed ${t.home} ${t.guess[0]}–${t.guess[1]} ${t.away}; the match ended ${t.home} ${t.result[0]}–${t.result[1]} ${t.away}`;
