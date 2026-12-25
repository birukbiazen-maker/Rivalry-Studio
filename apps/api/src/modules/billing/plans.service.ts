import { Injectable } from '@nestjs/common';
import { type CreditAction, DEFAULT_CREDIT_COSTS, DEFAULT_PLANS, type PlanDto, type PlanLimits } from '@sceneai/shared';
import { PrismaService, type Tx } from '../../common/prisma.service';
import type { Plan } from '../../generated/prisma/client';

export interface EffectivePlan {
  plan: PlanDto;
  planId: string | null;
  subscription: { status: string; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean; provider: string | null } | null;
}

export function toPlanDto(p: Plan): PlanDto {
  return {
    code: p.code,
    name: p.name,
    tagline: p.tagline,
    priceEtbCents: p.priceEtbCents,
    priceUsdCents: p.priceUsdCents,
    // A plan saved before a limit existed gets that plan's default for it.
    limits: { ...(DEFAULT_PLANS.find((d) => d.code === p.code) ?? DEFAULT_PLANS[0]!).limits, ...(p.limits as unknown as Partial<PlanLimits>) },
    highlights: p.highlights,
    active: p.active,
  };
}

const FREE_FALLBACK = DEFAULT_PLANS[0]!;

@Injectable()
export class PlansService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<PlanDto[]> {
    const plans = await this.prisma.plan.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
    return plans.map(toPlanDto);
  }

  /** The plan whose limits apply right now. Lapsed paid periods fall back to Free. */
  async effective(userId: string, tx?: Tx): Promise<EffectivePlan> {
    const db = tx ?? this.prisma;
    const sub = await db.subscription.findUnique({ where: { userId }, include: { plan: true } });
    const lapsed = sub?.currentPeriodEnd && sub.currentPeriodEnd < new Date();
    if (sub && sub.status === 'ACTIVE' && !lapsed) {
      return {
        plan: toPlanDto(sub.plan),
        planId: sub.planId,
        subscription: { status: sub.status, currentPeriodEnd: sub.currentPeriodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd, provider: sub.provider },
      };
    }
    const free = await db.plan.findUnique({ where: { code: 'free' } });
    return {
      plan: free ? toPlanDto(free) : { ...FREE_FALLBACK, active: true },
      planId: free?.id ?? null,
      subscription: sub ? { status: lapsed ? 'EXPIRED' : sub.status, currentPeriodEnd: sub.currentPeriodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd, provider: sub.provider } : null,
    };
  }

  async limits(userId: string): Promise<PlanLimits> {
    return (await this.effective(userId)).plan.limits;
  }

  async costs(): Promise<Record<CreditAction, number>> {
    const rows = await this.prisma.creditCost.findMany();
    const out = { ...DEFAULT_CREDIT_COSTS };
    for (const r of rows) if (r.action in out) out[r.action as CreditAction] = r.credits;
    return out;
  }

  async cost(action: CreditAction): Promise<number> {
    return (await this.costs())[action];
  }
}
