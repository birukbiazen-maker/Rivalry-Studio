import { Injectable } from '@nestjs/common';
import { type BillingOverviewDto, type CheckoutInput } from '@sceneai/shared';
import { randomBytes } from 'node:crypto';
import { env } from '../../config/env';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, notFound, serviceUnavailable } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { Prisma, type PaymentTransaction } from '../../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { CreditsService } from './credits.service';
import { PlansService, toPlanDto } from './plans.service';
import { ChapaProvider } from './providers/chapa.provider';
import { StripeProvider } from './providers/stripe.provider';
import { PaymentError, type PaymentProvider } from './providers/types';

const PERIOD_DAYS = 30;

@Injectable()
export class BillingService {
  readonly providers: Record<'chapa' | 'stripe', PaymentProvider> = { chapa: new ChapaProvider(), stripe: new StripeProvider() };

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly credits: CreditsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async overview(userId: string): Promise<BillingOverviewDto> {
    await this.credits.ensureMonthlyGrant(userId);
    const [eff, balance, used, ledger, payments, costs, packs] = await Promise.all([
      this.plans.effective(userId),
      this.credits.balance(userId),
      this.credits.textUsage(userId),
      this.prisma.creditLedger.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.paymentTransaction.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      this.plans.costs(),
      this.prisma.creditPack.findMany({ where: { active: true }, orderBy: { credits: 'asc' } }),
    ]);
    return {
      plan: eff.plan,
      subscription: eff.subscription
        ? { ...eff.subscription, currentPeriodEnd: eff.subscription.currentPeriodEnd?.toISOString() ?? null }
        : null,
      credits: balance,
      usage: { textGenerationsToday: used, textGenerationLimit: eff.plan.limits.dailyTextGenerations },
      ledger: ledger.map((l) => ({ id: l.id, amount: l.amount, balanceAfter: l.balanceAfter, kind: l.kind, description: l.description, createdAt: l.createdAt.toISOString() })),
      payments: payments.map((p) => ({ id: p.id, provider: p.provider, status: p.status, amountCents: p.amountCents, currency: p.currency, description: p.description, createdAt: p.createdAt.toISOString() })),
      providers: { chapa: this.providers.chapa.enabled, stripe: this.providers.stripe.enabled },
      costs,
      packs: packs.map((p) => ({ code: p.code, name: p.name, credits: p.credits, priceEtbCents: p.priceEtbCents, priceUsdCents: p.priceUsdCents })),
    };
  }

