'use client';

import { type Language, type MyVoiceDto, VOICE_CONSENT_MS, VOICE_SAMPLE_MS, VOICE_SAMPLE_TEXT, voiceConsentText } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioLines, Mic, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input, Segmented } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Badge } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { serverText } from '@/i18n/data';
import { useLocale, useT } from '@/i18n/provider';
import { api, fetchBlob, uploadForm } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useRecorder } from '@/lib/use-recorder';

export const MY_VOICE_KEY = ['my-voice'];
/** The creator's saved voice; asks again every 2 s while it is being made. */
export const useMyVoice = (opts: { enabled?: boolean } = {}) =>
  useQuery({ enabled: opts.enabled ?? true, queryKey: MY_VOICE_KEY, queryFn: () => api<MyVoiceDto>('/me/voice'), refetchInterval: (q) => (q.state.data?.voice?.status === 'PENDING' ? 2000 : false) });

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
interface Take {
  blob: Blob;
  name: string;
  seconds: number;
}

/** One live recording of a text on screen. Live only: there is no way to add a file, so nobody else's voice can be brought in. */
function TakeRecorder({ title, text, lang, limits, disabled, onTake }: { title: string; text: string; lang: Language; limits: { min: number; max: number }; disabled: boolean; onTake: (t: Take | null) => void }) {
  const t = useT().myVoice;
  const max = limits.max / 1000;
  const { state, elapsed, level, start, stop, reset } = useRecorder(max);
  const short = state.kind === 'review' && elapsed < limits.min / 1000;
  useEffect(() => {
    onTake(state.kind === 'review' && elapsed >= limits.min / 1000 ? { blob: state.blob, name: state.name, seconds: elapsed } : null);
  }, [state.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // Another language or name is another text to read.
  useEffect(() => reset(), [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-label={title} className="space-y-3 rounded-2xl bg-chalk p-4">
      <h3 className="text-[14px] font-bold text-ink">{title}</h3>
      <p lang={lang} className={cn('text-[16px] font-semibold leading-relaxed text-ink', lang === 'am' && 'am')}>
        {text}
      </p>
      {state.kind === 'review' ? (
        <>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio controls src={state.url} className="w-full" aria-label={`${t.yourTake}: ${title}`} />
          {short && (
            <p role="alert" className="text-[13px] font-semibold text-danger">
              {t.tooShort}
            </p>
          )}
          <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} disabled={disabled} onClick={reset}>
            {t.again}
          </Button>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {state.kind === 'recording' ? (
            <Button size="sm" variant="primary" icon={<Square className="size-4" />} onClick={stop}>
              {t.stop}
            </Button>
          ) : (
            <Button size="sm" variant="primary" icon={<Mic className="size-4" />} disabled={disabled || state.kind === 'asking'} onClick={() => void start()}>
              {t.record}
            </Button>
          )}
          <div className="flex min-w-40 flex-1 items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-line" role="meter" aria-label={t.micLevel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
              <div className="h-full rounded-full bg-lime transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
            </div>
            <span className="text-[13px] font-semibold tabular text-ink-2">{state.kind === 'recording' ? `${clock(elapsed)} / ${clock(max)}` : `0:00 / ${clock(max)}`}</span>
          </div>
        </div>
      )}
      {state.kind === 'error' && (
        <p role="alert" className="rounded-xl bg-flare/10 p-2.5 text-[13px] font-semibold text-ink">
          {{ denied: t.micDenied, 'no-mic': t.noMic, unsupported: t.cantRecord }[state.reason]}
        </p>
      )}
    </section>
  );
}

function SaveVoiceDialog({ open, onOpenChange, company, development }: { open: boolean; onOpenChange: (o: boolean) => void; company: string; development: boolean }) {
  const all = useT();
  const t = all.myVoice;
  const { locale } = useLocale();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [lang, setLang] = useState<Language>(locale);
  const [agreed, setAgreed] = useState(false);
  const [consent, setConsent] = useState<Take | null>(null);
  const [sample, setSample] = useState<Take | null>(null);
  // Closing forgets the takes and the confirmation (the recorders unmount and release the microphone).
  useEffect(() => {
    if (open) return;
    setAgreed(false);
    setConsent(null);
    setSample(null);
  }, [open]);
  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('speakerName', name.trim());
      form.append('language', lang);
      form.append('ownVoice', String(agreed));
      form.append('consent', consent!.blob, consent!.name);
      form.append('sample', sample!.blob, sample!.name);
      return uploadForm<MyVoiceDto>('/me/voice', form);
    },
    onSuccess: (dto) => {
      qc.setQueryData(MY_VOICE_KEY, dto);
      onOpenChange(false);
    },
    onError: (e) => toast({ tone: 'error', title: t.notSaved, description: errorMessage(e) }),
  });
  const named = name.trim().length > 1;
  const ready = named && agreed;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !save.isPending && onOpenChange(o)}
      title={t.dialogTitle}
      description={t.dialogBody}
      footer={
        <>
          <Button variant="ghost" disabled={save.isPending} onClick={() => onOpenChange(false)}>
            {all.common.cancel}
          </Button>
          <Button icon={<AudioLines className="size-4" />} loading={save.isPending} disabled={!ready || !consent || !sample} onClick={() => save.mutate()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {development && <p className="rounded-xl bg-flare-50 p-2.5 text-[12px] font-semibold text-[#b33a0d]">{t.development}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.name} htmlFor="mv-name" hint={t.nameHint}>
            <Input id="mv-name" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </Field>
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{t.readIn}</div>
            <Segmented ariaLabel={t.readIn} value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'am', label: 'አማርኛ' }]} />
            {lang === 'am' && <p className="mt-1.5 text-[12.5px] text-ink-3">{t.amharicNote}</p>}
          </div>
        </div>
        <Checkbox id="mv-own" checked={agreed} onChange={setAgreed} label={t.own} />
        {open && ready ? (
          <>
            <TakeRecorder title={t.step1} text={voiceConsentText(lang, name, company)} lang={lang} limits={VOICE_CONSENT_MS} disabled={save.isPending} onTake={setConsent} />
            <TakeRecorder title={t.step2} text={VOICE_SAMPLE_TEXT[lang]} lang={lang} limits={VOICE_SAMPLE_MS} disabled={save.isPending} onTake={setSample} />
          </>
        ) : (
          <p className="rounded-2xl bg-chalk p-4 text-[13.5px] text-ink-3">{t.first}</p>
        )}
      </div>
    </Dialog>
  );
}

