'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Logo } from '@/components/brand';
import { LanguageSwitch } from '@/components/language-switch';
import { ContinueWithTelegram, useTelegramConfig } from '@/components/telegram';
import { Button, ButtonLink } from '@/components/ui/button';
import { Dialog } from '@/components/ui/overlay';
import { useT } from '@/i18n/provider';
import { cn } from '@/lib/cn';
import { withNext } from '@/lib/next-path';

/** What someone without an account just reached for. */
export type SignupReason = 'download' | 'publish' | 'share' | 'more' | 'account' | 'full';
interface GuestMode {
  /** Whether the person here has no account: a visitor, or a guest with their one video. */
  guest: boolean;
  ask: (why: SignupReason) => void;
}

const Guest = createContext<GuestMode>({ guest: false, ask: () => undefined });
/** On the video pages: is this someone without an account, and the way to ask them to sign up. */
export const useGuest = () => useContext(Guest);

/** This page, to come back to after signing up. */
function useHere() {
  const pathname = usePathname();
  const [here, setHere] = useState(pathname);
  useEffect(() => setHere(pathname + window.location.search), [pathname]);
  return here;
}

function SignupDialog({ why, open, onClose }: { why: SignupReason; open: boolean; onClose: () => void }) {
  const t = useT().guest;
  const here = useHere();
  const telegram = useTelegramConfig()?.enabled;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      size="sm"
      title={t.dialog[why]}
      description={why === 'full' ? t.full : t.kept}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.notNow}
          </Button>
          <ButtonLink href={withNext('/login', here)} variant="secondary">
            {t.haveAccount}
          </ButtonLink>
          <ButtonLink href={withNext('/signup', here)} variant={telegram ? 'primary' : 'accent'}>
            {telegram ? t.withEmail : t.signUp}
          </ButtonLink>
        </>
      }
    >
      <ul className={cn('space-y-2 pt-2 text-[14.5px] text-ink-2', telegram ? 'pb-4' : 'pb-5')}>
        {[t.gets.download, t.gets.post, t.gets.credits].map((g) => (
          <li key={g} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-pitch" strokeWidth={3} aria-hidden /> {g}
          </li>
        ))}
      </ul>
      {telegram && <ContinueWithTelegram next={here} className="mb-5" />}
    </Dialog>
  );
}

/** The frame around the video pages for people without an account: nothing to navigate to, and a way to sign up. */
export function GuestShell({ children }: { children: ReactNode }) {
  const t = useT();
  const here = useHere();
  const [why, setWhy] = useState<SignupReason>('download');
  const [open, setOpen] = useState(false);
  const ask = useCallback((reason: SignupReason) => {
    setWhy(reason);
    setOpen(true);
  }, []);
  const mode = useMemo(() => ({ guest: true, ask }), [ask]);
  return (
    <Guest.Provider value={mode}>
      <div className="min-h-dvh">
        <header className="sticky top-0 z-30 border-b border-line/80 bg-chalk/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-2 px-3 py-2.5 sm:px-6 lg:px-8">
            <Logo href="/" className="gap-1.5 sm:gap-2" />
            <div className="flex items-center gap-1.5 sm:gap-2">
              <LanguageSwitch />
              <ButtonLink href={withNext('/login', here)} variant="ghost" size="sm" className="hidden sm:inline-flex">
                {t.auth.signup.signIn}
              </ButtonLink>
              <ButtonLink href={withNext('/signup', here)} size="sm">
                {t.guest.signUp}
              </ButtonLink>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1180px] px-4 pb-16 pt-6 sm:px-6 lg:px-8">{children}</main>
        <footer className="mx-auto max-w-[1180px] px-4 pb-10 text-[11.5px] leading-relaxed text-ink-4 sm:px-6 lg:px-8">
          {t.common.disclaimer}{' '}
          <Link href="/terms" className="underline">
            {t.landing.footer.terms}
          </Link>{' '}
          ·{' '}
          <Link href="/privacy" className="underline">
            {t.landing.footer.privacy}
          </Link>
        </footer>
      </div>
      <SignupDialog why={why} open={open} onClose={() => setOpen(false)} />
    </Guest.Provider>
  );
}
