export interface CheckoutRequest {
  txId: string;
  providerRef: string;
  amountCents: number;
  currency: 'ETB' | 'USD';
  description: string;
  email: string;
  firstName: string;
  recurring: boolean;
  returnUrl: string;
  cancelUrl: string;
  callbackUrl: string;
}

export interface WebhookEvent {
  eventId: string;
  type: 'payment.succeeded' | 'payment.failed' | 'subscription.renewed' | 'subscription.cancelled' | 'ignored';
  providerRef: string | null;
  subscriptionRef?: string | null;
  periodEnd?: Date | null;
  raw: unknown;
}

export interface PaymentProvider {
  readonly name: 'chapa' | 'stripe';
  readonly enabled: boolean;
  readonly currency: 'ETB' | 'USD';
  createCheckout(req: CheckoutRequest): Promise<{ checkoutUrl: string; externalId: string | null }>;
  /** Throws if the signature is invalid. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent;
  /** Server-to-server confirmation; never trust a webhook or redirect alone. */
  verifyPayment(ref: { providerRef: string; externalId: string | null }): Promise<{ paid: boolean; amountCents: number | null; currency: string | null }>;
  refund(ref: { providerRef: string; externalId: string | null }, amountCents: number): Promise<void>;
}

export class PaymentError extends Error {}
