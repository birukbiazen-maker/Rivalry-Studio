'use client';

import { passwordSchema } from '@rivalry/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';

function ResetForm() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  if (!token) {
    return (
      <p className="mt-8 rounded-xl bg-danger-50 px-4 py-3 text-[14px] text-danger">
        This link is missing its token. <Link href="/forgot-password" className="font-bold underline">Request a new one</Link>.
      </p>
    );
  }
  return (
    <form
      className="mt-8 space-y-4"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const check = passwordSchema.safeParse(password);
        if (!check.success) return setError(check.error.issues[0]?.message ?? 'Choose a stronger password');
        setLoading(true);
        setError(null);
        try {
          await api('/auth/reset', { method: 'POST', body: { token, password }, noRefresh: true });
          toast({ tone: 'success', title: 'Password updated', description: 'Sign in with your new password.' });
          router.replace('/login');
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setLoading(false);
        }
      }}
    >
      {error && <p role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">{error}</p>}
      <Field label="New password" htmlFor="password" hint="At least 10 characters with letters and numbers.">
        <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={loading}>
        Set new password
      </Button>
    </form>
  );
}

export default function ResetPassword() {
  return (
    <>
      <h1 className="display text-[52px] text-ink">New password.</h1>
      <p className="mt-2 text-[15px] text-ink-3">You’ll be signed out everywhere else for safety.</p>
      <Suspense>
        <ResetForm />
      </Suspense>
    </>
  );
}
