'use client';

import type { MeDto } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage, useToast } from '@/components/ui/toast';
import { ResendVerificationButton } from '@/components/verify-email';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';

/** Settings block: current address, a pending change, and the change form (password re-check). */
export function EmailSettings({ me }: { me: MeDto }) {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT();
  const [form, setForm] = useState({ newEmail: '', password: '' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['me'] });
  const request = useMutation({
    mutationFn: () => api<{ pendingEmail: string }>('/auth/email-change', { method: 'POST', body: form }),
    onSuccess: (r) => {
      setForm({ newEmail: '', password: '' });
      void refresh();
      toast({ tone: 'success', title: t.emailChange.checkInbox, description: t.emailChange.checkInboxBody(r.pendingEmail) });
    },
    onError: (e) => toast({ tone: 'error', title: t.emailChange.notChanged, description: errorMessage(e) }),
  });
  const withdraw = useMutation({
    mutationFn: () => api('/auth/email-change/withdraw', { method: 'POST' }),
    onSuccess: () => void refresh(),
    onError: (e) => toast({ tone: 'error', title: t.emailChange.couldNotCancel, description: errorMessage(e) }),
  });

  return (
    <div className="space-y-4">
      <p className="text-[14px] text-ink-2">
        {t.emailChange.signedInAs(me.email)}
        {me.emailVerified ? t.emailChange.confirmed : (
          <>
            {' '}
            {t.emailChange.notConfirmed} <ResendVerificationButton />
          </>
        )}
      </p>
      {me.pendingEmail && (
        <div role="status" className="flex flex-wrap items-start gap-3 rounded-2xl bg-lime/25 p-4 ring-1 ring-lime-600/30">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-ink" />
          <p className="min-w-48 flex-1 text-[14px] text-ink-2">
            {t.emailChange.waiting(me.pendingEmail)}
          </p>
          <Button variant="ghost" size="sm" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>
            {t.emailChange.cancelChange}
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
          <Field label={t.emailChange.newEmail} htmlFor="email-new">
            <Input id="email-new" type="email" autoComplete="email" inputMode="email" value={form.newEmail} onChange={(e) => setForm((f) => ({ ...f, newEmail: e.target.value }))} />
          </Field>
          <Field label={t.auth.currentPassword} htmlFor="email-pw" hint={t.emailChange.confirmItsYou}>
            <Input id="email-pw" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
          </Field>
        </div>
        <p className="text-[13px] text-ink-3">{t.emailChange.explain}</p>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={!form.newEmail.includes('@') || !form.password} loading={request.isPending}>
            {t.emailChange.submit}
          </Button>
        </div>
      </form>
    </div>
  );
}
