import { Suspense } from 'react';
import { telegramReady } from '@/lib/server-telegram';
import { SignupForm } from './signup-form';

export default async function SignupPage() {
  const telegram = await telegramReady();
  return (
    <Suspense>
      <SignupForm telegram={telegram} />
    </Suspense>
  );
}
