'use client';

import { type BillingOverviewDto, CREDIT_ACTION_LABELS, type CreditAction, formatMoney, type PlanDto } from '@rivalry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Coins, CreditCard, Info, Smartphone } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/overlay';
import { Badge, Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe, useRefreshMe } from '@/lib/hooks';
import { ResendVerificationButton } from '@/components/verify-email';

type Product = { kind: 'plan'; plan: PlanDto } | { kind: 'credit_pack'; pack: BillingOverviewDto['packs'][number] };

function Checkout({ product, providers, onOpenChange }: { product: Product | null; providers: BillingOverviewDto['providers']; onOpenChange: (o: boolean) => void }) {
  const toast = useToast();
  const verified = useMe().data?.emailVerified ?? true;
  const m = useMutation({
    mutationFn: (provider: 'chapa' | 'stripe') =>
      api<{ checkoutUrl: string }>('/billing/checkout', {
        method: 'POST',
        body: { provider, product: product!.kind === 'plan' ? { kind: 'plan', planCode: product!.plan.code, interval: 'month' } : { kind: 'credit_pack', packCode: product!.pack.code } },
      }),
    onSuccess: (r) => {
      window.location.href = r.checkoutUrl;
    },
    onError: (e) => toast({ tone: 'error', title: 'Checkout unavailable', description: errorMessage(e) }),
  });
  if (!product) return null;
  const etb = product.kind === 'plan' ? product.plan.priceEtbCents : product.pack.priceEtbCents;
  const usd = product.kind === 'plan' ? product.plan.priceUsdCents : product.pack.priceUsdCents;
  const name = product.kind === 'plan' ? `${product.plan.name} — 1 month` : `${product.pack.name} — ${product.pack.credits} credits`;
  const none = !providers.chapa && !providers.stripe;
  const blocked = !none && !verified;
  return (
    <Dialog open onOpenChange={onOpenChange} title={name} description="Choose how to pay. You’ll finish on the provider’s secure page.">
      <div className="space-y-3 pb-5">
        {blocked && (
          <p className="flex gap-2 rounded-2xl bg-gold-50 p-3 text-[13px] text-ink-2">
            <Info className="mt-0.5 size-4 shrink-0 text-gold" />
            <span>
              Confirm your email first — receipts go there. Check your inbox for our link. <ResendVerificationButton />
            </span>
          </p>
        )}
        <button type="button" disabled={!providers.chapa || blocked || m.isPending} onClick={() => m.mutate('chapa')} className="flex w-full items-center gap-4 rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink disabled:cursor-not-allowed disabled:opacity-50">
          <span className="grid size-11 place-items-center rounded-xl bg-pitch text-chalk">
            <Smartphone className="size-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[15px] font-bold text-ink">Pay in Birr · {formatMoney(etb, 'ETB')}</span>
            <span className="block text-[12.5px] text-ink-3">Telebirr, CBE Birr, M-Pesa or card via Chapa</span>
          </span>
          {!providers.chapa && <Badge>Not enabled</Badge>}
        </button>
        <button type="button" disabled={!providers.stripe || blocked || m.isPending} onClick={() => m.mutate('stripe')} className="flex w-full items-center gap-4 rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink disabled:cursor-not-allowed disabled:opacity-50">
          <span className="grid size-11 place-items-center rounded-xl bg-sky text-white">
            <CreditCard className="size-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[15px] font-bold text-ink">Pay by card · {formatMoney(usd, 'USD')}</span>
            <span className="block text-[12.5px] text-ink-3">International cards via Stripe{product.kind === 'plan' ? ' · renews monthly' : ''}</span>
          </span>
          {!providers.stripe && <Badge>Not enabled</Badge>}
        </button>
        {none && (
          <p className="flex gap-2 rounded-2xl bg-gold-50 p-3 text-[13px] text-ink-2">
            <Info className="mt-0.5 size-4 shrink-0 text-gold" />
            Payments aren’t switched on for this server yet. Nothing will be charged — check back soon.
          </p>
        )}
        {product.kind === 'plan' && providers.chapa && <p className="text-[12px] text-ink-4">Birr payments buy one month at a time; you’ll get a reminder to renew.</p>}
      </div>
    </Dialog>
  );
}