/** Settings → My voice: save your own voice once, hear it, replace it, delete it. */
export function MyVoiceSettings({ data }: { data: MyVoiceDto }) {
  const t = useT().myVoice;
  const { locale } = useLocale();
  const qc = useQueryClient();
  const toast = useToast();
  const [recording, setRecording] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const v = data.voice;
  const remove = useMutation({
    mutationFn: () => api<MyVoiceDto>('/me/voice', { method: 'DELETE' }),
    onSuccess: (dto) => {
      qc.setQueryData(MY_VOICE_KEY, dto);
      setDeleting(false);
      toast({ tone: 'success', title: t.deleted });
    },
    onError: (e) => toast({ tone: 'error', title: t.notDeleted, description: errorMessage(e) }),
  });
  return (
    <>
      <p className="text-[14px] text-ink-2">{t.intro}</p>
      {data.development && <p className="rounded-xl bg-flare-50 p-2.5 text-[12px] font-semibold text-[#b33a0d]">{t.development}</p>}
      {v?.status === 'PENDING' && (
        <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          <AudioLines className="size-5 animate-pulse-soft" aria-hidden /> {t.learning}
        </p>
      )}
      {!data.available && <p className="text-[13.5px] font-semibold text-ink-2">{t.off}</p>}
      {data.available && v?.status === 'READY' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="lime">{t.ready}</Badge>
            <span className="min-w-44 flex-1 text-[13.5px] text-ink-2">{t.readyBody}</span>
          </div>
          <div className="space-y-1.5">
            <div className="text-[13px] font-semibold text-ink-2">{t.hear}</div>
            {(['en', 'am'] as const).map((l) => (
              <TestLine key={l} lang={l} />
            ))}
          </div>
        </div>
      )}
      {v?.status === 'FAILED' && (
        <p role="alert" className="rounded-xl bg-danger-50 p-3 text-[13.5px] font-semibold text-danger">
          {serverText(v.error ?? '', locale)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {data.available && v?.status !== 'PENDING' && (
          <Button variant={v?.status === 'READY' ? 'secondary' : 'primary'} icon={<Mic className="size-4" />} onClick={() => setRecording(true)}>
            {v?.status === 'READY' ? t.replace : t.start}
          </Button>
        )}
        {v && (
          <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setDeleting(true)}>
            {t.delete}
          </Button>
        )}
      </div>
      <SaveVoiceDialog open={recording} onOpenChange={setRecording} company={data.company} development={data.development} />
      <Dialog
        open={deleting}
        onOpenChange={setDeleting}
        size="sm"
        title={t.deleteTitle}
        description={t.deleteBody}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              {t.keep}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t.delete}
            </Button>
          </>
        }
      />
    </>
  );
}

function TestLine({ lang }: { lang: Language }) {
  const t = useT().myVoice;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const play = async () => {
    setBusy(true);
    try {
      const url = URL.createObjectURL(await fetchBlob(`/me/voice/test?language=${lang}`));
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (e) {
      toast({ tone: 'error', title: t.cantPlay, description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="secondary" className="mr-2" icon={<Play className="size-4" />} loading={busy} onClick={() => void play()}>
      {lang === 'en' ? t.hearEnglish : t.hearAmharic}
    </Button>
  );
}
