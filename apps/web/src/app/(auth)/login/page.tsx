'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@rivalry/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { api } from '@/lib/api';

function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/home';
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await api('/auth/login', { method: 'POST', body: values, noRefresh: true });
      await qc.invalidateQueries({ queryKey: ['me'] });
      router.replace(safeNext(params.get('next')));
    } catch (e) {
      setError((e as Error).message);
    }
  });

  return (
    <>
      <h1 className="display text-[52px] text-ink">Welcome back.</h1>
      <p className="mt-2 text-[15px] text-ink-3">Your rivals have been busy. Time to answer back.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        {error && (
          <div role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">
            {error}
          </div>
        )}
        <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" invalid={!!formState.errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={formState.errors.password?.message} hint={<Link href="/forgot-password" className="font-semibold text-ink-2 underline">Forgot your password?</Link>}>
          <Input id="password" type="password" autoComplete="current-password" invalid={!!formState.errors.password} {...register('password')} />
        </Field>
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={formState.isSubmitting}>
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-[14px] text-ink-3">
        New to Rivalry?{' '}
        <Link href="/signup" className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          Create an account
        </Link>
      </p>
    </>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
