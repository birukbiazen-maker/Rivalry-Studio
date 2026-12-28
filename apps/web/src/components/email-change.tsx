'use client';

import type { MeDto } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errorMessage, useToast } from '@/components/ui/toast';
import { ConfirmWithTelegram } from '@/components/telegram';
import { ResendVerificationButton } from '@/components/verify-email';
import { api, ApiError } from '@/lib/api';
import { useT } from '@/i18n/provider';

/**
 * Settings block: current address, a pending change, and the change form. It asks for the
 * password, or, from someone who signs in with Telegram, for a fresh confirmation there.
 */
export function EmailSettings({ me, confirmed }: { me: MeDto; confirmed: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT();
  const [form, setForm] = useState({ newEmail: '', password: '' });
  const [expired, setExpired] = useState(false);
  const mayAsk = me.hasPassword || (confirmed && !expired);
  const refresh = () => qc.invalidateQueries({ queryKey: ['me'] });
  const request = useMutation({
    mutationFn: () => api<{ pendingEmail: string }>('/auth/email-change', { method: 'POST', body: { newEmail: form.newEmail, ...(me.hasPassword ? { password: form.password } : {}) } }),
    onSuccess: (r) => {
      setForm({ newEmail: '', password: '' });
      void refresh();
      toast({ tone: 'success', title: t.emailChange.checkInbox, description: t.emailChange.checkInboxBody(r.pendingEmail) });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'confirm_with_telegram') setExpired(true);
      toast({ tone: 'error', title: t.emailChange.notChanged, description: errorMessage(e) });
    },
  });
  const withdraw = useMutation({
    mutationFn: () => api('/auth/email-change/withdraw', { method: 'POST' }),
    onSuccess: () => void refresh(),
    onError: (e) => toast({ tone: 'error', title: t.emailChange.couldNotCancel, description: errorMessage(e) }),
  });

  return (
    <div className="space-y-4">
      <p className="text-[14px] text-ink-2">
        {me.email ? t.emailChange.signedInAs(me.email) : t.telegram.email.none}
        {me.email && me.emailVerified && t.emailChange.confirmed}
        {me.email && !me.emailVerified && (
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
            {me.email ? t.emailChange.waiting(me.pendingEmail) : t.telegram.email.waiting(me.pendingEmail)}
          </p>
          <Button variant="ghost" size="sm" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>
            {t.emailChange.cancelChange}
          </Button>
        </div>
      )}
      {mayAsk ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            request.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={me.email ? t.emailChange.newEmail : t.telegram.email.yours} htmlFor="email-new">
              <Input id="email-new" type="email" autoComplete="email" inputMode="email" value={form.newEmail} onChange={(e) => setForm((f) => ({ ...f, newEmail: e.target.value }))} />
            </Field>
            {me.hasPassword && (
              <Field label={t.auth.currentPassword} htmlFor="email-pw" hint={t.emailChange.confirmItsYou}>
                <Input id="email-pw" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
              </Field>
            )}
          </div>
          <p className="text-[13px] text-ink-3">{me.email ? t.emailChange.explain : t.telegram.email.explain}</p>
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!form.newEmail.includes('@') || (me.hasPassword && !form.password)} loading={request.isPending}>
              {me.email ? t.emailChange.submit : t.telegram.email.add}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] text-ink-3">{t.telegram.email.first}</p>
          <ConfirmWithTelegram what="email" />
        </div>
      )}
    </div>
  );
}
