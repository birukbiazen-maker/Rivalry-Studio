import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { env } from '../../config/env';
import { logger } from '../../common/logger';
import { Mailer } from '../mail/mailer';
import { transactional } from '../mail/templates';
import { AUTH_EMAILS, type Lang } from '../mail/auth-emails';
import { appLanguage, type LoginInput, type RegisterInput, safeNextPath } from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, conflict, tooManyRequests, unauthorized } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { hitLimit } from '../../common/rate-limit';
import { RedisService } from '../../common/redis.service';
import { Prisma } from '../../generated/prisma/client';
import { ModerationService } from '../moderation/moderation.service';
import { GuestsService } from './guests.service';
import { hashPassword, verifyPassword } from './password';
import { ReauthService } from './reauth.service';
import { hashRefreshToken, newRefreshToken, REFRESH_TTL_SEC, signAccessToken } from './tokens';

export interface SessionMeta {
  ip: string | null;
  userAgent: string | null;
  /** Interface language of the request (switch cookie, else browser). Sign-up stores it on the profile. */
  language?: Lang;
}

const PREF_LANG = { preference: { select: { language: true } } } as const;
const langOf = (u: { preference: { language: string } | null }): Lang => appLanguage(u.preference?.language ?? 'en');

/** For this long the old address can undo a confirmed change of email. */
export const UNDO_DAYS = 7;

interface SignUp {
  username: string;
  displayName: string;
  passwordHash: string;
}

/** A transactional email from one of the bilingual account templates. */
function accountMail(to: string, name: string | null, lang: Lang, mail: { subject: string; lines: string[]; action?: string }, url?: string) {
  return transactional({ to, subject: mail.subject, name, lines: mail.lines, lang, ...(mail.action && url ? { action: { label: mail.action, url } } : {}) });
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  userId: string;
}

