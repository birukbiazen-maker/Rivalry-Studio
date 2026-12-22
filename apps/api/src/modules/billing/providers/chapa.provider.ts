import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../../config/env';
import { type CheckoutRequest, PaymentError, type PaymentProvider, type WebhookEvent } from './types';

const BASE = 'https://api.chapa.co/v1';

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Chapa (Ethiopia) — ETB payments via Telebirr, CBE Birr, M-Pesa and cards.
 * Chapa has no native recurring billing, so plans are sold as one-month passes
 * that the user renews manually.
 * Status: implemented against Chapa's public API docs; requires CHAPA_SECRET_KEY
 * and CHAPA_WEBHOOK_SECRET — not exercised against Chapa (test or live) here.
 */
export class ChapaProvider implements PaymentProvider {
  readonly name = 'chapa' as const;
  readonly currency = 'ETB' as const;
  readonly enabled = !!env.CHAPA_SECRET_KEY;

  private headers() {
    return { Authorization: `Bearer ${env.CHAPA_SECRET_KEY}`, 'Content-Type': 'application/json' };
  }

  async createCheckout(req: CheckoutRequest) {
    const res = await fetch(`${BASE}/transaction/initialize`, {
      method: 'POST',
      headers: this.headers(),
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        amount: (req.amountCents / 100).toFixed(2),
        currency: 'ETB',
        email: req.email,
        first_name: req.firstName.slice(0, 40),
        tx_ref: req.providerRef,
        callback_url: req.callbackUrl,
        return_url: req.returnUrl,
        customization: { title: 'Chewie AI', description: req.description.replace(/[^\w\s.-]/g, '').slice(0, 50) },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { status?: string; message?: unknown; data?: { checkout_url?: string } };
    if (!res.ok || json.status !== 'success' || !json.data?.checkout_url) {
      throw new PaymentError(`chapa initialize failed: ${res.status} ${JSON.stringify(json.message ?? '')}`);
    }
    return { checkoutUrl: json.data.checkout_url, externalId: null };
  }

  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent {
    const given = String(headers['x-chapa-signature'] ?? headers['chapa-signature'] ?? '');
    const expected = createHmac('sha256', env.CHAPA_WEBHOOK_SECRET ?? '').update(rawBody).digest('hex');
    if (!given || !safeEqualHex(given, expected)) throw new PaymentError('invalid chapa signature');
    const body = JSON.parse(rawBody.toString('utf8')) as { tx_ref?: string; status?: string; reference?: string; event?: string };
    const ref = body.tx_ref ?? null;
    const ok = body.status === 'success' || body.event === 'charge.success';
    return { eventId: `${ref}:${body.status ?? body.event}`, type: ok ? 'payment.succeeded' : body.status === 'failed' ? 'payment.failed' : 'ignored', providerRef: ref, raw: body };
  }

  async verifyPayment({ providerRef }: { providerRef: string; externalId: string | null }) {
    const res = await fetch(`${BASE}/transaction/verify/${encodeURIComponent(providerRef)}`, { headers: this.headers(), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { paid: false, amountCents: null, currency: null };
    const json = (await res.json()) as { status?: string; data?: { status?: string; amount?: number | string; currency?: string } };
    const paid = json.status === 'success' && json.data?.status === 'success';
    return { paid, amountCents: json.data?.amount != null ? Math.round(Number(json.data.amount) * 100) : null, currency: json.data?.currency ?? null };
  }

  async refund({ providerRef }: { providerRef: string; externalId: string | null }, amountCents: number) {
    const res = await fetch(`${BASE}/refund/${encodeURIComponent(providerRef)}`, {
      method: 'POST',
      headers: this.headers(),
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ amount: (amountCents / 100).toFixed(2), reason: 'Customer refund' }),
    });
    if (!res.ok) throw new PaymentError(`chapa refund failed: ${res.status}`);
  }
}
