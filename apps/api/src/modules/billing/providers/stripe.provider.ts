import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../../config/env';
import { type CheckoutRequest, PaymentError, type PaymentProvider, type WebhookEvent } from './types';

const BASE = 'https://api.stripe.com/v1';
const TOLERANCE_SEC = 300;

function form(obj: Record<string, string | number | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) p.append(k, String(v));
  return p;
}

/** Verifies a `Stripe-Signature` header (t=…,v1=…) per Stripe's scheme. */
export function verifyStripeSignature(rawBody: Buffer, header: string, secret: string, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=') as [string, string]));
  const t = Number(parts.t);
  const sigs = header
    .split(',')
    .filter((kv) => kv.startsWith('v1='))
    .map((kv) => kv.slice(3));
  if (!t || !sigs.length || Math.abs(nowSec - t) > TOLERANCE_SEC) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody.toString('utf8')}`).digest('hex');
  return sigs.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

/**
 * Stripe Checkout for international (USD) customers. Plans use monthly
 * subscriptions; credit packs are one-off payments. Stripe is only available
 * to merchants in supported countries — check eligibility before enabling.
 * Status: implemented; requires STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET — not exercised against Stripe here.
 */
export class StripeProvider implements PaymentProvider {
  readonly name = 'stripe' as const;
  readonly currency = 'USD' as const;
  readonly enabled = !!env.STRIPE_SECRET_KEY;

  private async call<T>(path: string, body?: URLSearchParams, method = 'POST'): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json()) as T & { error?: { message?: string } };
    if (!res.ok) throw new PaymentError(`stripe ${path} ${res.status}: ${json.error?.message ?? ''}`);
    return json;
  }

  async createCheckout(req: CheckoutRequest) {
    const session = await this.call<{ id: string; url: string }>(
      '/checkout/sessions',
      form({
        mode: req.recurring ? 'subscription' : 'payment',
        client_reference_id: req.providerRef,
        customer_email: req.email,
        success_url: req.returnUrl,
        cancel_url: req.cancelUrl,
        'line_items[0][quantity]': 1,
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': req.amountCents,
        'line_items[0][price_data][product_data][name]': req.description,
        'line_items[0][price_data][recurring][interval]': req.recurring ? 'month' : undefined,
        'metadata[provider_ref]': req.providerRef,
        [req.recurring ? 'subscription_data[metadata][provider_ref]' : 'payment_intent_data[metadata][provider_ref]']: req.providerRef,
      }),
    );
    return { checkoutUrl: session.url, externalId: session.id };
  }

  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent {
    const header = String(headers['stripe-signature'] ?? '');
    if (!verifyStripeSignature(rawBody, header, env.STRIPE_WEBHOOK_SECRET ?? '')) throw new PaymentError('invalid stripe signature');
    const event = JSON.parse(rawBody.toString('utf8')) as { id: string; type: string; data: { object: Record<string, unknown> } };
    const obj = event.data.object;
    switch (event.type) {
      case 'checkout.session.completed':
        return {
          eventId: event.id,
          type: obj.payment_status === 'paid' ? 'payment.succeeded' : 'ignored',
          providerRef: (obj.client_reference_id as string) ?? null,
          subscriptionRef: (obj.subscription as string) ?? null,
          raw: event,
        };
      case 'invoice.paid': {
        const lines = (obj.lines as { data?: { period?: { end?: number } }[] })?.data ?? [];
        const end = lines[0]?.period?.end;
        return {
          eventId: event.id,
          type: obj.billing_reason === 'subscription_create' ? 'ignored' : 'subscription.renewed',
          providerRef: null,
          subscriptionRef: (obj.subscription as string) ?? null,
          periodEnd: end ? new Date(end * 1000) : null,
          raw: event,
        };
      }
      case 'customer.subscription.deleted':
        return { eventId: event.id, type: 'subscription.cancelled', providerRef: null, subscriptionRef: obj.id as string, raw: event };
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        return { eventId: event.id, type: 'payment.failed', providerRef: (obj.client_reference_id as string) ?? null, raw: event };
      default:
        return { eventId: event.id, type: 'ignored', providerRef: null, raw: event };
    }
  }

  private async session(externalId: string | null) {
    if (!externalId) return null;
    return this.call<{ payment_status: string; amount_total: number; currency: string; payment_intent: string | null }>(
      `/checkout/sessions/${encodeURIComponent(externalId)}`,
      undefined,
      'GET',
    );
  }

  async verifyPayment({ externalId }: { providerRef: string; externalId: string | null }) {
    const s = await this.session(externalId).catch(() => null);
    return { paid: s?.payment_status === 'paid', amountCents: s?.amount_total ?? null, currency: s?.currency?.toUpperCase() ?? null };
  }

  async refund({ externalId }: { providerRef: string; externalId: string | null }, amountCents: number) {
    const pi = (await this.session(externalId))?.payment_intent;
    if (!pi) throw new PaymentError('no payment intent to refund');
    await this.call('/refunds', form({ payment_intent: pi, amount: amountCents }));
  }

  async cancelAtPeriodEnd(subscriptionRef: string) {
    await this.call(`/subscriptions/${encodeURIComponent(subscriptionRef)}`, form({ cancel_at_period_end: 'true' }));
  }
}
