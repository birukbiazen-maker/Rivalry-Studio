'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type TelegramNewcomerDto, telegramSignUpSchema, type TelegramSignUpInput } from '@sceneai/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ContinueWithTelegram } from '@/components/telegram';
import { Button } from '@/components/ui/button';
import { Field, Input, Switch } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/primitives';
import { useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { ownVideo, withNext } from '@/lib/next-path';

/** Back from Telegram for the first time: choose how fans will see you, and the account is made. */
export default function TelegramSignUp() {
  const t = useT();
  const w = t.telegram.welcome;
  const router = useRouter();
  const qc = useQueryClient();
  const who = useQuery({ queryKey: ['telegram-newcomer'], queryFn: () => api<TelegramNewcomerDto>('/auth/telegram/newcomer', { noRefresh: true }), retry: false, staleTime: Infinity, gcTime: 0 });
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState, control, reset, setError: setFieldError } = useForm<TelegramSignUpInput>({
    resolver: zodResolver(telegramSignUpSchema),
    defaultValues: { displayName: '', username: '', messages: true, acceptTerms: true },
  });
  useEffect(() => {
    if (who.data) reset({ displayName: who.data.displayName, username: who.data.username, messages: true, acceptTerms: true });
  }, [who.data, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const { next } = await api<{ next: string | null }>('/auth/telegram/sign-up', { method: 'POST', body: values, noRefresh: true });
      // Whoever was here before (a guest with their video) is forgotten, not shown until the answer comes.
      qc.removeQueries({ queryKey: ['me'] });
      router.replace(withNext('/onboarding', next));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'username_taken') setFieldError('username', { message: e.message });
      else setError((e as Error).message);
    }
  });

  if (who.isPending) return <Skeleton className="h-80 rounded-[28px]" />;
  if (!who.data) {
    const expired = who.error instanceof ApiError && who.error.code === 'telegram_expired';
    return (
      <>
        <h1 className="display text-[52px] text-ink">{expired ? w.expiredTitle : t.common.somethingWrong}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{expired ? w.expiredBody : who.error?.message}</p>
        {expired ? (
          <ContinueWithTelegram className="mt-8" />
        ) : (
          <Button size="lg" className="mt-8 w-full" onClick={() => void who.refetch()}>
            {t.common.tryAgain}
          </Button>
        )}
      </>
    );
  }

  return (
    <>
      <h1 className="display text-[52px] text-ink">{w.title}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{ownVideo(who.data.next) ? t.guest.saved : w.subtitle}</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
            {error}
          </div>
        )}
        <Field label={t.auth.signup.displayName} htmlFor="displayName" error={formState.errors.displayName?.message}>
          <Input id="displayName" autoComplete="name" maxLength={40} placeholder={t.auth.signup.displayNamePlaceholder} invalid={!!formState.errors.displayName} {...register('displayName')} />
        </Field>
        <Field label={t.auth.signup.username} htmlFor="username" error={formState.errors.username?.message} hint={w.private}>
          <Input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} invalid={!!formState.errors.username} {...register('username')} />
        </Field>
        <div className="rounded-2xl bg-paper px-4 py-1.5 ring-1 ring-line">
          <Controller control={control} name="messages" render={({ field }) => <Switch label={w.messages} description={w.messagesBody} checked={field.value} onCheckedChange={field.onChange} />} />
        </div>
        <Button type="submit" variant="accent" size="lg" className="w-full" loading={formState.isSubmitting}>
          {w.create}
        </Button>
        <p className="text-[12.5px] leading-relaxed text-ink-3">
          {w.agree}{' '}
          <Link href="/terms" target="_blank" className="font-semibold text-ink underline">
            {t.auth.signup.terms}
          </Link>
          ,{' '}
          <Link href="/community-rules" target="_blank" className="font-semibold text-ink underline">
            {t.auth.signup.rules}
          </Link>{' '}
          {t.auth.signup.and}{' '}
          <Link href="/privacy" target="_blank" className="font-semibold text-ink underline">
            {t.auth.signup.privacy}
          </Link>
          .
        </p>
      </form>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        {w.haveAccount}{' '}
        <Link href={`/login?${new URLSearchParams({ telegram: 'connect', ...(who.data.next ? { next: who.data.next } : {}) })}`} className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          {w.signInOnce}
        </Link>
      </p>
    </>
  );
}
