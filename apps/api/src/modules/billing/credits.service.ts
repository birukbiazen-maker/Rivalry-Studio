import { Injectable } from '@nestjs/common';
import { insufficientCredits, quotaExceeded } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { dayKey, monthKey } from '../../common/time';
import type { CreditLedger } from '../../generated/prisma/client';
import { PlansService } from './plans.service';

export type LedgerKind = 'GRANT_MONTHLY' | 'PLAN_GRANT' | 'PURCHASE' | 'CHARGE' | 'REFUND' | 'ADMIN_ADJUSTMENT' | 'PAYMENT_REVERSAL';

export interface LedgerEntryInput {
  userId: string;
  amount: number;
  kind: LedgerKind;
  description: string;
  idempotencyKey: string;
  refType?: string;
  refId?: string;
  reversesId?: string;
  createdById?: string;
  /** Allow a debit to be clipped to the available balance instead of failing. */
  clipToBalance?: boolean;
}

/** What a plan has so many of a day. */
type DailyMetric = 'text_generation' | 'video_search';

/**
 * All credit movement goes through `apply`, which:
 *  - locks the user's credit account row (SELECT … FOR UPDATE),
 *  - is idempotent on `idempotencyKey` (a replay returns the original entry),
 *  - never lets the balance go negative (also enforced by a CHECK constraint),
 *  - appends an immutable ledger row (UPDATE/DELETE blocked by a trigger).
 */
