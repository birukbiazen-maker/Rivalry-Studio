'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type RegisterInput } from '@rivalry/shared';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { RequestVerificationLink } from '@/components/verify-email';
import { api, ApiError } from '@/lib/api';

/** Shown after every sign-up: the same screen whether or not the email already had an account. */
function CheckInbox({ email, onBack }: { email: string; onBack: () => void }) {
  return (
    <>
      <span className="grid size-14 place-items-center rounded-2xl bg-lime text-ink">
        <MailCheck className="size-7" />
      </span>
      <h1 className="display mt-6 text-[52px] text-ink">Check your inbox.</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-3">
        We sent a link to <span className="break-words font-semibold text-ink">{email}</span>. Open it to confirm your email — that signs you in and you can pick your club.
      </p>
      <p className="mt-3 text-[14px] text-ink-3">Already have an account with this email? The message tells you how to sign in instead.</p>
      <div className="mt-8 rounded-2xl bg-paper p-4 ring-1 ring-line">
        <p className="mb-3 text-[14px] font-semibold text-ink">Nothing after a few minutes?</p>
        <RequestVerificationLink email={email} />
      </div>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        Wrong email?{' '}
        <button type="button" onClick={onBack} className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          Start again
        </button>
      </p>
    </>
  );
}

export default function SignupPage() {
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { register, handleSubmit, formState, control, setError: setFieldError } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { acceptTerms: false as unknown as true },
  });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await api('/auth/register', { method: 'POST', body: values, noRefresh: true });
      setSentTo(values.email.trim().toLowerCase());
    } catch (e) {
      if (e instanceof ApiError && e.code === 'username_taken') setFieldError('username', { message: e.message });
      else setError((e as Error).message);
    }
  });

  if (sentTo) return <CheckInbox email={sentTo} onBack={() => setSentTo(null)} />;

  return (
    <>
      <h1 className="display text-[52px] text-ink">Pick a side.</h1>
      <p className="mt-2 text-[15px] text-ink-3">Free forever. Takes 30 seconds — then choose your club and your rivals.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
            {error}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name" htmlFor="displayName" error={formState.errors.displayName?.message}>
            <Input id="displayName" autoComplete="name" placeholder="Abebe K." invalid={!!formState.errors.displayName} {...register('displayName')} />
          </Field>
          <Field label="Username" htmlFor="username" error={formState.errors.username?.message}>
            <Input id="username" autoComplete="username" placeholder="abebe_gunner" invalid={!!formState.errors.username} {...register('username')} />
          </Field>
        </div>
        <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" invalid={!!formState.errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={formState.errors.password?.message} hint="At least 10 characters with letters and numbers.">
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
                    I’ll keep it to football banter — no hate, threats or harassment. I agree to the{' '}
                    <Link href="/terms" target="_blank" className="font-semibold text-ink underline">
                      terms
                    </Link>
                    ,{' '}
                    <Link href="/community-rules" target="_blank" className="font-semibold text-ink underline">
                      community rules
                    </Link>{' '}
                    and{' '}
                    <Link href="/privacy" target="_blank" className="font-semibold text-ink underline">
                      privacy notice
                    </Link>
                    .
                  </>
                }
              />
              {formState.errors.acceptTerms && <p className="mt-1 text-[13px] font-medium text-danger">{formState.errors.acceptTerms.message}</p>}
            </div>
          )}
        />
        <Button type="submit" variant="accent" size="lg" className="w-full" loading={formState.isSubmitting}>
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        Already a member?{' '}
        <Link href="/login" className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          Sign in
        </Link>
      </p>
    </>
  );
}
