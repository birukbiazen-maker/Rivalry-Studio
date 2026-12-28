'use client';

import type { MeDto, SecondStepDto, SecondStepSetupDto } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { encode } from 'uqr';
import { useT, useLocale } from '@/i18n/provider';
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
const time = (iso: string, locale: string) => new Date(iso).toLocaleTimeString(locale === 'am' ? 'am-ET' : 'en-GB', { timeStyle: 'short' });
const dateLong = (iso: string, locale: string) => new Date(iso).toLocaleDateString(locale === 'am' ? 'am-ET' : 'en-GB', { dateStyle: 'long' });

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
  const s = useT().secondStep;
  const { data, size } = encode(text, { ecc: 'M', border: 3 });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={s.qrLabel} shapeRendering="crispEdges" className="size-52 rounded-xl bg-white ring-1 ring-line">
      <path d={path} fill="#000" />
    </svg>
  );
}

function CopyButton({ text, label, what }: { text: string; label: string; what: string }) {
  const toast = useToast();
  const s = useT().secondStep;
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={<Copy className="size-4" aria-hidden />}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => toast({ tone: 'success', title: s.copied(what) }),
          () => toast({ tone: 'error', title: s.notCopied, description: s.notCopiedBody }),
        )
      }
    >
      {label}
    </Button>
  );
}

function BackupCodes({ codes, username, onSaved }: { codes: string[]; username: string; onSaved: () => void }) {
  const s = useT().secondStep;
  const { locale } = useLocale();
  const text = [s.backupFileHeader(username), s.backupFileDate(dateLong(new Date().toISOString(), locale)), '', ...codes, ''].join('\n');
  const save = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'sceneai-backup-codes.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <div className="space-y-4">
      <p className="text-[14px] text-ink-2">{s.backupIntro}</p>
      <ul aria-label={s.backupCodes} className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl bg-chalk px-5 py-4 font-mono text-[15px] text-ink">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={codes.join('\n')} label={s.copy} what={s.backupCodes} />
        <Button size="sm" variant="secondary" icon={<Download className="size-4" aria-hidden />} onClick={save}>
          {s.download}
        </Button>
        <Button size="sm" className="ml-auto" onClick={onSaved}>
          {s.savedThem}
        </Button>
      </div>
    </div>
  );
}

