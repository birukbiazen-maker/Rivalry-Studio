'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type RegisterInput, safeNextPath } from '@sceneai/shared';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { TelegramFirst } from '@/components/telegram';
import { RequestVerificationLink } from '@/components/verify-email';
import { api, ApiError } from '@/lib/api';
import { useFormat, useT } from '@/i18n/provider';
import { ownVideo, withNext } from '@/lib/next-path';

/** Shown after every sign-up: the same screen whether or not the email already had an account. */
function CheckInbox({ email, next, onBack }: { email: string; next: string | null; onBack: () => void }) {
  const t = useT();
  return (
    <>
      <span className="grid size-14 place-items-center rounded-2xl bg-lime text-ink">
        <MailCheck className="size-7" />
      </span>
      <h1 className="display mt-6 text-[52px] text-ink">{t.auth.inbox.title}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-3">
        {t.auth.inbox.body(email)}
      </p>
      <p className="mt-3 text-[14px] text-ink-3">{t.auth.inbox.alreadyHave}</p>
      <div className="mt-8 rounded-2xl bg-paper p-4 ring-1 ring-line">
        <p className="mb-3 text-[14px] font-semibold text-ink">{t.auth.inbox.nothingYet}</p>
        <RequestVerificationLink email={email} next={next} />
      </div>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        {t.auth.inbox.wrongEmail}{' '}
        <button type="button" onClick={onBack} className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          {t.auth.inbox.startAgain}
        </button>
      </p>
    </>
  );
}

/** Sign up with Telegram, where it is set up, or with an email address. */
export function SignupForm({ telegram }: { telegram: boolean }) {
  const fmt = useFormat();
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Where they were heading (a reply to a shared post): kept through the confirmation email.
  const next = safeNextPath(useSearchParams().get('next'));
  const { register, handleSubmit, formState, control, setError: setFieldError } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { acceptTerms: false as unknown as true },
  });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await api('/auth/register', { method: 'POST', body: { ...values, next: next ?? undefined }, noRefresh: true });
      setSentTo(values.email.trim().toLowerCase());
    } catch (e) {
      if (e instanceof ApiError && e.code === 'username_taken') setFieldError('username', { message: e.message });
      else setError((e as Error).message);
    }
  });

  if (sentTo) return <CheckInbox email={sentTo} next={next} onBack={() => setSentTo(null)} />;

  return (
    <>
      <h1 className="display text-[52px] text-ink">{t.auth.signup.title}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{ownVideo(next) ? t.guest.saved : t.auth.signup.subtitle}</p>
      {telegram && <TelegramFirst next={next} className="mt-8" />}
      <form onSubmit={onSubmit} className={telegram ? 'mt-6 space-y-4' : 'mt-8 space-y-4'} noValidate>
        {error && (
          <div role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
            {error}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.auth.signup.displayName} htmlFor="displayName" error={formState.errors.displayName?.message}>
            <Input id="displayName" autoComplete="name" placeholder={t.auth.signup.displayNamePlaceholder} invalid={!!formState.errors.displayName} {...register('displayName')} />
          </Field>
          <Field label={t.auth.signup.username} htmlFor="username" error={formState.errors.username?.message}>
            <Input id="username" autoComplete="username" placeholder="abebe_gunner" invalid={!!formState.errors.username} {...register('username')} />
          </Field>
        </div>
        <Field label={t.auth.email} htmlFor="email" error={formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" invalid={!!formState.errors.email} {...register('email')} />
        </Field>
        <Field label={t.auth.password} htmlFor="password" error={formState.errors.password?.message} hint={t.auth.passwordHint}>
          <Input id="password" type="password" autoComplete="new-password" invalid={!!formState.errors.password} {...register('password')} />
        </Field>
        <Controller
          control={control}
          name="acceptTerms"
          render={({ field }) => (
            <div>
              <Checkbox
                checked={!!field.value}
                onChange={(v) => field.onChange(v)}
                label={
                  <>
                    {t.auth.signup.consentStart}{' '}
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
                  </>
                }
              />
              {formState.errors.acceptTerms && <p className="mt-1 text-[13px] font-medium text-danger">{fmt.validation(formState.errors.acceptTerms.message)}</p>}
            </div>
          )}
        />
        <Button type="submit" variant="accent" size="lg" className="w-full" loading={formState.isSubmitting}>
          {t.auth.signup.submit}
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        {t.auth.signup.haveAccount}{' '}
        <Link href={withNext('/login', next)} className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          {t.auth.signup.signIn}
        </Link>
      </p>
    </>
  );
}
