'use client';

import type { MeDto, SecondStepDto, SecondStepSetupDto } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { encode } from 'uqr';
import { api, ApiError } from '@/lib/api';
import { SECOND_STEP, useSecondStep } from '@/lib/hooks';
import { ConfirmWithTelegram, TelegramProblemNote, useTelegramReturn } from './telegram';
import { Button } from './ui/button';
import { Field, Input } from './ui/form';
import { Dialog } from './ui/overlay';
import { Badge, Card, Skeleton } from './ui/primitives';
import { ErrorState } from './ui/states';
import { errorMessage, useToast } from './ui/toast';

const KEY = SECOND_STEP;
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeStyle: 'short' });

/** Six digits from the app, or a backup code. */
function CodeField({ id, label, value, onChange, error, hint, autoFocus }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; autoFocus?: boolean }) {
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={20} required autoFocus={autoFocus} invalid={!!error} className="font-mono text-[18px] tracking-[0.15em]" />
    </Field>
  );
}

/** A black-on-white code, whatever the page looks like: cameras need the contrast and the white edge. */
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 3 });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges" className="size-52 rounded-xl bg-white ring-1 ring-line">
      <path d={path} fill="#000" />
    </svg>
  );
}

function CopyButton({ text, label, what }: { text: string; label: string; what: string }) {
  const toast = useToast();
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={<Copy className="size-4" aria-hidden />}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => toast({ tone: 'success', title: `${what} copied` }),
          () => toast({ tone: 'error', title: 'Not copied', description: 'Your browser did not allow it. Select the text and copy it yourself.' }),
        )
      }
    >
      {label}
    </Button>
  );
}

function BackupCodes({ codes, username, onSaved }: { codes: string[]; username: string; onSaved: () => void }) {
  const text = [`SceneAi backup codes for @${username}`, `Made on ${new Date().toLocaleDateString('en-GB', { dateStyle: 'long' })}. Each one works once, instead of a code from your phone.`, '', ...codes, ''].join('\n');
  const save = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'sceneai-backup-codes.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <div className="space-y-4">
      <p className="text-[14px] text-ink-2">If you lose your phone, each of these opens Admin once. They are shown only now. Keep them somewhere other than your phone.</p>
      <ul aria-label="Backup codes" className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl bg-chalk px-5 py-4 font-mono text-[15px] text-ink">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={codes.join('\n')} label="Copy" what="Backup codes" />
        <Button size="sm" variant="secondary" icon={<Download className="size-4" aria-hidden />} onClick={save}>
          Download
        </Button>
        <Button size="sm" className="ml-auto" onClick={onSaved}>
          I have saved them
        </Button>
      </div>
    </div>
  );
}

