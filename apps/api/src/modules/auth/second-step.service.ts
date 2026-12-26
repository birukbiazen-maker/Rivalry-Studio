import { Injectable } from '@nestjs/common';
import { appLanguage, BACKUP_CODES, SECOND_STEP_HOURS, type SecondStepDto, type SecondStepSetupDto } from '@sceneai/shared';
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { env } from '../../config/env';
import { AuditService } from '../../common/audit.service';
import { AppError, conflict, forbidden, tooManyRequests } from '../../common/errors';
import { logger } from '../../common/logger';
import { PrismaService } from '../../common/prisma.service';
import { hitLimit } from '../../common/rate-limit';
import { RedisService } from '../../common/redis.service';
import { Prisma, type SecondStep, type User } from '../../generated/prisma/client';
import { AUTH_EMAILS, type Lang } from '../mail/auth-emails';
import { Mailer } from '../mail/mailer';
import { transactional } from '../mail/templates';
import type { AuthUser } from './auth.decorators';
import type { SessionMeta } from './auth.service';
import { ReauthService } from './reauth.service';
import { base32, newTotpKey, otpauthUri, periodOf } from './totp';

export const SECOND_STEP_MS = SECOND_STEP_HOURS * 3600_000;
const SETUP_SEC = 15 * 60;
/** No letters or digits that look alike. */
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

const derive = (use: string) => Buffer.from(hkdfSync('sha256', env.JWT_REFRESH_SECRET, '', `sceneai:second-step:${use}`, 32));
const sealKey = derive('key');
const codeKey = derive('backup-code');

/** Encrypted for one account: a sealed key copied to another account's row can't be opened. */
export function seal(key: Buffer, userId: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', sealKey, iv).setAAD(Buffer.from(userId));
  return Buffer.concat([iv, c.update(key), c.final(), c.getAuthTag()]).toString('base64');
}

export function unseal(sealed: string, userId: string): Buffer {
  const all = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', sealKey, all.subarray(0, 12)).setAAD(Buffer.from(userId));
  d.setAuthTag(all.subarray(-16));
  return Buffer.concat([d.update(all.subarray(12, -16)), d.final()]);
}