@Injectable()
export class CreditsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
  ) {}

  async balance(userId: string): Promise<number> {
    const acct = await this.prisma.creditAccount.findUnique({ where: { userId } });
    return acct?.balance ?? 0;
  }

  async apply(entry: LedgerEntryInput, tx?: Tx): Promise<CreditLedger> {
    const run = async (db: Tx) => {
      const existing = await db.creditLedger.findUnique({ where: { idempotencyKey: entry.idempotencyKey } });
      if (existing) {
        // A key is only a replay for the same account; anything else is a programming error.
        if (existing.userId !== entry.userId || existing.amount !== entry.amount && !entry.clipToBalance) {
          throw new Error(`idempotency key reused with different parameters: ${entry.idempotencyKey}`);
        }
        return existing;
      }
      await db.$executeRaw`INSERT INTO credit_accounts ("userId", balance, "updatedAt") VALUES (${entry.userId}, 0, now()) ON CONFLICT ("userId") DO NOTHING`;
      const rows = await db.$queryRaw<{ balance: number }[]>`SELECT balance FROM credit_accounts WHERE "userId" = ${entry.userId} FOR UPDATE`;
      const balance = rows[0]?.balance ?? 0;
      let amount = entry.amount;
      if (balance + amount < 0) {
        if (!entry.clipToBalance) throw insufficientCredits(-amount, balance);
        amount = -balance;
      }
      const balanceAfter = balance + amount;
      await db.creditAccount.update({ where: { userId: entry.userId }, data: { balance: balanceAfter } });
      return db.creditLedger.create({
        data: {
          userId: entry.userId,
          amount,
          balanceAfter,
          kind: entry.kind,
          description: entry.description,
          idempotencyKey: entry.idempotencyKey,
          refType: entry.refType,
          refId: entry.refId,
          reversesId: entry.reversesId,
          createdById: entry.createdById,
        },
      });
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /** Debit for a billable action. Same key ⇒ charged once. */
  charge(userId: string, credits: number, key: string, description: string, ref?: { type: string; id: string }, tx?: Tx) {
    if (credits <= 0) return Promise.resolve(null);
    return this.apply({ userId, amount: -credits, kind: 'CHARGE', description, idempotencyKey: `charge:${key}`, refType: ref?.type, refId: ref?.id }, tx);
  }

  /** Reverses a prior charge (e.g. the generation failed). Idempotent. */
  async refundCharge(key: string, reason: string, tx?: Tx) {
    const db = tx ?? this.prisma;
    const original = await db.creditLedger.findUnique({ where: { idempotencyKey: `charge:${key}` } });
    if (!original || original.amount >= 0) return null;
    return this.apply(
      {
        userId: original.userId,
        amount: -original.amount,
        kind: 'REFUND',
        description: `Refund: ${reason}`,
        idempotencyKey: `refund:${key}`,
        refType: original.refType ?? undefined,
        refId: original.refId ?? undefined,
        reversesId: original.id,
      },
      tx,
    );
  }

  /** Refunds part of a charge (e.g. a cancelled batch that finished some items). Idempotent per key. */
  async refundPartial(key: string, amount: number, reason: string, tx?: Tx) {
    if (amount <= 0) return null;
    const db = tx ?? this.prisma;
    const original = await db.creditLedger.findUnique({ where: { idempotencyKey: `charge:${key}` } });
    if (!original || original.amount >= 0) return null;
    return this.apply(
      {
        userId: original.userId,
        amount: Math.min(amount, -original.amount),
        kind: 'REFUND',
        description: `Refund: ${reason}`,
        idempotencyKey: `refund:${key}`,
        refType: original.refType ?? undefined,
        refId: original.refId ?? undefined,
        reversesId: original.id,
      },
      tx,
    );
  }

  /** Lazily grants the plan's monthly credits once per calendar month. */
  async ensureMonthlyGrant(userId: string) {
    const period = monthKey();
    const acct = await this.prisma.creditAccount.findUnique({ where: { userId }, include: { user: { select: { guest: true } } } });
    // A guest has credits for one video, once; the monthly ones come with an account.
    if (acct?.lastMonthlyGrant === period || acct?.user.guest) return;
    const { plan } = await this.plans.effective(userId);
    await this.prisma.$transaction(async (tx) => {
      if (plan.limits.monthlyCredits > 0) {
        await this.apply(
          { userId, amount: plan.limits.monthlyCredits, kind: 'GRANT_MONTHLY', description: `${plan.name} monthly credits · ${period}`, idempotencyKey: `grant:${userId}:${period}` },
          tx,
        );
      }
      await tx.creditAccount.upsert({ where: { userId }, create: { userId, balance: 0, lastMonthlyGrant: period }, update: { lastMonthlyGrant: period } });
    });
  }

  /** Counts one of something the plan has so many of a day, atomically. */
  private async consumeDaily(userId: string, metric: DailyMetric, limit: number, usedUp: string): Promise<{ used: number; limit: number }> {
    const period = dayKey();
    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO usage_counters ("userId", metric, "periodKey", count) VALUES (${userId}, ${metric}, ${period}, 1)
      ON CONFLICT ("userId", metric, "periodKey") DO UPDATE SET count = usage_counters.count + 1
      RETURNING count`;
    const used = rows[0]?.count ?? 1;
    if (used > limit) {
      await this.releaseDaily(userId, metric);
      throw quotaExceeded(usedUp);
    }
    return { used, limit };
  }

  private async releaseDaily(userId: string, metric: DailyMetric) {
    await this.prisma.$executeRaw`UPDATE usage_counters SET count = GREATEST(count - 1, 0) WHERE "userId" = ${userId} AND metric = ${metric} AND "periodKey" = ${dayKey()}`;
  }

  private async usedToday(userId: string, metric: DailyMetric) {
    const row = await this.prisma.usageCounter.findUnique({ where: { userId_metric_periodKey: { userId, metric, periodKey: dayKey() } } });
    return row?.count ?? 0;
  }

  /** Counts a daily text generation against the plan quota. */
  async consumeTextQuota(userId: string) {
    const limit = (await this.plans.limits(userId)).dailyTextGenerations;
    return this.consumeDaily(userId, 'text_generation', limit, `You've used all ${limit} AI text generations for today. They reset at midnight UTC — or upgrade for more.`);
  }
  releaseTextQuota(userId: string) {
    return this.releaseDaily(userId, 'text_generation');
  }
  textUsage(userId: string) {
    return this.usedToday(userId, 'text_generation');
  }

  /** The same for a search on YouTube. */
  async consumeSearch(userId: string) {
    const limit = (await this.plans.limits(userId)).dailyVideoSearches;
    return this.consumeDaily(userId, 'video_search', limit, `You've used all ${limit} YouTube searches for today. They reset at midnight UTC. Searching on YouTube itself always works.`);
  }
  releaseSearch(userId: string) {
    return this.releaseDaily(userId, 'video_search');
  }
  searchUsage(userId: string) {
    return this.usedToday(userId, 'video_search');
  }
}
