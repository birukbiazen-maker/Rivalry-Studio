import { Suspense } from 'react';
import { telegramReady } from '@/lib/server-telegram';
import { LoginForm } from './login-form';

export default async function LoginPage() {
  const telegram = await telegramReady();
  return (
    <Suspense>
      <LoginForm telegram={telegram} />
    </Suspense>
  );
}
