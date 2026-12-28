import { appLanguage } from '@sceneai/shared';
import { env } from '../config/env';
import type { PrismaClient } from '../generated/prisma/client';
import { AUTH_EMAILS } from '../modules/mail/auth-emails';
import type { MailMessage } from '../modules/mail/mailer';
import { transactional } from '../modules/mail/templates';

/**
 * For someone on the team who lost both their phone and their backup codes. Only for whoever
 * holds the server: nothing on the site can do this, so nobody can be talked into it there.
 */
export async function resetSecondStep(prisma: Pick<PrismaClient, 'user' | '$transaction'>, rawEmail: string): Promise<{ ok: boolean; message: string; mail?: MailMessage }> {
  const email = rawEmail.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email }, include: { secondStep: true, preference: { select: { language: true } } } });
  if (!user || user.guest || user.deletedAt) return { ok: false, message: `There is no account with the address ${email}.` };
  if (!user.secondStep) return { ok: true, message: `@${user.username} has no second step to reset. The site asks them to set one up when they open Admin.` };
  await prisma.$transaction(async (tx) => {
    await tx.secondStep.delete({ where: { userId: user.id } });
    // Whoever has the lost phone may be signed in on it.
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.session.updateMany({ where: { userId: user.id }, data: { secondStepAt: null } });
    await tx.auditLog.create({ data: { actorId: null, action: 'auth.second_step_reset_on_server', targetType: 'user', targetId: user.id } });
  });
  const lang = appLanguage(user.preference?.language ?? 'en');
  const mail = AUTH_EMAILS.secondStepReset(lang);
  return {
    ok: true,
    message: `@${user.username} is signed out everywhere. When they open Admin again, they set up a new second step: do it now, before somebody who knows the password does.`,
    mail: transactional({ to: email, subject: mail.subject, name: user.displayName, lines: mail.lines, lang, action: { label: mail.action!, url: `${env.APP_URL}/login` } }),
  };
}
