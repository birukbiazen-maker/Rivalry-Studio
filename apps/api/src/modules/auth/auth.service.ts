import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { LoginInput, RegisterInput } from '@rivalry/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, conflict, tooManyRequests, unauthorized } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { hitLimit } from '../../common/rate-limit';
import { RedisService } from '../../common/redis.service';
import { Prisma } from '../../generated/prisma/client';
import { ModerationService } from '../moderation/moderation.service';
import { hashPassword, verifyPassword } from './password';
import { hashRefreshToken, newRefreshToken, REFRESH_TTL_SEC, signAccessToken } from './tokens';

export interface SessionMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  userId: string;
}

const RESERVED = new Set(['admin', 'rivalry', 'support', 'moderator', 'official', 'help', 'api', 'system', 'me', 'settings']);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly moderation: ModerationService,
  ) {}

  async register(input: Omit<RegisterInput, 'acceptTerms'> & { username: string }, meta: SessionMeta): Promise<IssuedTokens> {
    if (meta.ip && (await hitLimit(this.redis, `register:${meta.ip}`, 10, 3600))) throw tooManyRequests(3600);
    if (RESERVED.has(input.username)) throw conflict('That username is reserved. Try another.', 'username_taken');
    await this.moderation.assertAllowed(`${input.username} ${input.displayName}`, { surface: 'profile' });

    const passwordHash = await hashPassword(input.password);
    const free = await this.prisma.plan.findUnique({ where: { code: 'free' } });
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            email: input.email,
            username: input.username,
            displayName: input.displayName,
            passwordHash,
            preference: { create: { notifications: defaultNotificationSettings() } },
            creditAccount: { create: { balance: 0 } },
            ...(free ? { subscription: { create: { planId: free.id, status: 'ACTIVE' } } } : {}),
          },
        });
        await this.audit.log({ actorId: u.id, action: 'auth.register', targetType: 'user', targetId: u.id, ip: meta.ip }, tx);
        return u;
      });
      return this.issue(user.id, user.role, meta);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const target = String((err.meta as { target?: unknown })?.target ?? '') + JSON.stringify(err.meta ?? {});
        if (target.includes('username')) throw conflict('That username is already taken.', 'username_taken');
        throw conflict('An account with that email already exists. Try signing in.', 'email_taken');
      }
      throw err;
    }
  }

  async login(input: { email: string; password: string }, meta: SessionMeta): Promise<IssuedTokens> {
    if (await hitLimit(this.redis, `login:${input.email}`, 8, 900)) throw tooManyRequests(900);
    if (meta.ip && (await hitLimit(this.redis, `login-ip:${meta.ip}`, 40, 900))) throw tooManyRequests(900);
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = await verifyPassword(user?.passwordHash ?? null, input.password);
    if (!user || !ok || user.deletedAt) {
      await this.audit.log({ actorId: user?.id ?? null, action: 'auth.login_failed', metadata: { email: input.email }, ip: meta.ip });
      throw new AppError(401, 'invalid_credentials', 'That email and password combination does not match.');
    }
    if (user.suspendedAt) throw new AppError(403, 'suspended', 'This account is suspended. Contact support if you think this is a mistake.');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'auth.login', targetType: 'user', targetId: user.id, ip: meta.ip });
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
      const created = await tx.session.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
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
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword) } });
    await this.logoutAll(userId);
    await this.audit.log({ actorId: userId, action: 'auth.password_changed', targetType: 'user', targetId: userId, ip: meta.ip });
    return this.issue(userId, user.role, meta);
  }

  private async issue(userId: string, role: Prisma.UserGetPayload<object>['role'], meta: SessionMeta): Promise<IssuedTokens> {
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
  return { comments: true, reactions: true, follows: true, challenges: true, renders: true, matchReminders: true, email: false };
}
