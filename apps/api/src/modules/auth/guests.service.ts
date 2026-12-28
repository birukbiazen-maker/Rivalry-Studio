import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GUEST_CREDITS, GUEST_KEEP_DAYS } from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, signupRequired } from '../../common/errors';
import { logger } from '../../common/logger';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { hitLimit } from '../../common/rate-limit';
import { RedisService } from '../../common/redis.service';
import { env } from '../../config/env';
import { CreditsService } from '../billing/credits.service';
import { GamificationService } from '../gamification/gamification.service';
import { MediaService } from '../media/media.service';
import { hashRefreshToken } from './tokens';

const DAY = 86_400_000;
/** Pictures and recordings a guest may add to their one video. */
const GUEST_UPLOADS = 12;
const SWEEP = 50;

/**
 * Visitors who make a video before signing up. A guest is a user row with no way to sign
 * in, which owns the one video and pays for it with its own few credits, so ownership,
 * limits and refunds work as they do for everyone. Routes are closed to guests unless
 * marked @AllowGuest (see AuthGuard); publishing and downloading are not.
 */
@Injectable()
export class GuestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly credits: CreditsService,
    private readonly media: MediaService,
    private readonly gamification: GamificationService,
  ) {}

  /** A new guest, while the day's allowance lasts (per network address, then for everyone). */
  async create(opts: { ip: string | null; language: 'en' | 'am' }) {
    const full =
      env.GUEST_VIDEOS_PER_DAY === 0 ||
      (!!opts.ip && (await hitLimit(this.redis, `guest-ip:${opts.ip}`, env.GUEST_VIDEOS_PER_IP_PER_DAY, 86_400))) ||
      (await hitLimit(this.redis, 'guests', env.GUEST_VIDEOS_PER_DAY, 86_400));
    if (full) throw new AppError(429, 'guest_limit', "Making a video without an account isn't available right now. Sign up free to make yours.");
    const key = randomUUID().replaceAll('-', '');
    return this.prisma.$transaction(async (tx) => {
      const guest = await tx.user.create({
        data: {
          guest: true,
          // Unique by construction, and longer than any username someone could register.
          email: `guest+${key}@guest.invalid`,
          username: `guest_${key}`,
          displayName: 'Guest',
          preference: { create: { language: opts.language } },
          creditAccount: { create: { balance: 0 } },
        },
      });
      await this.credits.apply({ userId: guest.id, amount: GUEST_CREDITS, kind: 'PLAN_GRANT', description: 'One free video without an account', idempotencyKey: `guest:${guest.id}` }, tx);
      await this.audit.log({ actorId: guest.id, action: 'guest.created', targetType: 'user', targetId: guest.id, ip: opts.ip }, tx);
      return guest;
    });
  }

  /** The guest using this browser, from its refresh cookie. */
  async of(refreshToken: string | undefined): Promise<string | null> {
    const user = await this.user(refreshToken);
    return user?.guest ? user.id : null;
  }

  /** Whether someone with an account is signed in on this browser. */
  async signedIn(refreshToken: string | undefined): Promise<boolean> {
    const user = await this.user(refreshToken);
    return !!user && !user.guest;
  }

  private async user(refreshToken: string | undefined) {
    if (!refreshToken) return null;
    const s = await this.prisma.session.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      select: { revokedAt: true, expiresAt: true, user: { select: { id: true, guest: true, deletedAt: true } } },
    });
    return s && !s.revokedAt && s.expiresAt > new Date() && !s.user.deletedAt ? s.user : null;
  }

  /** Storage is not free for the taking: a guest's video has room for a few of their own files. */
  async assertUpload(user: { id: string; guest: boolean }) {
    if (!user.guest) return;
    const count = await this.prisma.mediaAsset.count({ where: { ownerId: user.id, source: 'UPLOAD' } });
    if (count >= GUEST_UPLOADS) throw signupRequired();
  }

  /**
   * Moves a guest's video to the account they signed up for or logged in to, and ends the
   * guest. Safe to repeat, and while the video is still being made (see ownerNow). Never
   * fails the sign-in it is part of.
   */
  async claim(guestId: string, userId: string): Promise<boolean> {
    try {
      const claimed = await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const { count } = await tx.user.updateMany({ where: { id: guestId, guest: true, deletedAt: null, claimedById: null }, data: { claimedById: userId, deletedAt: now } });
        if (count !== 1) return false;
        await this.move(tx, guestId, userId);
        await tx.session.updateMany({ where: { userId: guestId, revokedAt: null }, data: { revokedAt: now } });
        await this.audit.log({ actorId: userId, action: 'guest.claimed', targetType: 'user', targetId: guestId }, tx);
        return true;
      });
      if (!claimed) return false;
      const made = await this.prisma.renderJob.findFirst({ where: { userId, status: 'SUCCEEDED' }, select: { projectId: true } });
      if (made) await this.gamification.awardBadge(userId, 'director', made.projectId);
      return true;
    } catch (err) {
      logger.error({ err, guestId, userId }, 'could not move a guest video to the account');
      return false;
    }
  }

  private async move(tx: Tx, guestId: string, userId: string) {
    await tx.contentProject.updateMany({ where: { ownerId: guestId }, data: { ownerId: userId } });
    await tx.mediaAsset.updateMany({ where: { ownerId: guestId }, data: { ownerId: userId } });
    // Request keys are unique per person: the guest's can't clash with the account's own.
    const prefix = `${guestId}:`;
    await tx.$executeRaw`UPDATE generation_jobs SET "userId" = ${userId}, "idempotencyKey" = ${prefix}::text || "idempotencyKey" WHERE "userId" = ${guestId}`;
    await tx.$executeRaw`UPDATE render_jobs SET "userId" = ${userId}, "idempotencyKey" = ${prefix}::text || "idempotencyKey" WHERE "userId" = ${guestId}`;
  }

  /**
   * Run by the worker: hands over anything finished in the very moment of a claim, and
   * deletes videos nobody signed up for. Those with a confirmation email on its way, or
   * still being made, wait for a later run.
   */
  async sweep(now = new Date()) {
    const late = await this.prisma.user.findMany({
      where: {
        guest: true,
        claimedById: { not: null },
        deletedAt: { gte: new Date(now.getTime() - 2 * DAY) },
        OR: [{ projects: { some: {} } }, { assets: { some: {} } }, { generations: { some: {} } }, { renders: { some: {} } }],
      },
      select: { id: true, claimedById: true },
      take: SWEEP,
    });
    for (const g of late) await this.prisma.$transaction((tx) => this.move(tx, g.id, g.claimedById!));

    const cutoff = new Date(now.getTime() - GUEST_KEEP_DAYS * DAY);
    const old = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT u.id FROM users u
      WHERE u.guest AND u."deletedAt" IS NULL AND u."createdAt" < ${cutoff}
        AND NOT EXISTS (SELECT 1 FROM email_verifications v WHERE v."guestId" = u.id AND v."usedAt" IS NULL AND v."expiresAt" > ${now})
        AND NOT EXISTS (SELECT 1 FROM generation_jobs j WHERE j."userId" = u.id AND j.status IN ('QUEUED', 'RUNNING', 'CANCEL_REQUESTED'))
        AND NOT EXISTS (SELECT 1 FROM render_jobs r WHERE r."userId" = u.id AND r.status IN ('QUEUED', 'RUNNING', 'CANCEL_REQUESTED'))
      ORDER BY u."createdAt" LIMIT ${SWEEP}`;
    let expired = 0;
    for (const { id } of old) if (await this.expire(id, now)) expired++;
    if (late.length || expired) logger.info({ handedOver: late.length, expired }, 'guest videos swept');
    return { handedOver: late.length, expired };
  }

  /** Deletes a guest's video, files and sessions. The row stays: the credit ledger refers to it. */
  private async expire(guestId: string, now: Date): Promise<boolean> {
    const files = await this.prisma.$transaction(async (tx) => {
      // The same condition a claim needs: only one of them gets the guest.
      const { count } = await tx.user.updateMany({ where: { id: guestId, guest: true, deletedAt: null, claimedById: null }, data: { deletedAt: now } });
      if (count !== 1) return null;
      const assets = await tx.mediaAsset.findMany({ where: { ownerId: guestId }, select: { storageKey: true } });
      await tx.contentProject.deleteMany({ where: { ownerId: guestId } });
      await tx.mediaAsset.deleteMany({ where: { ownerId: guestId } });
      await tx.session.deleteMany({ where: { userId: guestId } });
      return assets.map((a) => a.storageKey);
    });
    if (!files) return false;
    for (const r of await Promise.allSettled(files.map((f) => this.media.storage.delete(f)))) if (r.status === 'rejected') logger.warn({ err: r.reason, guestId }, 'guest file not deleted');
    return true;
  }
}