  async checkout(userId: string, input: CheckoutInput) {
    const provider = this.providers[input.provider];
    if (!provider.enabled) {
      throw serviceUnavailable(
        input.provider === 'chapa'
          ? 'Birr payments (Telebirr, CBE Birr, cards via Chapa) are not enabled on this server yet.'
          : 'Card payments in USD are not enabled on this server yet.',
        'payments_unavailable',
      );
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    // Receipts and payment disputes go to this address, so it must be confirmed first.
    if (!user.email) throw new AppError(403, 'email_needed', 'Add your email address in Settings before buying: receipts go there.');
    if (!user.emailVerifiedAt) throw new AppError(403, 'email_unverified', 'Confirm your email address before buying. Check your inbox or send a new link from Settings.');
    let amountCents: number;
    let description: string;
    let productCode: string;
    const recurring = input.product.kind === 'plan';
    if (input.product.kind === 'plan') {
      const plan = await this.prisma.plan.findUnique({ where: { code: input.product.planCode } });
      if (!plan || !plan.active || plan.code === 'free') throw badRequest('That plan is not available for purchase.');
      amountCents = provider.currency === 'ETB' ? plan.priceEtbCents : plan.priceUsdCents;
      description = `SceneAi ${plan.name} — 1 month`;
      productCode = plan.code;
    } else {
      const pack = await this.prisma.creditPack.findUnique({ where: { code: input.product.packCode } });
      if (!pack || !pack.active) throw badRequest('That credit pack is not available.');
      amountCents = provider.currency === 'ETB' ? pack.priceEtbCents : pack.priceUsdCents;
      description = `SceneAi ${pack.name} — ${pack.credits} credits`;
      productCode = pack.code;
    }
    if (amountCents <= 0) throw badRequest('This product has no price set for that currency.');

    const providerRef = `rv_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`;
    const tx = await this.prisma.paymentTransaction.create({
      data: { userId, provider: provider.name, providerRef, amountCents, currency: provider.currency, productKind: input.product.kind, productCode, description },
    });
    try {
      const returnUrl = `${env.APP_URL}/billing?checkout=${encodeURIComponent(providerRef)}`;
      const { checkoutUrl, externalId } = await provider.createCheckout({
        txId: tx.id,
        providerRef,
        amountCents,
        currency: provider.currency,
        description,
        email: user.email,
        firstName: user.displayName,
        recurring: recurring && provider.name === 'stripe',
        returnUrl,
        cancelUrl: `${env.APP_URL}/billing?checkout=cancelled`,
        callbackUrl: `${env.APP_URL}/api/billing/webhooks/${provider.name}`,
      });
      await this.prisma.paymentTransaction.update({ where: { id: tx.id }, data: { checkoutUrl, externalId } });
      await this.audit.log({ actorId: userId, action: 'billing.checkout_started', targetType: 'payment', targetId: tx.id, metadata: { provider: provider.name, productCode, amountCents } });
      return { checkoutUrl, paymentId: tx.id };
    } catch (err) {
      await this.prisma.paymentTransaction.update({ where: { id: tx.id }, data: { status: 'FAILED', failureReason: err instanceof Error ? err.message.slice(0, 300) : 'unknown' } });
      logger.error({ err, provider: provider.name }, 'checkout creation failed');
      throw serviceUnavailable('We could not reach the payment provider. No money was taken — please try again shortly.', 'payment_provider_error');
    }
  }

  /** Called when the user lands back from checkout. Re-verifies server-to-server. */
  async confirmReturn(userId: string, providerRef: string) {
    const tx = await this.prisma.paymentTransaction.findUnique({ where: { providerRef } });
    if (!tx || tx.userId !== userId) throw notFound('Payment');
    if (tx.status !== 'PENDING') return { status: tx.status };
    const provider = this.providers[tx.provider as 'chapa' | 'stripe'];
    if (!provider?.enabled) return { status: tx.status };
    const verified = await provider.verifyPayment({ providerRef, externalId: tx.externalId }).catch(() => null);
    if (verified?.paid) {
      await this.fulfil(tx, verified, null);
      return { status: 'SUCCEEDED' };
    }
    return { status: 'PENDING' };
  }

  async handleWebhook(providerName: string, rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>) {
    const provider = this.providers[providerName as 'chapa' | 'stripe'];
    if (!provider || !provider.enabled) throw notFound('Webhook');
    if (!rawBody) throw badRequest('Missing body');
    let event;
    try {
      event = provider.parseWebhook(rawBody, headers);
    } catch (err) {
      metrics.inc('payment_webhooks_total', { provider: providerName, result: 'bad_signature' });
      logger.warn({ err, provider: providerName }, 'webhook rejected');
      throw new AppError(400, 'invalid_signature', 'Invalid webhook signature.');
    }
    try {
      await this.prisma.webhookEvent.create({ data: { provider: providerName, eventId: event.eventId, payload: event.raw as Prisma.InputJsonValue } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const prior = await this.prisma.webhookEvent.findUnique({ where: { provider_eventId: { provider: providerName, eventId: event.eventId } } });
        if (prior?.processedAt) return { ok: true, duplicate: true };
      } else throw err;
    }
    try {
      await this.process(provider, event);
      await this.prisma.webhookEvent.update({ where: { provider_eventId: { provider: providerName, eventId: event.eventId } }, data: { processedAt: new Date(), error: null } });
      metrics.inc('payment_webhooks_total', { provider: providerName, result: 'processed', type: event.type });
      return { ok: true };
    } catch (err) {
      await this.prisma.webhookEvent.update({
        where: { provider_eventId: { provider: providerName, eventId: event.eventId } },
        data: { error: err instanceof Error ? err.message.slice(0, 500) : 'unknown' },
      });
      metrics.inc('payment_webhooks_total', { provider: providerName, result: 'error' });
      throw err; // non-2xx so the provider retries
    }
  }

  private async process(provider: PaymentProvider, event: Awaited<ReturnType<PaymentProvider['parseWebhook']>>) {
    if (event.type === 'payment.succeeded' && event.providerRef) {
      const tx = await this.prisma.paymentTransaction.findUnique({ where: { providerRef: event.providerRef } });
      if (!tx) throw notFound('Payment');
      if (tx.status === 'SUCCEEDED') return;
      const verified = await provider.verifyPayment({ providerRef: tx.providerRef, externalId: tx.externalId });
      if (!verified.paid) throw new PaymentError('provider did not confirm payment');
      await this.fulfil(tx, verified, event.subscriptionRef ?? null);
    } else if (event.type === 'payment.failed' && event.providerRef) {
      await this.prisma.paymentTransaction.updateMany({ where: { providerRef: event.providerRef, status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Provider reported failure' } });
    } else if (event.type === 'subscription.renewed' && event.subscriptionRef) {
      const original = await this.prisma.paymentTransaction.findFirst({ where: { subscriptionRef: event.subscriptionRef, status: 'SUCCEEDED' } });
      if (!original) return;
      const plan = await this.prisma.plan.findUniqueOrThrow({ where: { code: original.productCode } });
      const limits = toPlanDto(plan).limits;
      await this.prisma.$transaction(async (tx) => {
        await tx.subscription.update({
          where: { userId: original.userId },
          data: { status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: event.periodEnd ?? new Date(Date.now() + PERIOD_DAYS * 86400000) },
        });
        await this.credits.apply(
          { userId: original.userId, amount: limits.monthlyCredits, kind: 'PLAN_GRANT', description: `${plan.name} renewal credits`, idempotencyKey: `renewal:${event.eventId}`, refType: 'payment', refId: original.id },
          tx,
        );
      });
    } else if (event.type === 'subscription.cancelled' && event.subscriptionRef) {
      const original = await this.prisma.paymentTransaction.findFirst({ where: { subscriptionRef: event.subscriptionRef } });
      if (original) await this.prisma.subscription.updateMany({ where: { userId: original.userId, providerRef: event.subscriptionRef }, data: { cancelAtPeriodEnd: true } });
    }
  }

  /** Idempotent: only the first caller flips PENDING → SUCCEEDED and grants the product. */
  private async fulfil(tx: PaymentTransaction, verified: { amountCents: number | null; currency: string | null }, subscriptionRef: string | null) {
    if (verified.amountCents !== null && verified.amountCents < tx.amountCents) {
      throw new PaymentError(`amount mismatch: paid ${verified.amountCents}, expected ${tx.amountCents}`);
    }
    // 499 birr is not 499 dollars.
    if (verified.currency !== null && verified.currency.toUpperCase() !== tx.currency) {
      throw new PaymentError(`currency mismatch: paid in ${verified.currency}, expected ${tx.currency}`);
    }
    const done = await this.prisma.$transaction(async (db) => {
      const claimed = await db.paymentTransaction.updateMany({
        where: { id: tx.id, status: 'PENDING' },
        data: { status: 'SUCCEEDED', verifiedAt: new Date(), subscriptionRef },
      });
      if (claimed.count !== 1) return false;
      if (tx.productKind === 'plan') await this.activatePlan(db, tx, subscriptionRef);
      else {
        const pack = await db.creditPack.findUniqueOrThrow({ where: { code: tx.productCode } });
        await this.credits.apply(
          { userId: tx.userId, amount: pack.credits, kind: 'PURCHASE', description: `${pack.name} (${pack.credits} credits)`, idempotencyKey: `purchase:${tx.id}`, refType: 'payment', refId: tx.id },
          db,
        );
      }
      await this.audit.log({ actorId: tx.userId, action: 'billing.payment_succeeded', targetType: 'payment', targetId: tx.id, metadata: { provider: tx.provider, amountCents: tx.amountCents, product: tx.productCode } }, db);
      return true;
    });
    if (done) {
      metrics.inc('payments_succeeded_total', { provider: tx.provider, product: tx.productKind });
      await this.notifications.create({ userId: tx.userId, type: 'billing', message: { key: 'payment_received', description: tx.description }, href: '/billing', dedupeKey: `payment:${tx.id}` });
    }
  }

  private async activatePlan(db: Tx, tx: PaymentTransaction, subscriptionRef: string | null) {
    const plan = await db.plan.findUniqueOrThrow({ where: { code: tx.productCode } });
    const existing = await db.subscription.findUnique({ where: { userId: tx.userId } });
    // Extending the same plan stacks a month onto any remaining time.
    const base = existing?.planId === plan.id && existing.currentPeriodEnd && existing.currentPeriodEnd > new Date() ? existing.currentPeriodEnd : new Date();
    const end = new Date(base.getTime() + PERIOD_DAYS * 86400000);
    await db.subscription.upsert({
      where: { userId: tx.userId },
      create: { userId: tx.userId, planId: plan.id, status: 'ACTIVE', provider: tx.provider, providerRef: subscriptionRef, currentPeriodStart: new Date(), currentPeriodEnd: end },
      update: { planId: plan.id, status: 'ACTIVE', provider: tx.provider, providerRef: subscriptionRef, currentPeriodStart: new Date(), currentPeriodEnd: end, cancelAtPeriodEnd: tx.provider === 'chapa' },
    });
    await this.credits.apply(
      { userId: tx.userId, amount: toPlanDto(plan).limits.monthlyCredits, kind: 'PLAN_GRANT', description: `${plan.name} plan credits`, idempotencyKey: `plan-grant:${tx.id}`, refType: 'payment', refId: tx.id },
      db,
    );
  }

  async cancel(userId: string) {
    const sub = await this.prisma.subscription.findUnique({ where: { userId }, include: { plan: true } });
    if (!sub || sub.plan.code === 'free') throw badRequest('You are on the Free plan — nothing to cancel.');
    if (sub.provider === 'stripe' && sub.providerRef) {
      try {
        await (this.providers.stripe as StripeProvider).cancelAtPeriodEnd(sub.providerRef);
      } catch (err) {
        logger.error({ err }, 'stripe cancel failed');
        throw serviceUnavailable('We could not reach the payment provider to cancel. Please try again.');
      }
    }
    await this.prisma.subscription.update({ where: { userId }, data: { cancelAtPeriodEnd: true } });
    await this.audit.log({ actorId: userId, action: 'billing.subscription_cancelled', targetType: 'subscription', targetId: sub.id });
    return { ok: true, currentPeriodEnd: sub.currentPeriodEnd };
  }

  /** Admin refund: refunds at the provider first, then reverses the credits granted. */
  async refund(adminId: string, paymentId: string) {
    const tx = await this.prisma.paymentTransaction.findUnique({ where: { id: paymentId } });
    if (!tx) throw notFound('Payment');
    if (tx.status !== 'SUCCEEDED') throw conflict('Only successful payments can be refunded.');
    const provider = this.providers[tx.provider as 'chapa' | 'stripe'];
    if (!provider?.enabled) throw serviceUnavailable('That payment provider is not configured.');
    try {
      await provider.refund({ providerRef: tx.providerRef, externalId: tx.externalId }, tx.amountCents);
    } catch (err) {
      logger.error({ err }, 'provider refund failed');
      throw serviceUnavailable('The payment provider rejected the refund. Nothing was changed.');
    }
    await this.prisma.$transaction(async (db) => {
      await db.paymentTransaction.update({ where: { id: tx.id }, data: { status: 'REFUNDED' } });
      const grants = await db.creditLedger.findMany({ where: { refType: 'payment', refId: tx.id, amount: { gt: 0 } } });
      for (const g of grants) {
        await this.credits.apply(
          { userId: tx.userId, amount: -g.amount, kind: 'PAYMENT_REVERSAL', description: `Refunded: ${tx.description}`, idempotencyKey: `reversal:${g.id}`, reversesId: g.id, createdById: adminId, clipToBalance: true },
          db,
        );
      }
      if (tx.productKind === 'plan') {
        await db.subscription.updateMany({ where: { userId: tx.userId }, data: { currentPeriodEnd: new Date(), status: 'CANCELLED' } });
      }
      await this.audit.log({ actorId: adminId, action: 'billing.refund', targetType: 'payment', targetId: tx.id, metadata: { amountCents: tx.amountCents } }, db);
    });
    return { ok: true };
  }
}