/** From "is it really you?" to a phone that shows codes and a list of backup codes. */
function SetUp({ me, moving, telegramConfirmed, onDone }: { me: MeDto; moving?: boolean; telegramConfirmed: boolean; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [old, setOld] = useState('');
  const [code, setCode] = useState('');
  const start = useMutation({ mutationFn: () => api<SecondStepSetupDto>('/auth/second-step/setup', { method: 'POST', body: { ...(me.hasPassword ? { password } : {}), ...(moving ? { code: old } : {}) } }) });
  const confirm = useMutation({ mutationFn: () => api<{ backupCodes: string[] }>('/auth/second-step/confirm', { method: 'POST', body: { code } }) });
  const submit = (m: { mutate: () => void }) => (e: FormEvent) => {
    e.preventDefault();
    m.mutate();
  };

  if (confirm.data) return <BackupCodes codes={confirm.data.backupCodes} username={me.username} onSaved={onDone} />;

  const intro = !moving && <p className="text-[14px] text-ink-2">Admin can change accounts, credits and prices, so a password alone does not open it. It also asks for a code from an app on your phone.</p>;

  if (!start.data) {
    const why = start.error ? errorMessage(start.error) : undefined;
    const onPassword = start.error instanceof ApiError && start.error.code === 'invalid_password';
    const inTelegram = !me.hasPassword && (!telegramConfirmed || (start.error instanceof ApiError && start.error.code === 'confirm_with_telegram'));
    if (inTelegram)
      return (
        <div className="space-y-3">
          {intro}
          <p className="text-[14px] text-ink-2">First, confirm in Telegram that it is you.</p>
          <ConfirmWithTelegram what="second-step" />
        </div>
      );
    return (
      <form onSubmit={submit(start)} className="space-y-4">
        {intro}
        {me.hasPassword && (
          <Field label="Your password" htmlFor="second-step-password" error={onPassword ? why : undefined}>
            <Input id="second-step-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required invalid={onPassword} />
          </Field>
        )}
        {moving && <CodeField id="second-step-old" label="A code from the old phone" value={old} onChange={setOld} hint="Or one of your backup codes." />}
        {why && !onPassword && (
          <p role="alert" className="text-[13px] font-medium text-danger">
            {why}
          </p>
        )}
        <Button type="submit" loading={start.isPending}>
          {moving ? 'Continue' : 'Set it up'}
        </Button>
      </form>
    );
  }

  const { key, uri } = start.data;
  return (
    <form onSubmit={submit(confirm)} className="space-y-5">
      {intro}
      <ol className="space-y-5 text-[14px] text-ink-2">
        <li>
          <span className="font-bold text-ink">1. Get an authenticator app</span>
          <p>Google Authenticator, Microsoft Authenticator or any other. Skip this if you have one.</p>
        </li>
        <li className="space-y-3">
          <div>
            <span className="font-bold text-ink">2. Add SceneAi to it</span>
            <p>In the app, choose to add an account and scan this code.</p>
          </div>
          <QrCode text={uri} />
          <p>
            On your phone now?{' '}
            <a href={uri} className="font-semibold text-ink underline">
              Open it in the app
            </a>
            , or type this key there:
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-lg bg-chalk px-3 py-2 font-mono text-[14px] text-ink [overflow-wrap:anywhere]">{key.match(/.{4}/g)!.join(' ')}</code>
            <CopyButton text={key} label="Copy key" what="Key" />
          </div>
        </li>
        <li className="space-y-3">
          <span className="font-bold text-ink">3. Type the six digits it shows</span>
          <CodeField id="second-step-first" label="Code from the app" value={code} onChange={setCode} error={confirm.error ? errorMessage(confirm.error) : undefined} />
          <Button type="submit" loading={confirm.isPending}>
            Turn it on
          </Button>
        </li>
      </ol>
    </form>
  );
}

function EnterCode() {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const open = useMutation({
    mutationFn: () => api<SecondStepDto>('/auth/second-step/open', { method: 'POST', body: { code } }),
    onSuccess: (s) => qc.setQueryData(KEY, s),
    onError: () => setCode(''),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        open.mutate();
      }}
      className="space-y-4"
    >
      <p className="text-[14px] text-ink-2">Open the authenticator app on your phone and type the six digits it shows for SceneAi.</p>
      <CodeField id="second-step-code" label="Code" value={code} onChange={setCode} error={open.error ? errorMessage(open.error) : undefined} autoFocus />
      <p className="text-[13px] text-ink-3">No phone at hand? Type one of your backup codes.</p>
      <Button type="submit" loading={open.isPending}>
        Open Admin
      </Button>
    </form>
  );
}

