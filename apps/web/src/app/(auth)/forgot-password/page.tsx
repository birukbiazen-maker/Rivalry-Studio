'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';

export default function ForgotPassword() {
  const t = useT();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <h1 className="display text-[52px] text-ink">{t.auth.forgot.title}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{t.auth.forgot.subtitle}</p>
      {sent ? (
        <div role="status" className="mt-8 rounded-2xl bg-lime-50 p-5 text-[15px] text-ink ring-1 ring-lime/60">
          {t.auth.forgot.sent(email)}
        </div>
      ) : (
        <form
          className="mt-8 space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            setLoading(true);
            setError(null);
            try {
              await api('/auth/forgot', { method: 'POST', body: { email }, noRefresh: true });
              setSent(true);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setLoading(false);
            }
          }}
        >
          {error && <p role="alert" className="rounded-xl bg-danger-50 px-4 py-3 text-[14px] font-medium text-danger">{error}</p>}
          <Field label={t.auth.email} htmlFor="email">
            <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!email.includes('@')}>
            {t.auth.forgot.submit}
          </Button>
        </form>
      )}
      <p className="mt-6 text-center text-[14px] text-ink-3">
        <Link href="/login" className="font-bold text-ink underline decoration-lime decoration-[3px] underline-offset-4">
          {t.auth.forgot.back}
        </Link>
      </p>
    </>
  );
}