const hashCode = (code: string, userId: string) => createHmac('sha256', codeKey).update(`${userId}:${code}`).digest('hex');
const newCodes = () => Array.from({ length: BACKUP_CODES }, () => Array.from({ length: 10 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join(''));
/** Easier to copy by hand in two halves. */
const shown = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;

interface Pending {
  key: string;
  /** The sealed key this one takes the place of; null for a first setup. */
  replaces: string | null;
}

type Staff = User & { secondStep: SecondStep | null; preference: { language: string } | null };

/**
 * The second sign-in step of admins and moderators: a code from an app on their phone. Being
 * signed in is not enough for staff tools; AuthGuard treats someone on the team as an ordinary
 * fan until this browser has given a code, and again SECOND_STEP_HOURS later. That one gate
 * covers every way of signing in, and a stolen password or cookie alone opens nothing.
 */
@Injectable()
export class SecondStepService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly reauth: ReauthService,
    private readonly mailer: Mailer,
  ) {}

  async status(user: AuthUser): Promise<SecondStepDto> {
    const [who, session] = await Promise.all([this.staff(user.id), this.prisma.session.findUniqueOrThrow({ where: { id: user.sessionId } })]);
    const until = session.secondStepAt ? new Date(session.secondStepAt.getTime() + SECOND_STEP_MS) : null;
    return {
      on: !!who.secondStep,
      since: who.secondStep?.createdAt.toISOString() ?? null,
      openUntil: until && until > new Date() ? until.toISOString() : null,
      backupCodesLeft: who.secondStep?.backupCodes.length ?? 0,
    };
  }

  /** A key for their app. Nothing changes until a code from the app comes back (`confirm`). */
  async setup(user: AuthUser, input: { password?: string; code?: string }, meta: SessionMeta): Promise<SecondStepSetupDto> {
    const who = await this.staff(user.id);
    await this.reauth.assert(who, user.sessionId, input.password, () => new AppError(400, 'invalid_password', 'Your current password is not correct.'));
    // A new phone takes over from the old one: only for whoever still has a code, or a backup code.
    if (who.secondStep) await this.check(who, input.code ?? '', meta);
    const key = newTotpKey();
    const pending: Pending = { key: seal(key, who.id), replaces: who.secondStep?.key ?? null };
    await this.redis.client.set(await this.setupKey(user), JSON.stringify(pending), 'EX', SETUP_SEC);
    return { key: base32(key), uri: otpauthUri(key, who.username) };
  }

  /** The app shows the right code: from now on it is asked for. Answers with the backup codes, shown this once. */
  async confirm(user: AuthUser, code: string, meta: SessionMeta): Promise<{ backupCodes: string[] }> {
    const who = await this.staff(user.id);
    const kept = await this.redis.client.get(await this.setupKey(user));
    if (!kept) throw new AppError(410, 'setup_expired', 'That took a little too long. Start again.');
    const pending = JSON.parse(kept) as Pending;
    await this.limit(who, meta);
    const period = periodOf(unseal(pending.key, who.id), code);
    if (period === null) throw wrongCode();
    const codes = newCodes();
    const data = { key: pending.key, lastPeriod: period, backupCodes: codes.map((c) => hashCode(c, who.id)), createdAt: new Date() };
    const familyId = await this.family(user);
    try {
      await this.prisma.$transaction(async (tx) => {
        // Whoever began before somebody else finished can't take over what is there now.
        if (pending.replaces) {
          const { count } = await tx.secondStep.updateMany({ where: { userId: who.id, key: pending.replaces }, data });
          if (!count) throw alreadyOn();
        } else await tx.secondStep.create({ data: { userId: who.id, ...data } });
        // Every other browser has to give a code of the new app.
        await tx.session.updateMany({ where: { userId: who.id }, data: { secondStepAt: null } });
        await tx.session.updateMany({ where: { userId: who.id, familyId }, data: { secondStepAt: new Date() } });
        await this.audit.log({ actorId: who.id, action: pending.replaces ? 'auth.second_step_moved' : 'auth.second_step_on', targetType: 'user', targetId: who.id, ip: meta.ip }, tx);
      });
    } catch (err) {
      throw err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' ? alreadyOn() : err;
    }
    await this.redis.client.del(await this.setupKey(user));
    await this.tell(who, AUTH_EMAILS.secondStepOn(langOf(who), !!pending.replaces));
    return { backupCodes: codes.map(shown) };
  }

  /** Opens staff tools in this browser. */
  async open(user: AuthUser, code: string, meta: SessionMeta) {
    const who = await this.staff(user.id);
    if (!who.secondStep) throw setupFirst();
    const how = await this.check(who, code, meta);
    await this.prisma.session.updateMany({ where: { userId: who.id, familyId: await this.family(user) }, data: { secondStepAt: new Date() } });
    await this.audit.log({ actorId: who.id, action: 'auth.second_step_passed', targetType: 'user', targetId: who.id, ip: meta.ip, metadata: { with: how } });
    return this.status(user);
  }

  /** Ten new codes; the old ones stop working. */
  async renewBackupCodes(user: AuthUser, code: string, meta: SessionMeta): Promise<{ backupCodes: string[] }> {
    const who = await this.staff(user.id);
    if (!who.secondStep) throw setupFirst();
    await this.check(who, code, meta);
    const codes = newCodes();
    await this.prisma.secondStep.update({ where: { userId: who.id }, data: { backupCodes: codes.map((c) => hashCode(c, who.id)) } });
    await this.audit.log({ actorId: who.id, action: 'auth.second_step_new_backup_codes', targetType: 'user', targetId: who.id, ip: meta.ip });
    return { backupCodes: codes.map(shown) };
  }

  /* ------------------------------------------------------------- checks */

  /** Accepts a code from the app, or a backup code. Each works once. */
  private async check(who: Staff, code: string, meta: SessionMeta): Promise<'app' | 'backup code'> {
    await this.limit(who, meta);
    const mine = who.secondStep!;
    const period = periodOf(this.keyOf(mine), code);
    if (period !== null) {
      // In one statement, so the same code sent twice at once is accepted once.
      const { count } = await this.prisma.secondStep.updateMany({ where: { userId: who.id, key: mine.key, lastPeriod: { lt: period } }, data: { lastPeriod: period } });
      if (!count) throw new AppError(400, 'code_used', 'That code has been used already. Wait for the next one (up to 30 seconds).');
      return 'app';
    }
    const hash = hashCode(code, who.id);
    const used = await this.prisma.$executeRaw`UPDATE "second_steps" SET "backupCodes" = array_remove("backupCodes", ${hash}) WHERE "userId" = ${who.id} AND ${hash} = ANY("backupCodes")`;
    if (used) {
      const { backupCodes } = await this.prisma.secondStep.findUniqueOrThrow({ where: { userId: who.id } });
      await this.tell(who, AUTH_EMAILS.backupCodeUsed(langOf(who), backupCodes.length));
      return 'backup code';
    }
    await this.audit.log({ actorId: who.id, action: 'auth.second_step_failed', targetType: 'user', targetId: who.id, ip: meta.ip });
    throw wrongCode();
  }

  /** Six digits could be guessed with enough tries. Whoever gets here has signed in, so they know the password: the owner is told. */
  private async limit(who: Staff, meta: SessionMeta) {
    const quarter = await hitLimit(this.redis, `second-step:${who.id}`, 8, 900);
    const day = await hitLimit(this.redis, `second-step-day:${who.id}`, 40, 86_400);
    if (!quarter && !day) return;
    if (await this.redis.client.set(`second-step:told:${who.id}`, '1', 'EX', 86_400, 'NX')) {
      await this.audit.log({ actorId: who.id, action: 'auth.second_step_locked', targetType: 'user', targetId: who.id, ip: meta.ip });
      await this.tell(who, AUTH_EMAILS.secondStepGuessing(langOf(who)));
    }
    throw tooManyRequests(day ? 86_400 : 900);
  }

  private keyOf(row: SecondStep): Buffer {
    try {
      return unseal(row.key, row.userId);
    } catch (err) {
      logger.error({ err, userId: row.userId }, 'second step key cannot be read: was JWT_REFRESH_SECRET changed?');
      throw conflict("This site's keys have changed, so codes can't be checked. Whoever runs the server can reset your second step: ./sceneai second-step-reset", 'second_step_unreadable');
    }
  }

  private async staff(userId: string): Promise<Staff> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { secondStep: true, preference: { select: { language: true } } } });
    if (user.role === 'USER') throw forbidden();
    return user;
  }

  /** The sign-in of this browser: it keeps its family when its tokens are renewed. */
  private async family(user: AuthUser): Promise<string> {
    return (await this.prisma.session.findUniqueOrThrow({ where: { id: user.sessionId }, select: { familyId: true } })).familyId;
  }

  private async setupKey(user: AuthUser) {
    return `second-step:setup:${user.id}:${await this.family(user)}`;
  }

  private async tell(who: Staff, mail: { subject: string; lines: string[]; action?: string }) {
    if (!who.email) return;
    await this.mailer
      .send(transactional({ to: who.email, subject: mail.subject, name: who.displayName, lines: mail.lines, lang: langOf(who), ...(mail.action ? { action: { label: mail.action, url: `${env.APP_URL}/forgot-password` } } : {}) }))
      .catch((err) => logger.error({ err }, 'second step notice failed'));
  }
}

const langOf = (u: { preference: { language: string } | null }): Lang => appLanguage(u.preference?.language ?? 'en');
const wrongCode = () => new AppError(400, 'wrong_code', 'That code is not right. Use the one your app shows now; if it keeps failing, let your phone set its time automatically.');
const alreadyOn = () => conflict('Your second step was set up somewhere else in the meantime. Reload the page.', 'second_step_on');
const setupFirst = () => new AppError(403, 'second_step_setup', 'Set up your second step first.');
