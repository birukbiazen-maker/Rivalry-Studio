import type { PrismaService, Tx } from './prisma.service';

/**
 * Who now owns what this person made. A visitor's video moves to their account when they
 * sign up, which can happen while it is still being made: the worker started for the
 * guest, and what it finishes belongs to the account.
 */
export async function ownerNow(db: PrismaService | Tx, userId: string): Promise<{ id: string; guest: boolean }> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { guest: true, claimedById: true } });
  return { id: u?.claimedById ?? userId, guest: !!u?.guest && !u.claimedById };
}
