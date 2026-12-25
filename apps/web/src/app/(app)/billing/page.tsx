'use client';

import type { BillingOverviewDto, CreditAction, PlanDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Coins, CreditCard, Info, Smartphone } from 'lucide-react';
import Link from 'next/link';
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
import { useFormat, useT } from '@/i18n/provider';
import type { AppMessages } from '@/i18n/dict';
import { serverText } from '@/i18n/data';

type Product = { kind: 'plan'; plan: PlanDto } | { kind: 'credit_pack'; pack: BillingOverviewDto['packs'][number] };

/** Plan and pack texts in the interface language (the catalog itself is English). */
function planText(p: Pick<PlanDto, 'code' | 'name' | 'tagline' | 'highlights'>, t: AppMessages) {
  const tr = (t.billing.plan as Record<string, { tagline: string; highlights: string } | undefined>)[p.code];
  return { name: p.code === 'free' ? t.billing.free : p.name, tagline: tr?.tagline ?? p.tagline, highlights: tr ? tr.highlights.split('|') : p.highlights };
}
const packName = (pk: { code: string; name: string }, t: AppMessages) => (t.billing.pack as Record<string, string | undefined>)[pk.code] ?? pk.name;

function Checkout({ product, providers, onOpenChange }: { product: Product | null; providers: BillingOverviewDto['providers']; onOpenChange: (o: boolean) => void }) {
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const me = useMe().data;
  const verified = me?.emailVerified ?? true;
  const m = useMutation({
    mutationFn: (provider: 'chapa' | 'stripe') =>
      api<{ checkoutUrl: string }>('/billing/checkout', {
        method: 'POST',
        body: { provider, product: product!.kind === 'plan' ? { kind: 'plan', planCode: product!.plan.code, interval: 'month' } : { kind: 'credit_pack', packCode: product!.pack.code } },
      }),
    onSuccess: (r) => {
      window.location.href = r.checkoutUrl;
    },
    onError: (e) => toast({ tone: 'error', title: t.billing.checkoutUnavailable, description: errorMessage(e) }),
  });
  if (!product) return null;
  const etb = product.kind === 'plan' ? product.plan.priceEtbCents : product.pack.priceEtbCents;
  const usd = product.kind === 'plan' ? product.plan.priceUsdCents : product.pack.priceUsdCents;
  const name = product.kind === 'plan' ? t.billing.oneMonth(planText(product.plan, t).name) : t.billing.packTitle(packName(product.pack, t), product.pack.credits);
  const none = !providers.chapa && !providers.stripe;
  const blocked = !none && !verified;
  return (
    <Dialog open onOpenChange={onOpenChange} title={name} description={t.billing.choosePay}>
      <div className="space-y-3 pb-5">
        {blocked && (
          <p className="flex gap-2 rounded-2xl bg-gold-50 p-3 text-[13px] text-ink-2">
            <Info className="mt-0.5 size-4 shrink-0 text-gold" />
            <span>
              {me?.email ? (
                <>
                  {t.billing.confirmFirst} <ResendVerificationButton />
                </>
              ) : (
                <>
                  {t.billing.addEmailFirst}{' '}
                  <Link href="/settings#email" className="font-bold text-ink underline underline-offset-2">
                    {t.telegram.email.add}
                  </Link>
                </>
              )}
            </span>
          </p>
        )}
        <button type="button" disabled={!providers.chapa || blocked || m.isPending} onClick={() => m.mutate('chapa')} className="flex w-full items-center gap-4 rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink disabled:cursor-not-allowed disabled:opacity-50">
          <span className="grid size-11 place-items-center rounded-xl bg-pitch text-chalk">
            <Smartphone className="size-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[15px] font-bold text-ink">{t.billing.payBirr(fmt.money(etb, 'ETB'))}</span>
            <span className="block text-[12.5px] text-ink-3">{t.billing.payBirrBody}</span>
          </span>
          {!providers.chapa && <Badge>{t.billing.notEnabled}</Badge>}
        </button>
        <button type="button" disabled={!providers.stripe || blocked || m.isPending} onClick={() => m.mutate('stripe')} className="flex w-full items-center gap-4 rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink disabled:cursor-not-allowed disabled:opacity-50">
          <span className="grid size-11 place-items-center rounded-xl bg-sky text-white">
            <CreditCard className="size-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[15px] font-bold text-ink">{t.billing.payCard(fmt.money(usd, 'USD'))}</span>
            <span className="block text-[12.5px] text-ink-3">{t.billing.payCardBody}{product.kind === 'plan' ? ` · ${t.billing.renewsMonthly}` : ''}</span>
          </span>
          {!providers.stripe && <Badge>{t.billing.notEnabled}</Badge>}
        </button>
        {none && (
          <p className="flex gap-2 rounded-2xl bg-gold-50 p-3 text-[13px] text-ink-2">
            <Info className="mt-0.5 size-4 shrink-0 text-gold" />
            {t.billing.paymentsOff}
          </p>
        )}
        {product.kind === 'plan' && providers.chapa && <p className="text-[12px] text-ink-4">{t.billing.birrMonthly}</p>}
      </div>
    </Dialog>
  );
}

