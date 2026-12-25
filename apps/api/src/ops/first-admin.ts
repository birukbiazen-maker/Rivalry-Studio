import type { Prisma, PrismaClient } from '../generated/prisma/client';

/**
 * Makes an existing account an admin. Only for whoever holds the server: on a new site
 * nobody is an admin yet, so nobody could do this on the Admin screen.
 */
export async function makeAdmin(prisma: Pick<PrismaClient, 'user' | '$transaction'>, rawEmail: string): Promise<{ ok: boolean; message: string }> {
  const email = rawEmail.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, username: true, role: true, guest: true, emailVerifiedAt: true, suspendedAt: true, deletedAt: true } });
  if (!user || user.guest || user.deletedAt) return { ok: false, message: `There is no account with the address ${email}. Sign up on the site first (if you joined with Telegram, add this address in Settings), then run this again.` };
  // Anyone can type someone else's address into the sign-up form; only its owner can confirm it.
  if (!user.emailVerifiedAt) return { ok: false, message: `${email} has not been confirmed yet. Open the link in the sign-up email, then run this again.` };
  if (user.suspendedAt) return { ok: false, message: `The account ${email} is suspended.` };
  if (user.role === 'ADMIN') return { ok: true, message: `@${user.username} is already an admin.` };
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
    await tx.auditLog.create({ data: { actorId: null, action: 'admin.granted_on_server', targetType: 'user', targetId: user.id, metadata: { from: user.role } as Prisma.InputJsonValue } });
  });
  return { ok: true, message: `@${user.username} is now an admin. Reload the site and open Admin in the menu: it first asks you to set up a second sign-in step with your phone. Do it now, before somebody who knows the password does.` };
}