const RESERVED = new Set(['admin', 'sceneai', 'scene_ai', 'sceneai_official', 'support', 'moderator', 'official', 'help', 'api', 'system', 'me', 'settings']);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly moderation: ModerationService,
    private readonly mailer: Mailer,
    private readonly guests: GuestsService,
    private readonly reauth: ReauthService,
  ) {}

  /** A session for a visitor's one video. Keeps the session this browser already has, a fan's or a guest's. */
  async startGuest(refreshToken: string | undefined, meta: SessionMeta): Promise<IssuedTokens> {
    const kept = refreshToken ? await this.refresh(refreshToken, meta).catch(() => null) : null;
    if (kept) return kept;
    const guest = await this.guests.create({ ip: meta.ip, language: meta.language ?? 'en' });
    return this.issue(guest.id, guest.role, meta);
  }

  /** Always succeeds from the caller's view so it can't be used to discover accounts. */
  async requestPasswordReset(email: string, meta: SessionMeta) {
    if (await hitLimit(this.redis, `forgot:${email}`, 3, 3600)) return;
    if (meta.ip && (await hitLimit(this.redis, `forgot-ip:${meta.ip}`, 20, 3600))) return;
    const user = await this.prisma.user.findUnique({ where: { email }, include: PREF_LANG });
    if (!user || user.guest || user.deletedAt || user.suspendedAt) return;
    await this.sendPasswordReset(user, meta);
  }

  private async sendPasswordReset(user: { id: string; email: string | null; displayName: string; preference: { language: string } | null }, meta: SessionMeta) {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.passwordReset.create({
      data: { userId: user.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 30 * 60_000) },
    });
    const link = `${env.APP_URL}/reset-password?token=${token}`;
    try {
      await this.mailer.send(accountMail(user.email!, user.displayName, langOf(user), AUTH_EMAILS.reset(langOf(user)), link));
    } catch (err) {
      logger.error({ err }, 'password reset email failed');
    }
    await this.audit.log({ actorId: user.id, action: 'auth.password_reset_requested', targetType: 'user', targetId: user.id, ip: meta.ip });
  }

  async resetPassword(token: string, newPassword: string, meta: SessionMeta) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const reset = await this.prisma.passwordReset.findUnique({ where: { tokenHash } });
    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      throw new AppError(400, 'invalid_token', 'This reset link has expired or was already used. Request a new one.');
    }
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordReset.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new AppError(400, 'invalid_token', 'This reset link was already used.');
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash: await hashPassword(newPassword) } });
      await this.closeOpenLinks(tx, reset.userId);
      await tx.session.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ actorId: reset.userId, action: 'auth.password_reset', targetType: 'user', targetId: reset.userId, ip: meta.ip }, tx);
    });
    return { ok: true };
  }

  /**
   * Links that would change who owns the account, sent before its password or address changed:
   * whoever asked for them may be the reason for the change.
   */
  private async closeOpenLinks(tx: Tx, userId: string) {
    await tx.passwordReset.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    await tx.emailChange.updateMany({ where: { userId, closedAt: null }, data: { closedAt: new Date(), outcome: 'cancelled' } });
  }

  /** Emails a single-use verification link (valid 48 hours). Best effort: failures are logged. */
  async sendVerification(userId: string, opts: { manual?: boolean; next?: string; guestId?: string | null; signUp?: SignUp } = {}) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: PREF_LANG });
    if (!user.email) throw new AppError(400, 'email_needed', 'Add your email address in Settings first.');
    if (user.emailVerifiedAt) throw new AppError(400, 'already_verified', 'Your email is already verified.');
    if (opts.manual && (await hitLimit(this.redis, `verify-resend:${userId}`, 3, 3600))) throw tooManyRequests(3600);
    const token = randomBytes(32).toString('base64url');
    // Sent again: for the latest sign-up with this address.
    const latest = opts.signUp ? null : await this.prisma.emailVerification.findFirst({ where: { userId, signUp: { not: Prisma.DbNull } }, orderBy: { createdAt: 'desc' }, select: { signUp: true } });
    const signUp = (opts.signUp ?? latest?.signUp ?? undefined) as Prisma.InputJsonValue | undefined;
    await this.prisma.emailVerification.create({
      data: { userId, guestId: opts.guestId ?? null, signUp, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 48 * 3600_000) },
    });
    const next = safeNextPath(opts.next);
    const link = `${env.APP_URL}/verify-email?token=${token}${next ? `&next=${encodeURIComponent(next)}` : ''}`;
    try {
      await this.mailer.send(accountMail(user.email, user.displayName, langOf(user), AUTH_EMAILS.verify(langOf(user)), link));
    } catch (err) {
      logger.error({ err }, 'verification email failed');
    }
    return { ok: true };
  }

  async verifyEmail(token: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const row = await this.prisma.emailVerification.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!row || row.usedAt || row.expiresAt < new Date() || row.user.deletedAt) {
      throw new AppError(400, 'invalid_token', 'This confirmation link has expired or was already used. Send a new one from your account.');
    }
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerification.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new AppError(400, 'invalid_token', 'This confirmation link was already used.');
      // An address only counts as verified if it is still the account's address.
      const { count } = await tx.user.updateMany({ where: { id: row.userId, email: row.user.email, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
      if (count) {
        // Anyone can sign up with somebody else's address and wait for them to confirm it. So the
        // account takes the password and names of the sign-up this link was sent for, and the
        // links of other sign-ups are over.
        const signUp = row.signUp as unknown as SignUp | null;
        if (signUp) {
          const nameFree = !(await tx.user.findFirst({ where: { username: signUp.username, id: { not: row.userId } }, select: { id: true } }));
          await tx.user.update({ where: { id: row.userId }, data: { passwordHash: signUp.passwordHash, ...(nameFree ? { username: signUp.username, displayName: signUp.displayName } : {}) } });
        }
        await tx.emailVerification.updateMany({ where: { userId: row.userId }, data: { signUp: Prisma.DbNull } });
        await tx.emailVerification.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: new Date() } });
      }
      await this.audit.log({ actorId: row.userId, action: 'auth.email_verified', targetType: 'user', targetId: row.userId }, tx);
    });
    return { userId: row.userId };
  }

  /**
   * The confirmation link proves control of the inbox, so it also signs the user in. A video
   * they made before signing up comes along: the guest is on record from the sign-up, because
   * the link is often opened on another device.
   */
  async verifyEmailAndSignIn(token: string, meta: SessionMeta, refreshToken?: string): Promise<IssuedTokens> {
    const { userId } = await this.verifyEmail(token);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.suspendedAt) throw new AppError(403, 'suspended', 'This account is suspended. Contact support if you think this is a mistake.');
    await this.audit.log({ actorId: userId, action: 'auth.login', targetType: 'user', targetId: userId, ip: meta.ip, metadata: { via: 'email_verification' } });
    const signUps = await this.prisma.emailVerification.findMany({ where: { userId, guestId: { not: null } }, select: { guestId: true }, distinct: ['guestId'] });
    for (const guestId of new Set([...signUps.map((s) => s.guestId), await this.guests.of(refreshToken)])) if (guestId) await this.guests.claim(guestId, userId);
    return this.issue(userId, user.role, meta);
  }

  /**
   * Starts an email change, or adds the first address of someone who signs in
   * with Telegram. Checks it is really them, then answers the same whether or
   * not the new address is free (so it can't probe for accounts): a pending
   * change is recorded either way, the old address (if any) is told with a
   * cancel link, and the new address gets either the confirmation link or,
   * if another account uses it, a notice that only that address's owner sees.
   */
  async requestEmailChange(userId: string, sessionId: string, newEmailRaw: string, password: string | undefined, meta: SessionMeta) {
    if (await hitLimit(this.redis, `email-change:${userId}`, 5, 3600)) throw tooManyRequests(3600);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: PREF_LANG });
    await this.reauth.assert(user, sessionId, password, () => new AppError(400, 'invalid_password', 'Your current password is not correct.'));
    const newEmail = newEmailRaw.trim().toLowerCase();
    if (newEmail === user.email) throw new AppError(400, 'same_email', 'That is already your email address.');

    const token = randomBytes(32).toString('base64url');
    const cancelToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 24 * 3600_000);
    await this.prisma.$transaction(async (tx) => {
      await tx.emailChange.updateMany({ where: { userId, closedAt: null }, data: { closedAt: new Date(), outcome: 'superseded' } });
      await tx.emailChange.create({ data: { userId, newEmail, tokenHash: sha256(token), cancelTokenHash: sha256(cancelToken), expiresAt } });
      await this.audit.log({ actorId: userId, action: 'auth.email_change_requested', targetType: 'user', targetId: userId, ip: meta.ip }, tx);
    });

    const inUse = await this.prisma.user.findUnique({ where: { email: newEmail }, select: { id: true, ...PREF_LANG } });
    const lang = langOf(user);
    const sends: Promise<unknown>[] = [];
    if (user.email) sends.push(this.mailer.send(accountMail(user.email, user.displayName, lang, AUTH_EMAILS.changeRequested(lang, maskEmail(newEmail)), `${env.APP_URL}/email-change/cancel?token=${cancelToken}`)));
    if (inUse) {
      if (!(await hitLimit(this.redis, `email-in-use:${newEmail}`, 3, 3600))) {
        sends.push(
          // Goes to another account's owner: their language, never the requester's.
          this.mailer.send(accountMail(newEmail, null, langOf(inUse), AUTH_EMAILS.addressInUse(langOf(inUse)), `${env.APP_URL}/login`)),
        );
      }
    } else {
      sends.push(
        this.mailer.send(accountMail(newEmail, user.displayName, lang, AUTH_EMAILS.confirmNewAddress(lang, user.username), `${env.APP_URL}/email-change/confirm?token=${token}`)),
      );
    }
    for (const r of await Promise.allSettled(sends)) if (r.status === 'rejected') logger.error({ err: r.reason }, 'email change mail failed');
    return { ok: true as const, pendingEmail: newEmail, expiresAt: expiresAt.toISOString() };
  }

  /** The new address confirms: switch the email, sign out everywhere, sign in here. */
  async confirmEmailChange(token: string, meta: SessionMeta): Promise<IssuedTokens> {
    const row = await this.prisma.emailChange.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: PREF_LANG } } });
    if (!row || row.closedAt || row.expiresAt < new Date() || row.user.deletedAt) {
      throw new AppError(400, 'invalid_token', 'This link has expired, was cancelled or was already used. Request the change again from Settings.');
    }
    const oldEmail = row.user.email;
    const undoToken = randomBytes(32).toString('base64url');
    let unavailable = false;
    try {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.emailChange.updateMany({ where: { id: row.id, closedAt: null }, data: { closedAt: new Date(), outcome: 'confirmed', ...(oldEmail ? { oldEmail, undoTokenHash: sha256(undoToken) } : {}) } });
        if (claimed.count !== 1) throw new AppError(400, 'invalid_token', 'This link was already used.');
        await tx.user.update({ where: { id: row.userId }, data: { email: row.newEmail, emailVerifiedAt: new Date() } });
        await this.closeOpenLinks(tx, row.userId);
        await tx.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
        await this.audit.log({ actorId: row.userId, action: 'auth.email_changed', targetType: 'user', targetId: row.userId, ip: meta.ip }, tx);
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      unavailable = true;
    }
    if (unavailable) {
      // Another account took the address after the request was made.
      await this.prisma.emailChange.update({ where: { id: row.id }, data: { closedAt: new Date(), outcome: 'unavailable' } });
      throw new AppError(409, 'email_unavailable', 'That email address is now used by another account, so your email was not changed.');
    }
    try {
      if (oldEmail) await this.mailer.send(accountMail(oldEmail, row.user.displayName, langOf(row.user), AUTH_EMAILS.changed(langOf(row.user), maskEmail(row.newEmail), UNDO_DAYS), `${env.APP_URL}/email-change/cancel?token=${undoToken}`));
    } catch (err) {
      logger.error({ err }, 'email changed notice failed');
    }
    return this.issue(row.userId, row.user.role, meta);
  }

  /** The old address stops a change (and, to be safe, signs out every device), or undoes one that was confirmed. */
  async cancelEmailChange(token: string, meta: SessionMeta): Promise<{ ok: true; undone: boolean }> {
    const row = await this.prisma.emailChange.findFirst({ where: { OR: [{ cancelTokenHash: sha256(token) }, { undoTokenHash: sha256(token) }] }, include: { user: { select: { deletedAt: true } } } });
    if (!row || row.user.deletedAt) throw new AppError(400, 'invalid_token', 'This cancel link is not valid.');
    if (row.outcome === 'undone') return { ok: true, undone: true };
    if (row.outcome === 'confirmed') {
      if (!row.oldEmail || Date.now() - row.closedAt!.getTime() > UNDO_DAYS * 86_400_000) {
        throw new AppError(409, 'already_changed', 'The change was confirmed too long ago to undo it here. Contact support if this was not you.');
      }
      await this.undoEmailChange({ ...row, oldEmail: row.oldEmail }, meta);
      return { ok: true, undone: true };
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.emailChange.updateMany({ where: { id: row.id, closedAt: null }, data: { closedAt: new Date(), outcome: 'cancelled' } });
      await tx.session.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ actorId: row.userId, action: 'auth.email_change_cancelled', targetType: 'user', targetId: row.userId, ip: meta.ip }, tx);
    });
    return { ok: true, undone: false };
  }

  /**
   * Somebody who knew the password moved the account to their own address. Its owner still reads
   * the old one: the account goes back there, and nothing the other person knew or connected
   * opens it any more. The owner chooses a new password with a link sent to the old address.
   */
  private async undoEmailChange(row: { id: string; userId: string; oldEmail: string; createdAt: Date }, meta: SessionMeta) {
    const { userId, oldEmail } = row;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailChange.updateMany({ where: { id: row.id, outcome: 'confirmed' }, data: { outcome: 'undone' } });
      if (claimed.count !== 1) return;
      const holder = await tx.user.findUnique({ where: { email: oldEmail }, select: { id: true, emailVerifiedAt: true } });
      if (holder && holder.id !== userId) {
        if (holder.emailVerifiedAt) throw new AppError(409, 'email_unavailable', 'That email address is now used by another account, so the change was not undone.');
        // A sign-up nobody confirmed, perhaps made to stand in the way: this link proves whose address it is.
        await tx.user.update({ where: { id: holder.id }, data: { email: null } });
      }
      await tx.user.update({ where: { id: userId }, data: { email: oldEmail, emailVerifiedAt: new Date(), passwordHash: null } });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.closeOpenLinks(tx, userId);
      // Changes made after this one can't be undone in turn: that would give the account back to them.
      await tx.emailChange.updateMany({ where: { userId, id: { not: row.id }, outcome: 'confirmed', createdAt: { gte: row.createdAt } }, data: { outcome: 'superseded' } });
      await tx.telegramAccount.deleteMany({ where: { userId, connectedAt: { gte: row.createdAt } } });
      await tx.secondStep.deleteMany({ where: { userId, createdAt: { gte: row.createdAt } } });
      await this.audit.log({ actorId: userId, action: 'auth.email_change_undone', targetType: 'user', targetId: userId, ip: meta.ip }, tx);
    });
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: PREF_LANG });
    if (user.email === oldEmail && !user.suspendedAt) await this.sendPasswordReset(user, meta);
  }

  /** The signed-in user withdraws their own pending change. */
  async withdrawEmailChange(userId: string) {
    await this.prisma.emailChange.updateMany({ where: { userId, closedAt: null }, data: { closedAt: new Date(), outcome: 'cancelled' } });
    return { ok: true as const };
  }

  /**
   * Starts a sign-up. The answer is the same whether or not the email already
   * has an account (no session is issued either way), so sign-up can't be used
   * to discover who is registered. The owner of the address gets the next step
   * by email: a confirmation link for a new or unconfirmed account, or a
   * "you already have an account" notice. Both paths hash a password and send
   * one email, so timing doesn't tell them apart either.
   */
  async register(input: Omit<RegisterInput, 'acceptTerms'> & { username: string }, meta: SessionMeta, refreshToken?: string): Promise<{ ok: true }> {
    if (meta.ip && (await hitLimit(this.redis, `register:${meta.ip}`, 10, 3600))) throw tooManyRequests(3600);
    // Usernames are public, so saying one is taken is fine; check it before looking
    // at the email so the answer can't depend on whether the email is registered.
    await this.assertNames(input);
    // The video they made before signing up, to bring along once the address is confirmed.
    const guestId = await this.guests.of(refreshToken);
    const passwordHash = await hashPassword(input.password);
    const signUp: SignUp = { username: input.username, displayName: input.displayName, passwordHash };
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      if (!existing.deletedAt && !existing.guest) {
        if (existing.emailVerifiedAt) await this.sendAlreadyRegistered(existing.id);
        else await this.sendVerification(existing.id, { next: input.next, guestId, signUp }).catch((err) => logger.error({ err }, 'could not send verification email'));
      }
      await this.audit.log({ actorId: existing.id, action: 'auth.register_existing_email', targetType: 'user', targetId: existing.id, ip: meta.ip });
      return { ok: true };
    }

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const u = await this.createAccount(tx, { email: input.email, username: input.username, displayName: input.displayName, passwordHash }, meta);
        await this.audit.log({ actorId: u.id, action: 'auth.register', targetType: 'user', targetId: u.id, ip: meta.ip }, tx);
        return u;
      });
      await this.sendVerification(user.id, { next: input.next, guestId, signUp }).catch((err) => logger.error({ err }, 'could not send verification email'));
      return { ok: true };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        if (JSON.stringify(err.meta ?? {}).includes('username')) throw conflict('That username is already taken.', 'username_taken');
        // Lost a race with another sign-up for the same email: answer as for an existing account.
        return { ok: true };
      }
      throw err;
    }
  }

  /** The rules for a public name, the same however someone signs up. */
  async assertNames(input: { username: string; displayName: string }) {
    if (RESERVED.has(input.username)) throw conflict('That username is reserved. Try another.', 'username_taken');
    await this.moderation.assertAllowed(`${input.username} ${input.displayName}`, { surface: 'profile' });
    if (await this.prisma.user.findUnique({ where: { username: input.username }, select: { id: true } })) throw conflict('That username is already taken.', 'username_taken');
  }

  /** A new fan's account, with the free plan and the usual settings. */
  async createAccount(tx: Tx, who: { email: string | null; username: string; displayName: string; passwordHash: string | null }, meta: SessionMeta) {
    const free = await tx.plan.findUnique({ where: { code: 'free' } });
    return tx.user.create({
      data: {
        ...who,
        preference: { create: { notifications: defaultNotificationSettings(), language: meta.language ?? 'en' } },
        creditAccount: { create: { balance: 0 } },
        ...(free ? { subscription: { create: { planId: free.id, status: 'ACTIVE' } } } : {}),
      },
    });
  }

  /** Tells the owner of an address that someone tried to sign up with it. */
  private async sendAlreadyRegistered(userId: string) {
    if (await hitLimit(this.redis, `already-registered:${userId}`, 3, 3600)) return;
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: PREF_LANG });
    try {
      // The owner's language, never the requester's.
      if (user.email) await this.mailer.send(accountMail(user.email, user.displayName, langOf(user), AUTH_EMAILS.alreadyRegistered(langOf(user), user.username), `${env.APP_URL}/login`));
    } catch (err) {
      logger.error({ err }, 'already-registered email failed');
    }
  }

  /** Public resend for people who can't sign in yet. Always succeeds from the caller's view. */
  async resendVerificationByEmail(email: string, meta: SessionMeta, next?: string) {
    if (await hitLimit(this.redis, `verify-resend-email:${email}`, 3, 3600)) return;
    if (meta.ip && (await hitLimit(this.redis, `verify-resend-ip:${meta.ip}`, 20, 3600))) return;
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.guest || user.deletedAt || user.suspendedAt || user.emailVerifiedAt) return;
    await this.sendVerification(user.id, { next }).catch((err) => logger.error({ err }, 'could not send verification email'));
  }

  async login(input: { email: string; password: string }, meta: SessionMeta, refreshToken?: string): Promise<IssuedTokens> {
    if (await hitLimit(this.redis, `login:${input.email}`, 8, 900)) throw tooManyRequests(900);
    if (meta.ip && (await hitLimit(this.redis, `login-ip:${meta.ip}`, 40, 900))) throw tooManyRequests(900);
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await verifyPassword(user?.passwordHash ?? null, input.password);
    if (!user || !ok || user.deletedAt) {
      await this.audit.log({ actorId: user?.id ?? null, action: 'auth.login_failed', metadata: { email: input.email }, ip: meta.ip });
      throw new AppError(401, 'invalid_credentials', 'That email and password combination does not match.');
    }
    if (user.suspendedAt) throw new AppError(403, 'suspended', 'This account is suspended. Contact support if you think this is a mistake.');
    // Only reachable with the right password, so it reveals nothing to a stranger.
    if (!user.emailVerifiedAt) throw new AppError(403, 'email_unverified', 'Confirm your email to sign in. Check your inbox for our link, or send a new one.');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'auth.login', targetType: 'user', targetId: user.id, ip: meta.ip });
    const guestId = await this.guests.of(refreshToken);
    if (guestId) await this.guests.claim(guestId, user.id);
    return this.issue(user.id, user.role, meta);
  }

  /** Rotates the refresh token. Reuse of a rotated token revokes the whole family. */
  async refresh(refreshToken: string | undefined, meta: SessionMeta): Promise<IssuedTokens> {
    if (!refreshToken) throw unauthorized();
    const hash = hashRefreshToken(refreshToken);
    const session = await this.prisma.session.findUnique({ where: { refreshTokenHash: hash }, include: { user: true } });
    if (!session) throw unauthorized();
    if (session.revokedAt) {
      await this.prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ actorId: session.userId, action: 'auth.refresh_reuse_detected', targetType: 'session', targetId: session.id, ip: meta.ip });
      throw unauthorized('Your session ended for security reasons. Please sign in again.');
    }
    if (session.expiresAt < new Date() || session.user.deletedAt || session.user.suspendedAt) throw unauthorized();

    const token = newRefreshToken();
    const next = await this.prisma.$transaction(async (tx) => {
      // Conditional update makes concurrent refreshes race-safe: only one wins.
      const claimed = await tx.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (claimed.count !== 1) throw unauthorized();
      const { secondStepAt } = await tx.session.findUniqueOrThrow({ where: { id: session.id }, select: { secondStepAt: true } });
      const created = await tx.session.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          secondStepAt,
          refreshTokenHash: hashRefreshToken(token),
          ip: meta.ip,
          userAgent: meta.userAgent?.slice(0, 300),
          expiresAt: new Date(Date.now() + REFRESH_TTL_SEC * 1000),
        },
      });
      await tx.session.update({ where: { id: session.id }, data: { replacedById: created.id } });
      return created;
    });
    const accessToken = await signAccessToken({ sub: session.userId, role: session.user.role, sid: next.id });
    return { accessToken, refreshToken: token, userId: session.userId };
  }

  async logout(refreshToken: string | undefined) {
    if (!refreshToken) return;
    await this.prisma.session.updateMany({ where: { refreshTokenHash: hashRefreshToken(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async logoutAll(userId: string) {
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, meta: SessionMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new AppError(400, 'invalid_password', 'Your current password is not correct.');
    }
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await this.closeOpenLinks(tx, userId);
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.audit.log({ actorId: userId, action: 'auth.password_changed', targetType: 'user', targetId: userId, ip: meta.ip });
    return this.issue(userId, user.role, meta);
  }

  /** Signs someone in on this device. Only after they have proved who they are. */
  async issue(userId: string, role: Prisma.UserGetPayload<object>['role'], meta: SessionMeta): Promise<IssuedTokens> {
    const refreshToken = newRefreshToken();
    const session = await this.prisma.session.create({
      data: {
        userId,
        familyId: randomUUID(),
        refreshTokenHash: hashRefreshToken(refreshToken),
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 300),
        expiresAt: new Date(Date.now() + REFRESH_TTL_SEC * 1000),
      },
    });
    const accessToken = await signAccessToken({ sub: userId, role, sid: session.id });
    return { accessToken, refreshToken, userId };
  }
}

export function defaultNotificationSettings() {
  return { comments: true, reactions: true, follows: true, challenges: true, renders: true, matchReminders: true, replies: true, predictions: true, email: false };
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

/** a•••@gmail.com — enough for the owner to recognise, not enough to harvest. */
export function maskEmail(email: string) {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
}
