'use client';

import { CREDIT_ACTION_LABELS, type CreditAction, formatMoney, type MeDto, type PlanDto, REPORT_REASON_LABELS, type ReportReason, type UserSummaryDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Coins, Database, RefreshCw, Search, ShieldCheck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AdminScripts } from '@/components/admin-scripts';
import { SecondStepGate, SecondStepSettings } from '@/components/second-step';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Avatar, Badge, Card, Skeleton, Stat } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';

interface Stats {
  users: { total: number; active24h: number; new7d: number; guests7d: number; guestsJoined7d: number };
  content: { posts24h: number };
  ai: { generations24h: number; generationFailures24h: number; renders24h: number; renderFailures24h: number; costUsd24h: number; creditsSpent24h: number };
  revenue30d: { currency: string; amountCents: number; count: number }[];
  moderation: { openReports: number };
  providers: Record<string, unknown> & { footballSyncs: { key: string; status: string; message: string | null; lastSuccessAt: string | null }[] };
}
interface Report {
  id: string;
  targetType: string;
  reason: ReportReason;
  details: string | null;
  source: string;
  createdAt: string;
  reporter: UserSummaryDto | null;
  targetUser: UserSummaryDto | null;
  content: { kind: string; text: string; status: string; thumbnail: { url: string } | null } | null;
}
type AdminUser = UserSummaryDto & { email: string; role: string; suspended: boolean; credits: number; plan: string; posts: number; reports: number; createdAt: string };

