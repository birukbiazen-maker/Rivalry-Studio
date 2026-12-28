'use client';

import { type MeDto, safeNextPath, TELEGRAM_CONFIRMS, TELEGRAM_PROBLEMS, type TelegramConfigDto, type TelegramLinkDto, type TelegramConfirm, type TelegramProblem } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Switch } from '@/components/ui/form';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';

/** Telegram's colour, dark enough for white text. */
const BLUE = 'bg-[#1c6ea4] text-white hover:bg-[#175d8b]';

/** Leaves for Telegram; the page stays busy until the browser has gone. */
function useTelegramTrip(path: string) {
  const toast = useToast();
  const t = useT().telegram;
  const [away, setAway] = useState(false);
  // Coming back with the browser's Back button shows this very page again: ready for another try.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setAway(false);
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  const go = async (body: object, onError?: (e: unknown) => boolean) => {
    setAway(true);
    try {
      const { url } = await api<{ url: string }>(path, { method: 'POST', body });
      window.location.assign(url);
    } catch (e) {
      setAway(false);
      if (!onError?.(e)) toast({ tone: 'error', title: t.couldNotOpen, description: errorMessage(e) });
    }
  };
  return { away, go };
}

/** One tap to sign in or sign up. */
export function ContinueWithTelegram({ next, className }: { next?: string | null; className?: string }) {
  const t = useT().telegram;
  const { away, go } = useTelegramTrip('/auth/telegram/start');
  return (
    <Button size="lg" className={cn('w-full', BLUE, className)} loading={away} icon={<Send className="size-5" aria-hidden />} onClick={() => void go({ next: safeNextPath(next) ?? undefined })}>
      {away ? t.opening : t.continue}
    </Button>
  );
}

/** The first choice on the sign-up and sign-in pages, above the email form. */
export function TelegramFirst({ next, className }: { next?: string | null; className?: string }) {
  const t = useT().telegram;
  return (
    <div className={className}>
      <ContinueWithTelegram next={next} />
      <p className="mt-2 text-center text-[13px] text-ink-3">{t.noPassword}</p>
      <div className="mt-6 flex items-center gap-3 text-[13px] font-semibold text-ink-3">
        <span className="h-px flex-1 bg-line-2" /> {t.orEmail} <span className="h-px flex-1 bg-line-2" />
      </div>
    </div>
  );
}

const problemOf = (value: string | null | undefined): TelegramProblem | null => (TELEGRAM_PROBLEMS as readonly string[]).includes(value ?? '') ? (value as TelegramProblem) : null;

/** Back from Telegram without what they went for: says why. */
export function TelegramProblemNote({ value, className }: { value: string | null | undefined; className?: string }) {
  const t = useT().telegram;
  const problem = problemOf(value);
  if (!problem) return null;
  return (
    <div role="alert" className={cn('rounded-xl px-4 py-3 text-[14px] font-medium', problem === 'cancelled' ? 'bg-paper text-ink-2 ring-1 ring-line' : 'bg-danger-50 text-danger', className)}>
      {t.problem[problem]}
    </div>
  );
}

export function useTelegramConfig() {
  return useQuery({ queryKey: ['telegram-config'], queryFn: () => api<TelegramConfigDto>('/auth/telegram/config'), staleTime: 5 * 60_000 }).data;
}

/** "Is it really you?" for someone without a password: a moment in Telegram, then back to Settings. */
export function ConfirmWithTelegram({ what }: { what: TelegramConfirm }) {
  const t = useT().telegram;
  const { away, go } = useTelegramTrip('/auth/telegram/confirm');
  return (
    <Button className={BLUE} size="sm" loading={away} icon={<Send className="size-4" aria-hidden />} onClick={() => void go({ for: what })}>
      {t.confirm}
    </Button>
  );
}