/** Staff tools, once this browser has given a second step. */
export function SecondStepGate({ me, children }: { me: MeDto; children: ReactNode }) {
  const qc = useQueryClient();
  const q = useSecondStep(true);
  const back = useTelegramReturn();
  // Setting it up opens Admin at once, but the backup codes are read first.
  const [settingUp, setSettingUp] = useState(false);
  const openUntil = q.data?.openUntil;

  useEffect(() => {
    if (q.data && !q.data.on) setSettingUp(true);
  }, [q.data]);
  // Ask again when the time is up, or as soon as the server says so (say, the phone was changed elsewhere).
  useEffect(() => {
    if (!openUntil) return;
    const timer = setTimeout(() => void qc.invalidateQueries({ queryKey: KEY }), Math.max(0, Date.parse(openUntil) - Date.now()) + 500);
    return () => clearTimeout(timer);
  }, [openUntil, qc]);
  useEffect(
    () =>
      qc.getQueryCache().subscribe((e) => {
        if (e.type === 'updated' && e.action.type === 'error' && e.action.error instanceof ApiError && e.action.error.code === 'second_step_needed') void qc.invalidateQueries({ queryKey: KEY });
      }),
    [qc],
  );

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-72" />;
  if (q.data.openUntil && !settingUp) return children;
  return (
    <Card className="max-w-xl space-y-5 p-6">
      <div className="flex items-center gap-3">
        <ShieldCheck className="size-7 shrink-0 text-pitch" aria-hidden />
        <h2 className="text-[19px] font-bold text-ink">{settingUp ? 'Set up your second step' : 'Enter your code'}</h2>
      </div>
      <TelegramProblemNote value={back.problem} />
      {settingUp ? (
        <SetUp
          me={me}
          telegramConfirmed={back.confirmed === 'second-step'}
          onDone={() => {
            setSettingUp(false);
            void qc.invalidateQueries({ queryKey: KEY });
          }}
        />
      ) : (
        <EnterCode />
      )}
    </Card>
  );
}

/** Admin → Second step: a new phone, new backup codes. */
export function SecondStepSettings({ me }: { me: MeDto }) {
  const qc = useQueryClient();
  const q = useSecondStep(true);
  const [doing, setDoing] = useState<'move' | 'codes' | null>(null);
  const [code, setCode] = useState('');
  const renew = useMutation({ mutationFn: () => api<{ backupCodes: string[] }>('/auth/second-step/backup-codes', { method: 'POST', body: { code } }) });
  const close = () => {
    setDoing(null);
    setCode('');
    renew.reset();
    void qc.invalidateQueries({ queryKey: KEY });
  };
  if (!q.data) return <Skeleton className="h-60" />;
  const { since, openUntil, backupCodesLeft } = q.data;
  return (
    <Card className="max-w-xl space-y-5 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[19px] font-bold text-ink">Your second step</h2>
        <Badge tone="pitch">On</Badge>
      </div>
      <dl className="space-y-2 text-[14px]">
        {(
          [
            ['Set up', since ? new Date(since).toLocaleDateString('en-GB', { dateStyle: 'long' }) : '–'],
            ['Admin stays open in this browser until', openUntil ? time(openUntil) : '–'],
            ['Backup codes left', String(backupCodesLeft)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-ink-3">{k}</dt>
            <dd className="font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {backupCodesLeft <= 2 && <p className="rounded-xl bg-gold-50 px-4 py-3 text-[14px] font-medium text-ink">{backupCodesLeft === 0 ? 'You have no backup codes left.' : 'You are almost out of backup codes.'} Make new ones now, while you have your phone.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={<KeyRound className="size-4" aria-hidden />} onClick={() => setDoing('codes')}>
          New backup codes
        </Button>
        <Button size="sm" variant="secondary" icon={<Smartphone className="size-4" aria-hidden />} onClick={() => setDoing('move')}>
          Move to a new phone
        </Button>
      </div>
      <p className="text-[13px] text-ink-3">Signing out closes Admin at once. If you lose both your phone and your backup codes, whoever runs the server can reset this with ./sceneai second-step-reset.</p>

      <Dialog open={doing === 'codes'} onOpenChange={(o) => !o && close()} title="New backup codes" description={renew.data ? undefined : 'The codes you have now stop working.'}>
        <div className="pb-5 pt-2">
          {renew.data ? (
            <BackupCodes codes={renew.data.backupCodes} username={me.username} onSaved={close} />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                renew.mutate();
              }}
            >
              <CodeField id="second-step-renew" label="Code from the app" value={code} onChange={setCode} error={renew.error ? errorMessage(renew.error) : undefined} />
              <Button type="submit" loading={renew.isPending}>
                Make new codes
              </Button>
            </form>
          )}
        </div>
      </Dialog>
      <Dialog open={doing === 'move'} onOpenChange={(o) => !o && close()} title="Move to a new phone" description="The old phone and the old backup codes stop working once the new one is set up.">
        <div className="pb-5 pt-2">{doing === 'move' && <SetUp me={me} moving telegramConfirmed onDone={close} />}</div>
      </Dialog>
    </Card>
  );
}