function BillingInner() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const refreshMe = useRefreshMe();
  const [product, setProduct] = useState<Product | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const q = useQuery({ queryKey: ['billing'], queryFn: () => api<BillingOverviewDto>('/billing/overview') });
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<{ plans: PlanDto[] }>('/billing/plans') });

  // Returning from checkout: confirm server-to-server, never trust the redirect alone.
  const ref = params.get('checkout');
  useEffect(() => {
    if (!ref) return;
    if (ref === 'cancelled') {
      toast({ tone: 'info', title: 'Checkout cancelled', description: 'No money was taken.' });
      router.replace('/billing');
      return;
    }
    api<{ status: string }>(`/billing/confirm?ref=${encodeURIComponent(ref)}`, { method: 'POST' })
      .then((r) => {
        toast(r.status === 'SUCCEEDED' ? { tone: 'success', title: 'Payment confirmed', description: 'Your plan and credits are updated.' } : { tone: 'info', title: 'Payment processing', description: 'We’ll update your account as soon as the provider confirms.' });
        qc.invalidateQueries({ queryKey: ['billing'] });
        refreshMe();
      })
      .catch((e) => toast({ tone: 'error', title: 'Could not confirm payment', description: errorMessage(e) }))
      .finally(() => router.replace('/billing'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);

  const cancel = useMutation({
    mutationFn: () => api('/billing/cancel', { method: 'POST' }),
    onSuccess: () => {
      setCancelOpen(false);
      qc.invalidateQueries({ queryKey: ['billing'] });
      toast({ tone: 'success', title: 'Plan will not renew', description: 'You keep your benefits until the end of the period.' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Could not cancel', description: errorMessage(e) }),
  });

  if (q.isLoading) return <Skeleton className="h-96 rounded-[28px]" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const b = q.data!;
  const usagePct = (b.usage.textGenerationsToday / Math.max(1, b.usage.textGenerationLimit)) * 100;

  return (
    <div className="space-y-10">
      <div>
        <div className="eyebrow text-pitch">Plan & credits</div>
        <h1 className="display mt-1 text-[44px] text-ink">Your plan</h1>
      </div>

      <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
        <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-chalk">
          <div className="pitch-lines absolute inset-0 opacity-40" aria-hidden />
          <div className="relative">
            <div className="flex items-center gap-2">
              <span className="eyebrow text-lime">Current plan</span>
              {b.subscription?.cancelAtPeriodEnd && b.plan.code !== 'free' && <Badge tone="gold">Ends {b.subscription.currentPeriodEnd ? new Date(b.subscription.currentPeriodEnd).toLocaleDateString('en-GB') : ''}</Badge>}
            </div>
            <div className="display mt-2 text-[48px]">{b.plan.name}</div>
            <p className="text-[14px] text-chalk/70">{b.plan.tagline}</p>
            {b.subscription?.currentPeriodEnd && b.plan.code !== 'free' && (
              <p className="mt-2 text-[13px] text-chalk/70">
                {b.subscription.cancelAtPeriodEnd ? 'Access until' : 'Renews'} {new Date(b.subscription.currentPeriodEnd).toLocaleDateString('en-GB', { dateStyle: 'long' })}
              </p>
            )}
            <ul className="mt-4 grid gap-1.5 text-[13.5px] sm:grid-cols-2">
              {b.plan.highlights.map((h) => (
                <li key={h} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-lime" strokeWidth={3} />
                  {h}
                </li>
              ))}
            </ul>
            {b.plan.code !== 'free' && !b.subscription?.cancelAtPeriodEnd && (
              <Button variant="inverse" size="sm" className="mt-5" onClick={() => setCancelOpen(true)}>
                Cancel renewal
              </Button>
            )}
          </div>
        </div>
        <Card className="space-y-5 p-6">
          <div>
            <div className="flex items-center gap-2 text-[13px] font-semibold text-ink-3">
              <Coins className="size-4 text-gold" /> Credit balance
            </div>
            <div className="display mt-1 text-[48px] tabular text-ink">{b.credits.toLocaleString()}</div>
            <p className="text-[12.5px] text-ink-3">{b.plan.limits.monthlyCredits.toLocaleString()} credits added each month on your plan.</p>
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-[13px] font-semibold text-ink-2">
              <span>AI text generations today</span>
              <span className="tabular">
                {b.usage.textGenerationsToday} / {b.usage.textGenerationLimit}
              </span>
            </div>
            <ProgressBar value={usagePct} label="Credits used this month" tone={usagePct > 85 ? 'lime' : 'pitch'} />
            <p className="mt-1 text-[12px] text-ink-4">Resets at midnight UTC.</p>
          </div>
        </Card>
      </div>

      <section>
        <h2 className="mb-4 text-[20px] font-bold text-ink">Plans</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {(plans.data?.plans ?? []).map((p) => {
            const current = p.code === b.plan.code;
            return (
              <Card key={p.code} className={cn('flex flex-col p-5', current && 'ring-2 ring-ink')}>
                <div className="flex items-center justify-between">
                  <h3 className="display display-normal text-[24px] text-ink">{p.name}</h3>
                  {current && <Badge tone="lime">Current</Badge>}
                </div>
                <p className="text-[13px] text-ink-3">{p.tagline}</p>
                <div className="mt-3">
                  <span className="display text-[34px] text-ink">{p.priceEtbCents ? formatMoney(p.priceEtbCents, 'ETB').replace(' ETB', '') : 'Free'}</span>
                  {p.priceEtbCents > 0 && <span className="ml-1 text-[13px] font-semibold text-ink-3">ETB/mo · {formatMoney(p.priceUsdCents, 'USD')}</span>}
                </div>
                <ul className="mt-4 flex-1 space-y-1.5 text-[13px] text-ink-2">
                  {p.highlights.map((h) => (
                    <li key={h} className="flex gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-pitch" strokeWidth={3} />
                      {h}
                    </li>
                  ))}
                </ul>
                {p.code !== 'free' && (
                  <Button className="mt-5" variant={current ? 'secondary' : 'primary'} onClick={() => setProduct({ kind: 'plan', plan: p })}>
                    {current ? 'Extend a month' : `Get ${p.name}`}
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[17px] font-bold text-ink">Top up credits</h2>
          <p className="mt-1 text-[13px] text-ink-3">Credits never expire while your account is active.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {b.packs.map((pk) => (
              <button key={pk.code} type="button" onClick={() => setProduct({ kind: 'credit_pack', pack: pk })} className="rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink">
                <div className="display text-[32px] text-ink">{pk.credits}</div>
                <div className="text-[13px] font-bold text-ink">{pk.name}</div>
                <div className="mt-1 text-[12.5px] text-ink-3">
                  {formatMoney(pk.priceEtbCents, 'ETB')} · {formatMoney(pk.priceUsdCents, 'USD')}
                </div>
              </button>
            ))}
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="text-[17px] font-bold text-ink">What things cost</h2>
          <dl className="mt-3 divide-y divide-line text-[14px]">
            <div className="flex justify-between py-2">
              <dt className="text-ink-2">AI text ideas</dt>
              <dd className="font-semibold text-ink">Daily allowance</dd>
            </div>
            {Object.entries(b.costs).map(([k, v]) => (
              <div key={k} className="flex justify-between py-2">
                <dt className="text-ink-2">{CREDIT_ACTION_LABELS[k as CreditAction] ?? k}</dt>
                <dd className="font-semibold tabular text-ink">{v} credits</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[12px] text-ink-4">Failed or cancelled generations are refunded automatically.</p>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="px-5 pt-5 text-[17px] font-bold text-ink">Credit history</h2>
          {b.ledger.length === 0 ? (
            <p className="p-5 text-[14px] text-ink-3">No credit activity yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {b.ledger.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{l.description}</span>
                    <span className="text-[12px] text-ink-4">{new Date(l.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </span>
                  <span className={cn('shrink-0 font-bold tabular', l.amount > 0 ? 'text-pitch' : 'text-ink')}>{l.amount > 0 ? `+${l.amount}` : l.amount}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="overflow-hidden">
          <h2 className="px-5 pt-5 text-[17px] font-bold text-ink">Payments</h2>
          {b.payments.length === 0 ? (
            <p className="p-5 text-[14px] text-ink-3">No payments yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {b.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{p.description}</span>
                    <span className="text-[12px] text-ink-4">
                      {p.provider} · {new Date(p.createdAt).toLocaleDateString('en-GB')}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={p.status === 'SUCCEEDED' ? 'lime' : p.status === 'PENDING' ? 'gold' : p.status === 'REFUNDED' ? 'sky' : 'danger'}>{p.status.toLowerCase()}</Badge>
                    <span className="font-bold tabular text-ink">{formatMoney(p.amountCents, p.currency as 'ETB' | 'USD')}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <Checkout product={product} providers={b.providers} onOpenChange={(o) => !o && setProduct(null)} />
      <Dialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        size="sm"
        title="Cancel renewal?"
        description="You keep your plan and credits until the end of this period, then move to Free."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep plan
            </Button>
            <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
              Cancel renewal
            </Button>
          </>
        }
      />
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense>
      <BillingInner />
    </Suspense>
  );
}
