import { Injectable } from '@nestjs/common';
import { BADGES } from '../gamification/gamification.service';
import { AuditService } from '../../common/audit.service';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { dayKey } from '../../common/time';
import type { Prisma, Role } from '../../generated/prisma/client';
import { CreditsService } from '../billing/credits.service';
import { toPlanDto } from '../billing/plans.service';
import { FootballService } from '../football/football.service';
import { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import { env } from '../../config/env';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly credits: CreditsService,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
    private readonly football: FootballService,
    private readonly audit: AuditService,
  ) {}

  async stats() {
    const since = new Date(Date.now() - 86400000);
    const week = new Date(Date.now() - 7 * 86400000);
    const [users, active, newUsers, guests, guestsJoined, posts, gens, genFailed, renders, renderFailed, aiCost, credits, payments, openReports, syncs] = await Promise.all([
      this.prisma.user.count({ where: { deletedAt: null, guest: false } }),
      this.prisma.user.count({ where: { lastSeenAt: { gte: since } } }),
      this.prisma.user.count({ where: { createdAt: { gte: week }, guest: false } }),
      this.prisma.user.count({ where: { guest: true, createdAt: { gte: week } } }),
      this.prisma.user.count({ where: { guest: true, createdAt: { gte: week }, claimedById: { not: null } } }),
      this.prisma.post.count({ where: { createdAt: { gte: since }, deletedAt: null } }),
      this.prisma.generationJob.count({ where: { createdAt: { gte: since } } }),
      this.prisma.generationJob.count({ where: { createdAt: { gte: since }, status: 'FAILED' } }),
      this.prisma.renderJob.count({ where: { createdAt: { gte: since } } }),
      this.prisma.renderJob.count({ where: { createdAt: { gte: since }, status: 'FAILED' } }),
      this.prisma.generationJob.aggregate({ where: { createdAt: { gte: since } }, _sum: { costMicrosUsd: true } }),
      this.prisma.creditLedger.aggregate({ where: { createdAt: { gte: since }, kind: 'CHARGE' }, _sum: { amount: true } }),
      this.prisma.paymentTransaction.groupBy({ by: ['currency'], where: { status: 'SUCCEEDED', createdAt: { gte: new Date(Date.now() - 30 * 86400000) } }, _sum: { amountCents: true }, _count: true }),
      this.prisma.moderationReport.count({ where: { status: 'OPEN' } }),
      this.prisma.providerSync.findMany({ orderBy: { lastAttemptAt: 'desc' }, take: 10 }),
    ]);
    return {
      users: { total: users, active24h: active, new7d: newUsers, guests7d: guests, guestsJoined7d: guestsJoined },
      content: { posts24h: posts },
      ai: {
        generations24h: gens,
        generationFailures24h: gens ? genFailed : 0,
        renders24h: renders,
        renderFailures24h: renderFailed,
        costUsd24h: (aiCost._sum.costMicrosUsd ?? 0) / 1_000_000,
        creditsSpent24h: -(credits._sum.amount ?? 0),
      },
      revenue30d: payments.map((p) => ({ currency: p.currency, amountCents: p._sum.amountCents ?? 0, count: p._count })),
      moderation: { openReports },
      providers: {
        text: env.AI_TEXT_PROVIDER,
        image: env.AI_IMAGE_PROVIDER,
        speech: env.AI_SPEECH_PROVIDER,
        moderation: env.AI_MODERATION_PROVIDER,
        football: this.football.provider.label,
        storage: env.STORAGE_DRIVER,
        chapa: !!env.CHAPA_SECRET_KEY,
        stripe: !!env.STRIPE_SECRET_KEY,
        footballSyncs: syncs.map((s) => ({ key: s.key, status: s.status, message: s.message, lastAttemptAt: s.lastAttemptAt, lastSuccessAt: s.lastSuccessAt })),
      },
      day: dayKey(),
    };
  }

  async users(q: string | undefined, cursor?: string) {
    const where: Prisma.UserWhereInput = { deletedAt: null, guest: false };
    if (q) where.OR = [{ username: { contains: q.toLowerCase() } }, { email: { contains: q.toLowerCase() } }, { displayName: { contains: q, mode: 'insensitive' } }];
    const rows = await this.prisma.user.findMany({
      where,
      include: { ...userSummaryInclude, creditAccount: true, subscription: { include: { plan: true } }, _count: { select: { posts: true, reportsAgainst: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 26,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const items = await Promise.all(
      rows.slice(0, 25).map(async (u) => ({
        ...(await userSummary(u, this.media)),
        email: u.email,
        role: u.role,
        suspended: !!u.suspendedAt,
        createdAt: u.createdAt.toISOString(),
        lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
        credits: u.creditAccount?.balance ?? 0,
        plan: u.subscription?.plan.name ?? 'Free',
        posts: u._count.posts,
        reports: u._count.reportsAgainst,
      })),
    );
    return { items, nextCursor: rows.length > 25 ? rows[24]!.id : null };
  }

  async updateUser(actorId: string, userId: string, input: { role?: Role; suspended?: boolean }) {
    if (actorId === userId && (input.role || input.suspended)) throw badRequest("You can't change your own role or suspend yourself.");
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw notFound('That user');
    if (user.role === 'ADMIN' && input.role && input.role !== 'ADMIN') {
      const admins = await this.prisma.user.count({ where: { role: 'ADMIN', deletedAt: null } });
      if (admins <= 1) throw conflict('At least one admin must remain.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { role: input.role, ...(input.suspended === undefined ? {} : { suspendedAt: input.suspended ? new Date() : null }) },
      });
      if (input.suspended) await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      // Off the team: no staff tools to open any more. Back on it, they set up a second step anew.
      if (input.role === 'USER') {
        await tx.secondStep.deleteMany({ where: { userId } });
        await tx.session.updateMany({ where: { userId }, data: { secondStepAt: null } });
      }
      await this.audit.log({ actorId, action: 'admin.user_updated', targetType: 'user', targetId: userId, metadata: input }, tx);
    });
    return { ok: true };
  }

  async grantCredits(actorId: string, input: { userId: string; amount: number; reason: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user) throw notFound('That user');
    const entry = await this.credits.apply({
      userId: input.userId,
      amount: input.amount,
      kind: 'ADMIN_ADJUSTMENT',
      description: input.reason,
      idempotencyKey: `admin:${actorId}:${crypto.randomUUID()}`,
      createdById: actorId,
    });
    await this.audit.log({ actorId, action: 'admin.credits_adjusted', targetType: 'user', targetId: input.userId, metadata: { amount: input.amount, reason: input.reason } });
    if (input.amount > 0) await this.notifications.create({ userId: input.userId, type: 'billing', message: { key: 'credits_added', amount: input.amount, reason: input.reason }, href: '/billing' });
    return { balance: entry.balanceAfter };
  }

  async reports(status = 'OPEN') {
    const rows = await this.prisma.moderationReport.findMany({
      where: { status },
      include: {
        reporter: { include: userSummaryInclude },
        targetUser: { include: userSummaryInclude },
        post: { include: { project: { include: { thumbnail: true } } } },
        comment: true,
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason,
        details: r.details,
        source: r.source,
        status: r.status,
        resolution: r.resolution,
        createdAt: r.createdAt.toISOString(),
        reporter: r.reporter ? await userSummary(r.reporter, this.media) : null,
        targetUser: r.targetUser ? await userSummary(r.targetUser, this.media) : null,
        content: r.post
          ? { kind: 'post', text: r.post.body, status: r.post.status, thumbnail: await this.media.ref(r.post.project?.thumbnail ?? null) }
          : r.comment
            ? { kind: 'comment', text: r.comment.body, status: r.comment.status, thumbnail: null }
            : null,
      })),
    );
  }

  async resolveReport(actor: { id: string; role: Role }, reportId: string, action: 'dismiss' | 'remove_content' | 'suspend_user', note?: string) {
    const r = await this.prisma.moderationReport.findUnique({ where: { id: reportId }, include: { targetUser: { select: { role: true } } } });
    if (!r) throw notFound('That report');
    if (r.status !== 'OPEN') throw conflict('This report has already been handled.');
    // Nobody judges themselves, except an admin about their own posts (there may be only one);
    // and a moderator can't put an admin or another moderator out.
    if (r.targetUserId === actor.id && (action === 'suspend_user' || actor.role !== 'ADMIN')) throw forbidden('This report is about you. Someone else on the team has to handle it.');
    if (action === 'suspend_user' && r.targetUser && r.targetUser.role !== 'USER' && actor.role !== 'ADMIN') throw forbidden('Only an admin can suspend someone on the team.');
    const actorId = actor.id;
    await this.prisma.$transaction(async (tx) => {
      const resolution = `${action}${note ? `: ${note}` : ''}`;
      const status = action === 'dismiss' ? 'DISMISSED' : 'ACTIONED';
      // Resolve every open report about the same target together.
      await tx.moderationReport.updateMany({ where: { targetType: r.targetType, targetId: r.targetId, status: 'OPEN' }, data: { status, resolution, resolvedById: actorId, resolvedAt: new Date() } });
      if (action === 'dismiss' && r.postId) await tx.post.updateMany({ where: { id: r.postId, status: 'HIDDEN' }, data: { status: 'PUBLISHED' } });
      if (action === 'remove_content' || action === 'suspend_user') {
        if (r.postId) await tx.post.update({ where: { id: r.postId }, data: { status: 'REMOVED' } });
        if (r.commentId) await tx.comment.update({ where: { id: r.commentId }, data: { status: 'REMOVED' } });
      }
      if (action === 'suspend_user' && r.targetUserId) {
        await tx.user.update({ where: { id: r.targetUserId }, data: { suspendedAt: new Date() } });
        await tx.session.updateMany({ where: { userId: r.targetUserId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await this.audit.log({ actorId, action: `moderation.${action}`, targetType: r.targetType, targetId: r.targetId, metadata: { reportId, note } }, tx);
    });
    if (action !== 'dismiss' && r.targetUserId) {
      await this.notifications.create({
        userId: r.targetUserId,
        type: 'moderation',
        message: { key: 'moderation', suspended: action === 'suspend_user' },
        href: '/settings',
      });
    }
    return { ok: true };
  }

  async plans() {
    const [plans, costs, packs] = await Promise.all([
      this.prisma.plan.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.creditCost.findMany({ orderBy: { action: 'asc' } }),
      this.prisma.creditPack.findMany({ orderBy: { credits: 'asc' } }),
    ]);
    return { plans: plans.map(toPlanDto), costs, packs };
  }

  async updatePlan(actorId: string, code: string, input: { name?: string; priceEtbCents?: number; priceUsdCents?: number; monthlyCredits?: number; dailyTextGenerations?: number; dailyVideoSearches?: number; maxVideoSeconds?: number; active?: boolean }) {
    const plan = await this.prisma.plan.findUnique({ where: { code } });
    if (!plan) throw notFound('That plan');
    if (code === 'free' && input.active === false) throw badRequest('The Free plan cannot be deactivated.');
    const limits = { ...(plan.limits as Record<string, unknown>) };
    for (const k of ['monthlyCredits', 'dailyTextGenerations', 'dailyVideoSearches', 'maxVideoSeconds'] as const) if (input[k] !== undefined) limits[k] = input[k];
    await this.prisma.plan.update({
      where: { code },
      data: { name: input.name, priceEtbCents: input.priceEtbCents, priceUsdCents: input.priceUsdCents, active: input.active, limits: limits as Prisma.InputJsonValue },
    });
    await this.audit.log({ actorId, action: 'admin.plan_updated', targetType: 'plan', targetId: code, metadata: { before: { ...plan, limits: plan.limits }, changes: input } });
    return this.plans();
  }

  async updateCost(actorId: string, action: string, credits: number) {
    const existing = await this.prisma.creditCost.findUnique({ where: { action } });
    if (!existing) throw notFound('That billable action');
    await this.prisma.creditCost.update({ where: { action }, data: { credits } });
    await this.audit.log({ actorId, action: 'admin.cost_updated', targetType: 'credit_cost', targetId: action, metadata: { from: existing.credits, to: credits } });
    return this.plans();
  }

  async jobs() {
    const [gens, renders] = await Promise.all([
      this.prisma.generationJob.findMany({ orderBy: { createdAt: 'desc' }, take: 40, include: { user: { select: { username: true } } } }),
      this.prisma.renderJob.findMany({ orderBy: { createdAt: 'desc' }, take: 20, include: { user: { select: { username: true } } } }),
    ]);
    return {
      generations: gens.map((g) => ({ id: g.id, type: g.type, status: g.status, user: g.user.username, provider: g.provider, model: g.model, costUsd: (g.costMicrosUsd ?? 0) / 1e6, credits: g.creditsCharged, error: g.error, createdAt: g.createdAt, finishedAt: g.finishedAt })),
      renders: renders.map((r) => ({ id: r.id, status: r.status, user: r.user.username, progress: r.progress, credits: r.creditsCharged, error: r.error, createdAt: r.createdAt, finishedAt: r.finishedAt })),
    };
  }

  async payments() {
    const rows = await this.prisma.paymentTransaction.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { username: true } } } });
    return rows.map((p) => ({ id: p.id, user: p.user.username, provider: p.provider, status: p.status, amountCents: p.amountCents, currency: p.currency, description: p.description, createdAt: p.createdAt }));
  }

  async auditLog(action?: string) {
    return this.prisma.auditLog.findMany({ where: action ? { action: { startsWith: action } } : {}, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  badges() {
    return BADGES;
  }
}