/** Settings → Telegram: connect, messages on or off, disconnect. */
export function TelegramSettings({ me, config }: { me: MeDto; config: TelegramConfigDto | undefined }) {
  const all = useT();
  const t = all.telegram.settings;
  const toast = useToast();
  const qc = useQueryClient();
  const trip = useTelegramTrip('/auth/telegram/connect');
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState<string>();
  const keep = (link: TelegramLinkDto | null) => qc.setQueryData<MeDto>(['me'], (old) => old && { ...old, telegram: link });
  const messages = useMutation({
    mutationFn: (on: boolean) => api<TelegramLinkDto>('/auth/telegram/messages', { method: 'POST', body: { on } }),
    onSuccess: (link) => {
      keep(link);
      toast(link.messages ? { tone: 'success', title: t.messagesOn, description: t.messagesOnBody } : { tone: 'success', title: t.messagesOff });
    },
    onError: (e) => {
      toast({ tone: 'error', title: t.notChanged, description: errorMessage(e) });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
  const disconnect = useMutation({
    mutationFn: () => api('/auth/telegram/disconnect', { method: 'POST' }),
    onSuccess: () => {
      keep(null);
      toast({ tone: 'success', title: t.disconnected });
    },
    onError: (e) => toast({ tone: 'error', title: t.notChanged, description: errorMessage(e) }),
  });

  if (!me.telegram) {
    return (
      <>
        <p className="text-[14px] text-ink-2">{t.offer}</p>
        {asking ? (
          <form
            className="flex flex-wrap items-start gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setWrong(undefined);
              void trip.go({ password }, (err) => {
                const known = err instanceof ApiError && err.code === 'invalid_password';
                if (known) setWrong(err.message);
                return known;
              });
            }}
          >
            <div className="min-w-56 flex-1">
              <Field label={all.auth.currentPassword} htmlFor="tg-pw" hint={t.passwordWhy} error={wrong}>
                <Input id="tg-pw" type="password" autoComplete="current-password" autoFocus value={password} invalid={!!wrong} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            </div>
            <Button type="submit" className={cn('mt-6', BLUE)} disabled={!password} loading={trip.away} icon={<Send className="size-4" aria-hidden />}>
              {all.telegram.continue}
            </Button>
          </form>
        ) : (
          <Button className={BLUE} icon={<Send className="size-4" aria-hidden />} onClick={() => setAsking(true)}>
            {t.connect}
          </Button>
        )}
      </>
    );
  }

  const { name, username, refused } = me.telegram;
  const who = [name, username && `@${username}`].filter(Boolean).join(' · ');
  return (
    <>
      <p className="text-[14px] text-ink-2">
        <span className="font-semibold text-ink">{who ? t.as(who) : t.on}</span> {t.private}
      </p>
      <Switch label={t.messages} description={t.messagesBody} checked={me.telegram.messages} disabled={messages.isPending} onCheckedChange={(on) => messages.mutate(on)} />
      {refused && (
        <div role="status" className="rounded-2xl bg-gold-50 p-4 text-[14px] text-ink-2 ring-1 ring-gold/30">
          <p>{t.refused}</p>
          {config?.botUrl && (
            <a href={config.botUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 font-bold text-ink underline underline-offset-2">
              {t.openBot} <ExternalLink className="size-4" aria-hidden />
            </a>
          )}
        </div>
      )}
      <div className="border-t border-line pt-4">
        {me.email && me.emailVerified ? (
          <Button variant="secondary" size="sm" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
            {t.disconnect}
          </Button>
        ) : (
          <p className="text-[13px] text-ink-3">{t.onlyWay}</p>
        )}
      </div>
    </>
  );
}

/** What a trip to Telegram that began in Settings came back with. */
export interface TelegramReturn {
  confirmed: TelegramConfirm | null;
  problem: TelegramProblem | null;
  connected: boolean;
  /** The part of Settings it was for. */
  section: string;
}

/** Reads it once from the address and tidies the address up, so a reload doesn't repeat it. */
export function useTelegramReturn(): TelegramReturn {
  const [result, setResult] = useState<TelegramReturn>({ confirmed: null, problem: null, connected: false, section: '' });
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const [telegram, confirmed] = [q.get('telegram'), q.get('confirmed')];
    if (!telegram && !confirmed) return;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
    setResult({ confirmed: (TELEGRAM_CONFIRMS as readonly string[]).includes(confirmed ?? '') ? (confirmed as TelegramConfirm) : null, problem: problemOf(telegram), connected: telegram === 'connected', section: window.location.hash.slice(1) });
  }, []);
  return result;
}
