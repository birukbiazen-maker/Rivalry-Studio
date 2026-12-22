'use client';

import type { MeDto } from '@rivalry/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage, useToast } from '@/components/ui/toast';
import { ResendVerificationButton } from '@/components/verify-email';
import { api } from '@/lib/api';

/** Settings block: current address, a pending change, and the change form (password re-check). */
export function EmailSettings({ me }: { me: MeDto }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ newEmail: '', password: '' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['me'] });
  const request = useMutation({
    mutationFn: () => api<{ pendingEmail: string }>('/auth/email-change', { method: 'POST', body: form }),
    onSuccess: (r) => {
      setForm({ newEmail: '', password: '' });
      void refresh();
      toast({ tone: 'success', title: 'Check your new inbox', description: `Open the link we sent to ${r.pendingEmail} to finish.` });
    },
    onError: (e) => toast({ tone: 'error', title: 'Email not changed', description: errorMessage(e) }),
  });
  const withdraw = useMutation({
    mutationFn: () => api('/auth/email-change/withdraw', { method: 'POST' }),
    onSuccess: () => void refresh(),
    onError: (e) => toast({ tone: 'error', title: 'Couldn’t cancel', description: errorMessage(e) }),
  });

  return (
    <div className="space-y-4">
      <p className="text-[14px] text-ink-2">
        Signed in as <span className="break-words font-semibold text-ink">{me.email}</span>
        {me.emailVerified ? ' (confirmed).' : (
          <>
            {' '}(not confirmed). <ResendVerificationButton />
          </>
        )}
      </p>
      {me.pendingEmail && (
        <div role="status" className="flex flex-wrap items-start gap-3 rounded-2xl bg-lime/25 p-4 ring-1 ring-lime-600/30">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-ink" />
          <p className="min-w-0 flex-1 text-[14px] text-ink-2">
            Waiting for <span className="break-words font-semibold text-ink">{me.pendingEmail}</span> to confirm. Open the link we sent there within 24 hours. Your current address stays in use until then.
          </p>
          <Button variant="ghost" size="sm" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>
            Cancel change
          </Button>
        </div>
      )}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          request.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New email" htmlFor="email-new">
            <Input id="email-new" type="email" autoComplete="email" inputMode="email" value={form.newEmail} onChange={(e) => setForm((f) => ({ ...f, newEmail: e.target.value }))} />
          </Field>
          <Field label="Current password" htmlFor="email-pw" hint="To confirm it’s you">
            <Input id="email-pw" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
          </Field>
        </div>
        <p className="text-[13px] text-ink-3">We’ll email a link to the new address and let your current address know, with a way to cancel. When you confirm, every other device is signed out.</p>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={!form.newEmail.includes('@') || !form.password} loading={request.isPending}>
            Change email
          </Button>
        </div>
      </form>
    </div>
  );
}
