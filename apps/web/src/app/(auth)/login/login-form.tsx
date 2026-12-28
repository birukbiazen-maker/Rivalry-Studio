'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput, safeNextPath } from '@sceneai/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { TelegramFirst, TelegramProblemNote } from '@/components/telegram';
import { useToast } from '@/components/ui/toast';
import { RequestVerificationLink } from '@/components/verify-email';
import { api, ApiError } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { ownVideo, withNext } from '@/lib/next-path';

/** Sign in with Telegram, where it is set up, or with an email address. */
export function LoginForm({ telegram }: { telegram: boolean }) {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  // They came from Telegram, and have an account: this once, their password connects the two.
  const connecting = telegram && params.get('telegram') === 'connect';
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    setUnverified(null);
    try {
      const done = await api<{ telegram?: boolean }>('/auth/login', { method: 'POST', body: { ...values, ...(connecting ? { connectTelegram: true } : {}) }, noRefresh: true });
      if (done.telegram === true) toast({ tone: 'success', title: t.telegram.connected, description: t.telegram.connectedBody });
      if (done.telegram === false) toast({ tone: 'error', title: t.telegram.notConnected, description: t.telegram.notConnectedBody });
      // Whoever was here before (a guest with their video, say) is forgotten, not shown until the answer comes.
      qc.removeQueries({ queryKey: ['me'] });
      router.replace(safeNextPath(params.get('next')) ?? '/home');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'email_unverified') setUnverified(values.email.trim().toLowerCase());
      else setError((e as Error).message);
    }
  });

  return (
    <>
      <h1 className="display text-[52px] text-ink">{connecting ? t.telegram.connectTitle : t.auth.login.title}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{connecting ? t.telegram.connectBody : ownVideo(params.get('next')) ? t.guest.saved : t.auth.login.subtitle}</p>
      <TelegramProblemNote value={params.get('telegram')} className="mt-6" />
      {unverified && (
        <div role="alert" className="mt-8 rounded-2xl bg-gold-50 p-4 ring-1 ring-gold/30">
          <p className="text-[14px] font-semibold text-ink">{t.auth.login.unverifiedTitle}</p>
          <p className="mt-1 text-[14px] text-ink-2">{t.auth.login.unverifiedBody(unverified)}</p>
          <RequestVerificationLink email={unverified} next={params.get('next')} className="mt-3" />
        </div>
      )}
      {telegram && !connecting && <TelegramFirst next={params.get('next')} className="mt-8" />}
      <form onSubmit={onSubmit} className={telegram && !connecting ? 'mt-6 space-y-4' : 'mt-8 space-y-4'} noValidate>
        {error && (
          <div role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
            {error}
          </div>
        )}
        <Field label={t.auth.email} htmlFor="email" error={formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" invalid={!!formState.errors.email} {...register('email')} />
        </Field>
        <Field label={t.auth.password} htmlFor="password" error={formState.errors.password?.message} hint={<Link href="/forgot-password" className="font-semibold text-ink-2 underline">{t.auth.login.forgot}</Link>}>
          <Input id="password" type="password" autoComplete="current-password" invalid={!!formState.errors.password} {...register('password')} />
        </Field>
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={formState.isSubmitting}>
          {t.auth.login.submit}
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        {t.auth.login.newHere}{' '}
        <Link href={withNext('/signup', params.get('next'))} className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          {t.auth.login.createAccount}
        </Link>
      </p>
    </>
  );
}