function Overview() {
  const q = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api<Stats>('/admin/stats'), refetchInterval: 30_000 });
  const qc = useQueryClient();
  const toast = useToast();
  const sync = useMutation({
    mutationFn: () => api<{ fixtures: number; standings: number; errors: string[] }>('/football/sync', { method: 'POST' }),
    onSuccess: (r) => {
      toast({ tone: r.errors.length ? 'info' : 'success', title: `Synced ${r.fixtures} fixtures, ${r.standings} table rows`, description: r.errors.join(' · ') || undefined });
      qc.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
    onError: (e) => toast({ tone: 'error', title: 'Sync failed', description: errorMessage(e) }),
  });
  if (q.isLoading) return <Skeleton className="h-72" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data!;
  const prov = s.providers;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5"><Stat label="Fans" value={s.users.total.toLocaleString()} hint={`${s.users.active24h} active today · ${s.users.new7d} new this week · ${s.users.guests7d} tried a video without an account (${s.users.guestsJoined7d} signed up)`} /></Card>
        <Card className="p-5"><Stat label="Posts today" value={s.content.posts24h} /></Card>
        <Card className="p-5"><Stat label="AI jobs today" value={s.ai.generations24h} hint={`${s.ai.generationFailures24h} failed · ${s.ai.renders24h} renders (${s.ai.renderFailures24h} failed)`} /></Card>
        <Card className="p-5"><Stat label="AI cost today" value={`$${s.ai.costUsd24h.toFixed(2)}`} hint={`${s.ai.creditsSpent24h} credits spent`} /></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="text-[15px] font-bold text-ink">Revenue · last 30 days</h3>
          {s.revenue30d.length === 0 ? <p className="mt-2 text-[14px] text-ink-3">No successful payments yet.</p> : (
            <ul className="mt-3 space-y-1.5">
              {s.revenue30d.map((r) => (
                <li key={r.currency} className="flex justify-between text-[14px]">
                  <span className="text-ink-2">{r.count} payments</span>
                  <span className="font-bold text-ink">{formatMoney(r.amountCents, r.currency as 'ETB' | 'USD')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold text-ink">Providers</h3>
            <Button size="sm" variant="secondary" icon={<RefreshCw className="size-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>
              Sync football data
            </Button>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
            {(['text', 'image', 'speech', 'moderation', 'football', 'storage'] as const).map((k) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="capitalize text-ink-3">{k}</dt>
                <dd className="truncate font-semibold text-ink">{String(prov[k])}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-2"><dt className="text-ink-3">Chapa</dt><dd className="font-semibold text-ink">{prov.chapa ? 'enabled' : 'not configured'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-ink-3">Stripe</dt><dd className="font-semibold text-ink">{prov.stripe ? 'enabled' : 'not configured'}</dd></div>
          </dl>
          <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[12.5px]">
            {prov.footballSyncs.map((x) => (
              <li key={x.key} className="flex items-center gap-2">
                {x.status === 'ok' ? <CheckCircle2 className="size-3.5 text-pitch" /> : <XCircle className="size-3.5 text-danger" />}
                <span className="font-semibold text-ink-2">{x.key}</span>
                <span className="text-ink-4">{x.lastSuccessAt ? new Date(x.lastSuccessAt).toLocaleString('en-GB', { timeStyle: 'short', dateStyle: 'short' }) : 'never'}</span>
                {x.message && <span className="truncate text-danger">{x.message}</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Moderation() {
  const toast = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState('OPEN');
  const q = useQuery({ queryKey: ['admin', 'reports', status], queryFn: () => api<Report[]>(`/admin/reports?status=${status}`) });
  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api(`/admin/reports/${id}/resolve`, { method: 'POST', body: { action } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] });
      toast({ tone: 'success', title: 'Report resolved' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Not resolved', description: errorMessage(e) }),
  });
  return (
    <div className="space-y-4">
      <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-56">
        <option value="OPEN">Open</option>
        <option value="ACTIONED">Actioned</option>
        <option value="DISMISSED">Dismissed</option>
      </Select>
      {q.isLoading ? <Skeleton className="h-60" /> : q.error ? <ErrorState error={q.error} /> : !q.data?.length ? (
        <EmptyState art={<ShieldCheck className="mx-auto size-16 text-pitch" />} title="Queue is clear" body="No reports waiting. The terraces are behaving." />
      ) : (
        q.data.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={r.source === 'automated' ? 'gold' : 'flare'}>{r.source === 'automated' ? 'Auto-flagged' : 'User report'}</Badge>
              <Badge tone="danger">{REPORT_REASON_LABELS[r.reason] ?? r.reason}</Badge>
              <Badge>{r.targetType}</Badge>
              {r.content && <Badge tone={r.content.status === 'PUBLISHED' ? 'neutral' : 'ink'}>{r.content.status.toLowerCase()}</Badge>}
              <span className="ml-auto text-[12px] text-ink-4">{new Date(r.createdAt).toLocaleString('en-GB')}</span>
            </div>
            <div className="mt-3 flex gap-3">
              {r.content?.thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.content.thumbnail.url} alt="" className="size-20 rounded-xl object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-line text-[14px] text-ink">{r.content?.text || <em className="text-ink-4">(no text)</em>}</p>
                {r.details && <p className="mt-1 text-[12.5px] text-ink-3">Note: {r.details}</p>}
                <p className="mt-2 text-[12px] text-ink-4">
                  Author: {r.targetUser ? <Link href={`/u/${r.targetUser.username}`} className="font-semibold underline">@{r.targetUser.username}</Link> : '—'} · Reporter: {r.reporter ? `@${r.reporter.username}` : 'system'}
                </p>
              </div>
            </div>
            {status === 'OPEN' && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                <Button size="sm" variant="secondary" onClick={() => resolve.mutate({ id: r.id, action: 'dismiss' })}>Dismiss</Button>
                <Button size="sm" variant="primary" onClick={() => resolve.mutate({ id: r.id, action: 'remove_content' })}>Remove content</Button>
                <Button size="sm" variant="danger" onClick={() => resolve.mutate({ id: r.id, action: 'suspend_user' })}>Remove & suspend</Button>
              </div>
            )}
          </Card>
        ))
      )}
    </div>
  );
}

function Users({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [term, setTerm] = useState('');
  const [granting, setGranting] = useState<AdminUser | null>(null);
  const [amount, setAmount] = useState(50);
  const [reason, setReason] = useState('Goodwill credit');
  const q = useQuery({ queryKey: ['admin', 'users', term], queryFn: () => api<{ items: AdminUser[] }>(`/admin/users${term ? `?q=${encodeURIComponent(term)}` : ''}`) });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api(`/admin/users/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast({ tone: 'success', title: 'User updated' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Not updated', description: errorMessage(e) }),
  });
  const grant = useMutation({
    mutationFn: () => api<{ balance: number }>('/admin/credits', { method: 'POST', body: { userId: granting!.id, amount, reason } }),
    onSuccess: (r) => {
      setGranting(null);
      qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      toast({ tone: 'success', title: `Balance is now ${r.balance}` });
    },
    onError: (e) => toast({ tone: 'error', title: 'Not adjusted', description: errorMessage(e) }),
  });
  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
        <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search username, email or name" className="pl-10" aria-label="Search users" />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13.5px]">
          <thead className="bg-chalk text-left text-[11.5px] font-bold uppercase tracking-wider text-ink-3">
            <tr>
              <th className="px-4 py-2.5">Fan</th>
              <th className="px-2 py-2.5">Plan</th>
              <th className="px-2 py-2.5 text-right">Credits</th>
              <th className="px-2 py-2.5 text-right">Posts</th>
              <th className="px-2 py-2.5 text-right">Reports</th>
              <th className="px-2 py-2.5">Role</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.items.map((u) => (
              <tr key={u.id} className="border-t border-line">
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar src={u.avatarUrl} name={u.displayName} size={30} />
                    <div className="min-w-0">
                      <Link href={`/u/${u.username}`} className="block truncate font-bold text-ink hover:underline">{u.displayName}</Link>
                      <span className="block truncate text-[12px] text-ink-4">{u.email ?? 'Signs in with Telegram'}</span>
                    </div>
                    {u.suspended && <Badge tone="danger">Suspended</Badge>}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-ink-2">{u.plan}</td>
                <td className="px-2 py-2.5 text-right tabular">{u.credits}</td>
                <td className="px-2 py-2.5 text-right tabular">{u.posts}</td>
                <td className={cn('px-2 py-2.5 text-right tabular', u.reports > 0 && 'font-bold text-danger')}>{u.reports}</td>
                <td className="px-2 py-2.5">
                  {isAdmin ? (
                    <Select aria-label={`Role for ${u.username}`} value={u.role} onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value } })} className="h-9 w-32 text-[13px]">
                      <option value="USER">User</option>
                      <option value="MODERATOR">Moderator</option>
                      <option value="ADMIN">Admin</option>
                    </Select>
                  ) : (
                    u.role.toLowerCase()
                  )}
                </td>
                <td className="px-4 py-2.5 text-right">
                  {isAdmin && (
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" icon={<Coins className="size-3.5" />} onClick={() => setGranting(u)}>Credits</Button>
                      <Button size="sm" variant={u.suspended ? 'secondary' : 'danger'} onClick={() => update.mutate({ id: u.id, body: { suspended: !u.suspended } })}>
                        {u.suspended ? 'Restore' : 'Suspend'}
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Dialog
        open={!!granting}
        onOpenChange={(o) => !o && setGranting(null)}
        size="sm"
        title={`Adjust credits for @${granting?.username}`}
        description="Recorded as an immutable ledger entry with your name and reason."
        footer={<Button loading={grant.isPending} onClick={() => grant.mutate()}>Apply</Button>}
      >
        <div className="space-y-3 pb-4">
          <Field label="Amount (negative to deduct)" htmlFor="g-amt"><Input id="g-amt" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
          <Field label="Reason" htmlFor="g-reason"><Input id="g-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

function Pricing() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'pricing'], queryFn: () => api<{ plans: PlanDto[]; costs: { action: string; credits: number }[]; packs: { code: string; name: string; credits: number }[] }>('/admin/pricing') });
  const [edits, setEdits] = useState<Record<string, Record<string, number>>>({});
  const savePlan = useMutation({
    mutationFn: (code: string) => api(`/admin/plans/${code}`, { method: 'PATCH', body: edits[code] }),
    onSuccess: (_d, code) => {
      setEdits((e) => ({ ...e, [code]: {} }));
      qc.invalidateQueries({ queryKey: ['admin', 'pricing'] });
      qc.invalidateQueries({ queryKey: ['plans'] });
      toast({ tone: 'success', title: 'Plan updated', description: 'Change recorded in the audit log.' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Not saved', description: errorMessage(e) }),
  });
  const saveCost = useMutation({
    mutationFn: ({ action, credits }: { action: string; credits: number }) => api(`/admin/costs/${action}`, { method: 'PATCH', body: { credits } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'pricing'] });
      toast({ tone: 'success', title: 'Cost updated' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Not saved', description: errorMessage(e) }),
  });
  if (q.isLoading) return <Skeleton className="h-72" />;
  if (q.error) return <ErrorState error={q.error} />;
  const fields: [string, string, (p: PlanDto) => number][] = [
    ['priceEtbCents', 'ETB / month (cents)', (p) => p.priceEtbCents],
    ['priceUsdCents', 'USD / month (cents)', (p) => p.priceUsdCents],
    ['monthlyCredits', 'Monthly credits', (p) => p.limits.monthlyCredits],
    ['dailyTextGenerations', 'Daily text generations', (p) => p.limits.dailyTextGenerations],
    ['dailyVideoSearches', 'Daily YouTube searches', (p) => p.limits.dailyVideoSearches],
    ['maxVideoSeconds', 'Max video seconds', (p) => p.limits.maxVideoSeconds],
  ];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        {q.data!.plans.map((p) => (
          <Card key={p.code} className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-ink">{p.name}</h3>
              <Badge>{p.code}</Badge>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {fields.map(([key, label, get]) => (
                <Field key={key} label={label} htmlFor={`${p.code}-${key}`}>
                  <Input id={`${p.code}-${key}`} type="number" min={0} defaultValue={get(p)} onChange={(e) => setEdits((ed) => ({ ...ed, [p.code]: { ...(ed[p.code] ?? {}), [key]: Number(e.target.value) } }))} />
                </Field>
              ))}
            </div>
            <div className="flex justify-end">
              <Button size="sm" disabled={!Object.keys(edits[p.code] ?? {}).length} loading={savePlan.isPending && savePlan.variables === p.code} onClick={() => savePlan.mutate(p.code)}>
                Save {p.name}
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <Card className="p-5">
        <h3 className="text-[16px] font-bold text-ink">Credit costs</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {q.data!.costs.map((c) => (
            <form
              key={c.action}
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const v = Number(new FormData(e.currentTarget).get('credits'));
                saveCost.mutate({ action: c.action, credits: v });
              }}
            >
              <div className="flex-1">
                <Field label={CREDIT_ACTION_LABELS[c.action as CreditAction] ?? c.action} htmlFor={`cost-${c.action}`}>
                  <Input id={`cost-${c.action}`} name="credits" type="number" min={0} defaultValue={c.credits} />
                </Field>
              </div>
              <Button size="sm" variant="secondary" type="submit">Save</Button>
            </form>
          ))}
        </div>
      </Card>
    </div>
  );
}

function Jobs() {
  const q = useQuery({ queryKey: ['admin', 'jobs'], queryFn: () => api<{ generations: { id: string; type: string; status: string; user: string; provider: string | null; costUsd: number; credits: number; error: string | null; createdAt: string }[]; renders: { id: string; status: string; user: string; progress: number; credits: number; error: string | null; createdAt: string }[] }>('/admin/jobs'), refetchInterval: 10_000 });
  if (q.isLoading) return <Skeleton className="h-72" />;
  if (q.error) return <ErrorState error={q.error} />;
  const tone = (s: string) => (s === 'SUCCEEDED' ? 'lime' : s === 'FAILED' ? 'danger' : s === 'CANCELLED' ? 'neutral' : 'gold') as 'lime';
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card className="overflow-hidden">
        <h3 className="px-4 pt-4 text-[15px] font-bold text-ink">Generation jobs</h3>
        <ul className="mt-2 divide-y divide-line text-[13px]">
          {q.data!.generations.map((g) => (
            <li key={g.id} className="flex items-center gap-2 px-4 py-2">
              <Badge tone={tone(g.status)}>{g.status.toLowerCase()}</Badge>
              <span className="font-semibold text-ink">{g.type}</span>
              <span className="text-ink-3">@{g.user}</span>
              <span className="ml-auto text-ink-4">{g.provider ?? '—'} · ${g.costUsd.toFixed(3)} · {g.credits}cr</span>
              {g.error && <AlertTriangle className="size-4 text-danger" aria-label={g.error} />}
            </li>
          ))}
        </ul>
      </Card>
      <Card className="overflow-hidden">
        <h3 className="px-4 pt-4 text-[15px] font-bold text-ink">Render jobs</h3>
        <ul className="mt-2 divide-y divide-line text-[13px]">
          {q.data!.renders.map((r) => (
            <li key={r.id} className="flex items-center gap-2 px-4 py-2">
              <Badge tone={tone(r.status)}>{r.status.toLowerCase()}</Badge>
              <span className="text-ink-3">@{r.user}</span>
              <span className="tabular text-ink-2">{r.progress}%</span>
              <span className="ml-auto text-ink-4">{r.credits}cr · {new Date(r.createdAt).toLocaleTimeString('en-GB')}</span>
              {r.error && <AlertTriangle className="size-4 text-danger" aria-label={r.error} />}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Payments() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'payments'], queryFn: () => api<{ id: string; user: string; provider: string; status: string; amountCents: number; currency: string; description: string; createdAt: string }[]>('/admin/payments') });
  const refund = useMutation({
    mutationFn: (id: string) => api(`/admin/payments/${id}/refund`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'payments'] });
      toast({ tone: 'success', title: 'Refunded', description: 'Credits granted by this payment were reversed.' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Refund failed', description: errorMessage(e) }),
  });
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data?.length) return <EmptyState title="No payments yet" body="Payments appear here once Chapa or Stripe is configured and fans check out." />;
  return (
    <Card className="divide-y divide-line">
      {q.data.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
          <Badge tone={p.status === 'SUCCEEDED' ? 'lime' : p.status === 'PENDING' ? 'gold' : 'neutral'}>{p.status.toLowerCase()}</Badge>
          <span className="font-semibold text-ink">{p.description}</span>
          <span className="text-ink-3">@{p.user} · {p.provider}</span>
          <span className="ml-auto font-bold tabular">{formatMoney(p.amountCents, p.currency as 'ETB')}</span>
          {p.status === 'SUCCEEDED' && <Button size="sm" variant="danger" loading={refund.isPending && refund.variables === p.id} onClick={() => refund.mutate(p.id)}>Refund</Button>}
        </div>
      ))}
    </Card>
  );
}

function Audit() {
  const [filter, setFilter] = useState('');
  const q = useQuery({ queryKey: ['admin', 'audit', filter], queryFn: () => api<{ id: string; actorId: string | null; action: string; targetType: string | null; targetId: string | null; metadata: unknown; createdAt: string }[]>(`/admin/audit${filter ? `?action=${filter}` : ''}`) });
  return (
    <div className="space-y-3">
      <Select aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-64">
        <option value="">All actions</option>
        <option value="auth">Auth</option>
        <option value="admin">Admin</option>
        <option value="moderation">Moderation</option>
        <option value="billing">Billing</option>
        <option value="video">Video</option>
        <option value="user">User</option>
      </Select>
      {q.isLoading ? <Skeleton className="h-60" /> : (
        <Card className="divide-y divide-line font-mono text-[12px]">
          {q.data?.map((a) => (
            <div key={a.id} className="flex flex-wrap gap-x-3 gap-y-1 px-4 py-2">
              <span className="text-ink-4">{new Date(a.createdAt).toLocaleString('en-GB')}</span>
              <span className="font-bold text-ink">{a.action}</span>
              <span className="text-ink-3">{a.targetType}:{a.targetId?.slice(-8)}</span>
              <span className="text-ink-4">by {a.actorId?.slice(-8) ?? 'system'}</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

function Tools({ me }: { me: MeDto }) {
  const isAdmin = me.role === 'ADMIN';
  const tabs = [
    { key: 'overview', label: 'Overview', show: true },
    { key: 'moderation', label: 'Moderation', show: true },
    { key: 'users', label: 'Users', show: true },
    { key: 'pricing', label: 'Pricing', show: isAdmin },
    { key: 'scripts', label: 'Scripts', show: isAdmin },
    { key: 'jobs', label: 'Jobs', show: isAdmin },
    { key: 'payments', label: 'Payments', show: isAdmin },
    { key: 'audit', label: 'Audit log', show: isAdmin },
    { key: 'second-step', label: 'Second step', show: true },
  ].filter((t) => t.show);
  const [tab, setTab] = useState('overview');
  return (
    <>
      <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} type="button" onClick={() => setTab(t.key)} className={cn('shrink-0 rounded-full px-4 py-2 text-[13.5px] font-bold transition', tab === t.key ? 'bg-ink text-chalk' : 'text-ink-3 hover:bg-ink/5 hover:text-ink')}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'moderation' && <Moderation />}
      {tab === 'users' && <Users isAdmin={isAdmin} />}
      {tab === 'pricing' && <Pricing />}
      {tab === 'scripts' && <AdminScripts />}
      {tab === 'jobs' && <Jobs />}
      {tab === 'payments' && <Payments />}
      {tab === 'audit' && <Audit />}
      {tab === 'second-step' && <SecondStepSettings me={me} />}
    </>
  );
}

export default function AdminPage() {
  const me = useMe().data;
  if (!me) return <Skeleton className="h-72" />;
  if (me.role === 'USER') return <EmptyState art={<Database className="mx-auto size-14 text-ink-4" />} title="Staff only" body="This area is for SceneAi moderators and admins." />;
  return (
    <div className="space-y-6">
      <div>
        <div className="eyebrow text-pitch">Staff</div>
        <h1 className="display mt-1 text-[44px] text-ink">Admin</h1>
      </div>
      <SecondStepGate me={me}>
        <Tools me={me} />
      </SecondStepGate>
    </div>
  );
}