/** From "is it really you?" to a phone that shows codes and a list of backup codes. */
function SetUp({ me, moving, telegramConfirmed, onDone }: { me: MeDto; moving?: boolean; telegramConfirmed: boolean; onDone: () => void }) {
  const s = useT().secondStep;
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

  const intro = !moving && <p className="text-[14px] text-ink-2">{s.setupIntro}</p>;

  if (!start.data) {
    const why = start.error ? errorMessage(start.error) : undefined;
    const onPassword = start.error instanceof ApiError && start.error.code === 'invalid_password';
    const inTelegram = !me.hasPassword && (!telegramConfirmed || (start.error instanceof ApiError && start.error.code === 'confirm_with_telegram'));
    if (inTelegram)
      return (
        <div className="space-y-3">
          {intro}
          <p className="text-[14px] text-ink-2">{s.confirmTelegram}</p>
          <ConfirmWithTelegram what="second-step" />
        </div>
      );
    return (
      <form onSubmit={submit(start)} className="space-y-4">
        {intro}
        {me.hasPassword && (
          <Field label={s.yourPassword} htmlFor="second-step-password" error={onPassword ? why : undefined}>
            <Input id="second-step-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required invalid={onPassword} />
          </Field>
        )}
        {moving && <CodeField id="second-step-old" label={s.oldPhoneCode} value={old} onChange={setOld} hint={s.oldPhoneHint} />}
        {why && !onPassword && (
          <p role="alert" className="text-[13px] font-medium text-danger">
            {why}
          </p>
        )}
        <Button type="submit" loading={start.isPending}>
          {moving ? s.continue : s.setItUp}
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
          <span className="font-bold text-ink">{s.step1Title}</span>
          <p>{s.step1Body}</p>
        </li>
        <li className="space-y-3">
          <div>
            <span className="font-bold text-ink">{s.step2Title}</span>
            <p>{s.step2Body}</p>
          </div>
          <QrCode text={uri} />
          <p>
            {s.onPhoneNow}{' '}
            <a href={uri} className="font-semibold text-ink underline">
              {s.openInApp}
            </a>
            {s.orTypeKey}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-lg bg-chalk px-3 py-2 font-mono text-[14px] text-ink [overflow-wrap:anywhere]">{key.match(/.{4}/g)!.join(' ')}</code>
            <CopyButton text={key} label={s.copyKey} what={s.keyLabel} />
          </div>
        </li>
        <li className="space-y-3">
          <span className="font-bold text-ink">{s.step3Title}</span>
          <CodeField id="second-step-first" label={s.codeFromApp} value={code} onChange={setCode} error={confirm.error ? errorMessage(confirm.error) : undefined} />
          <Button type="submit" loading={confirm.isPending}>
            {s.turnItOn}
          </Button>
        </li>
      </ol>
    </form>
  );
}

function EnterCode() {
  const s = useT().secondStep;
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const open = useMutation({
    mutationFn: () => api<SecondStepDto>('/auth/second-step/open', { method: 'POST', body: { code } }),
    onSuccess: (st) => qc.setQueryData(KEY, st),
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
      <p className="text-[14px] text-ink-2">{s.enterIntro}</p>
      <CodeField id="second-step-code" label={s.code} value={code} onChange={setCode} error={open.error ? errorMessage(open.error) : undefined} autoFocus />
      <p className="text-[13px] text-ink-3">{s.noPhoneHint}</p>
      <Button type="submit" loading={open.isPending}>
        {s.openAdmin}
      </Button>
    </form>
  );
}

/** Staff tools, once this browser has given a second step. */
export function SecondStepGate({ me, children }: { me: MeDto; children: ReactNode }) {
  const s = useT().secondStep;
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
        <h2 className="text-[19px] font-bold text-ink">{settingUp ? s.gateSetupTitle : s.gateEnterTitle}</h2>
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
  const s = useT().secondStep;
  const { locale } = useLocale();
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
        <h2 className="text-[19px] font-bold text-ink">{s.settingsTitle}</h2>
        <Badge tone="pitch">{s.on}</Badge>
      </div>
      <dl className="space-y-2 text-[14px]">
        {(
          [
            [s.setUpDate, since ? dateLong(since, locale) : '–'],
            [s.openUntil, openUntil ? time(openUntil, locale) : '–'],
            [s.backupCodesLeft, String(backupCodesLeft)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-ink-3">{k}</dt>
            <dd className="font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {backupCodesLeft <= 2 && <p className="rounded-xl bg-gold-50 px-4 py-3 text-[14px] font-medium text-ink">{backupCodesLeft === 0 ? s.noBackupCodes : s.fewBackupCodes} {s.makeNewNow}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={<KeyRound className="size-4" aria-hidden />} onClick={() => setDoing('codes')}>
          {s.newBackupCodes}
        </Button>
        <Button size="sm" variant="secondary" icon={<Smartphone className="size-4" aria-hidden />} onClick={() => setDoing('move')}>
          {s.movePhone}
        </Button>
      </div>
      <p className="text-[13px] text-ink-3">{s.resetNote}</p>

      <Dialog open={doing === 'codes'} onOpenChange={(o) => !o && close()} title={s.newBackupCodes} description={renew.data ? undefined : s.oldCodesStop}>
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
              <CodeField id="second-step-renew" label={s.codeFromApp} value={code} onChange={setCode} error={renew.error ? errorMessage(renew.error) : undefined} />
              <Button type="submit" loading={renew.isPending}>
                {s.makeNewCodes}
              </Button>
            </form>
          )}
        </div>
      </Dialog>
      <Dialog open={doing === 'move'} onOpenChange={(o) => !o && close()} title={s.movePhone} description={s.moveDescription}>
        <div className="pb-5 pt-2">{doing === 'move' && <SetUp me={me} moving telegramConfirmed onDone={close} />}</div>
      </Dialog>
    </Card>
  );
}