function BillingInner() {
  const params = useSearchParams();
  const t = useT();
  // Every action has a name here: a new one without it does not compile.
  const actions: Record<CreditAction, string> = t.billing.action;
  const fmt = useFormat();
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
      toast({ tone: 'info', title: t.billing.checkoutCancelled, description: t.billing.noMoneyTaken });
      router.replace('/billing');
      return;
    }
    api<{ status: string }>(`/billing/confirm?ref=${encodeURIComponent(ref)}`, { method: 'POST' })
      .then((r) => {
        toast(r.status === 'SUCCEEDED' ? { tone: 'success', title: t.billing.paymentConfirmed, description: t.billing.paymentConfirmedBody } : { tone: 'info', title: t.billing.paymentProcessing, description: t.billing.paymentProcessingBody });
        qc.invalidateQueries({ queryKey: ['billing'] });
        refreshMe();
      })
      .catch((e) => toast({ tone: 'error', title: t.billing.couldNotConfirm, description: errorMessage(e) }))
      .finally(() => router.replace('/billing'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);

  const cancel = useMutation({
    mutationFn: () => api('/billing/cancel', { method: 'POST' }),
    onSuccess: () => {
      setCancelOpen(false);
      qc.invalidateQueries({ queryKey: ['billing'] });
      toast({ tone: 'success', title: t.billing.wontRenew, description: t.billing.wontRenewBody });
    },
    onError: (e) => toast({ tone: 'error', title: t.billing.couldNotCancel, description: errorMessage(e) }),
  });

  if (q.isLoading) return <Skeleton className="h-96 rounded-[28px]" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const b = q.data!;
  const usagePct = (b.usage.textGenerationsToday / Math.max(1, b.usage.textGenerationLimit)) * 100;
  const mine = planText(b.plan, t);

  return (
    <div className="space-y-10">
      <div>
        <div className="eyebrow text-pitch">{t.billing.eyebrow}</div>
        <h1 className="display mt-1 text-[44px] text-ink">{t.billing.title}</h1>
      </div>

      <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
        <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-chalk">
          <div className="pitch-lines absolute inset-0 opacity-40" aria-hidden />
          <div className="relative">
            <div className="flex items-center gap-2">
              <span className="eyebrow text-lime">{t.billing.currentPlan}</span>
              {b.subscription?.cancelAtPeriodEnd && b.plan.code !== 'free' && <Badge tone="gold">{t.billing.ends(b.subscription.currentPeriodEnd ? fmt.shortDate(b.subscription.currentPeriodEnd) : '')}</Badge>}
            </div>
            <div className="display mt-2 text-[48px]">{mine.name}</div>
            <p className="text-[14px] text-chalk/70">{mine.tagline}</p>
            {b.subscription?.currentPeriodEnd && b.plan.code !== 'free' && (
              <p className="mt-2 text-[13px] text-chalk/70">
                {(b.subscription.cancelAtPeriodEnd ? t.billing.accessUntil : t.billing.renews)(fmt.longDate(b.subscription.currentPeriodEnd))}
              </p>
            )}
            <ul className="mt-4 grid gap-1.5 text-[13.5px] sm:grid-cols-2">
              {mine.highlights.map((h) => (
                <li key={h} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-lime" strokeWidth={3} />
                  {h}
                </li>
              ))}
            </ul>
            {b.plan.code !== 'free' && !b.subscription?.cancelAtPeriodEnd && (
              <Button variant="inverse" size="sm" className="mt-5" onClick={() => setCancelOpen(true)}>
                {t.billing.cancelRenewal}
              </Button>
            )}
          </div>
        </div>
        <Card className="space-y-5 p-6">
          <div>
            <div className="flex items-center gap-2 text-[13px] font-semibold text-ink-3">
              <Coins className="size-4 text-gold" /> {t.billing.creditBalance}
            </div>
            <div className="display mt-1 text-[48px] tabular text-ink">{b.credits.toLocaleString()}</div>
            <p className="text-[12.5px] text-ink-3">{t.billing.monthlyCredits(b.plan.limits.monthlyCredits.toLocaleString())}</p>
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-[13px] font-semibold text-ink-2">
              <span>{t.billing.textToday}</span>
              <span className="tabular">
                {b.usage.textGenerationsToday} / {b.usage.textGenerationLimit}
              </span>
            </div>
            <ProgressBar value={usagePct} label={t.billing.textTodayBar} tone={usagePct > 85 ? 'lime' : 'pitch'} />
            <p className="mt-1 text-[12px] text-ink-4">{t.billing.resets}</p>
          </div>
        </Card>
      </div>

      <section>
        <h2 className="mb-4 text-[20px] font-bold text-ink">{t.billing.plans}</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {(plans.data?.plans ?? []).map((p) => {
            const current = p.code === b.plan.code;
            const text = planText(p, t);
            return (
              <Card key={p.code} className={cn('flex flex-col p-5', current && 'ring-2 ring-ink')}>
                <div className="flex items-center justify-between">
                  <h3 className="display display-normal text-[24px] text-ink">{text.name}</h3>
                  {current && <Badge tone="lime">{t.billing.current}</Badge>}
                </div>
                <p className="text-[13px] text-ink-3">{text.tagline}</p>
                <div className="mt-3">
                  <span className="display text-[34px] text-ink">{p.priceEtbCents ? (p.priceEtbCents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) : t.billing.free}</span>
                  {p.priceEtbCents > 0 && <span className="ml-1 text-[13px] font-semibold text-ink-3">{t.billing.perMonth(fmt.money(p.priceUsdCents, 'USD'))}</span>}
                </div>
                <ul className="mt-4 flex-1 space-y-1.5 text-[13px] text-ink-2">
                  {text.highlights.map((h) => (
                    <li key={h} className="flex gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-pitch" strokeWidth={3} />
                      {h}
                    </li>
                  ))}
                </ul>
                {p.code !== 'free' && (
                  <Button className="mt-5" variant={current ? 'secondary' : 'primary'} onClick={() => setProduct({ kind: 'plan', plan: p })}>
                    {current ? t.billing.extend : t.billing.get(text.name)}
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[17px] font-bold text-ink">{t.billing.topUp}</h2>
          <p className="mt-1 text-[13px] text-ink-3">{t.billing.neverExpire}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {b.packs.map((pk) => (
              <button key={pk.code} type="button" onClick={() => setProduct({ kind: 'credit_pack', pack: pk })} className="rounded-2xl bg-chalk p-4 text-left ring-1 ring-line transition hover:ring-ink">
                <div className="display text-[32px] text-ink">{pk.credits}</div>
                <div className="text-[13px] font-bold text-ink">{packName(pk, t)}</div>
                <div className="mt-1 text-[12.5px] text-ink-3">
                  {fmt.money(pk.priceEtbCents, 'ETB')} · {fmt.money(pk.priceUsdCents, 'USD')}
                </div>
              </button>
            ))}
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="text-[17px] font-bold text-ink">{t.billing.costs}</h2>
          <dl className="mt-3 divide-y divide-line text-[14px]">
            <div className="flex justify-between py-2">
              <dt className="text-ink-2">{t.billing.textIdeas}</dt>
              <dd className="font-semibold text-ink">{t.billing.dailyAllowance}</dd>
            </div>
            {Object.entries(b.costs).map(([k, v]) => (
              <div key={k} className="flex justify-between py-2">
                <dt className="text-ink-2">{actions[k as CreditAction] ?? k}</dt>
                <dd className="font-semibold tabular text-ink">{t.common.credits(v)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[12px] text-ink-4">{t.billing.refunded}</p>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="px-5 pt-5 text-[17px] font-bold text-ink">{t.billing.history}</h2>
          {b.ledger.length === 0 ? (
            <p className="p-5 text-[14px] text-ink-3">{t.billing.noActivity}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {b.ledger.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{serverText(l.description, fmt.locale)}</span>
                    <span className="text-[12px] text-ink-4">{fmt.dateTime(l.createdAt)}</span>
                  </span>
                  <span className={cn('shrink-0 font-bold tabular', l.amount > 0 ? 'text-pitch' : 'text-ink')}>{l.amount > 0 ? `+${l.amount}` : l.amount}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="overflow-hidden">
          <h2 className="px-5 pt-5 text-[17px] font-bold text-ink">{t.billing.payments}</h2>
          {b.payments.length === 0 ? (
            <p className="p-5 text-[14px] text-ink-3">{t.billing.noPayments}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {b.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13.5px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{serverText(p.description, fmt.locale)}</span>
                    <span className="text-[12px] text-ink-4">
                      {p.provider} · {fmt.shortDate(p.createdAt)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={p.status === 'SUCCEEDED' ? 'lime' : p.status === 'PENDING' ? 'gold' : p.status === 'REFUNDED' ? 'sky' : 'danger'}>{(t.billing.status as Record<string, string>)[p.status] ?? p.status.toLowerCase()}</Badge>
                    <span className="font-bold tabular text-ink">{fmt.money(p.amountCents, p.currency as 'ETB' | 'USD')}</span>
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
        title={t.billing.cancelTitle}
        description={t.billing.cancelBody}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              {t.billing.keepPlan}
            </Button>
            <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
              {t.billing.cancelRenewal}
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
