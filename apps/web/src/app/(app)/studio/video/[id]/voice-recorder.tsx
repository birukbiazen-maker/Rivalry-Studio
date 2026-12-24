'use client';

import { FileAudio, Mic, RotateCcw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';
import { useRecorder } from '@/lib/use-recorder';

/** The longest take: the longest a scene can be. */
const MAX_SECONDS = 20;
const clock = (s: number) => `0:${String(Math.min(MAX_SECONDS, Math.floor(s))).padStart(2, '0')}`;

/**
 * Records the fan's own voice-over for one scene, with the scene's line to read. Nothing
 * is sent until the fan has confirmed it is their own voice and chosen to use the take
 * (or a file). The server cleans it up (silence trimmed, levelled to the music).
 */
export function VoiceRecorder({ open, onOpenChange, script, language, sending, onUse }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  script: string;
  language: string;
  sending: boolean;
  onUse: (audio: Blob, name: string) => void;
}) {
  const t = useT().videoEditor;
  const [agreed, setAgreed] = useState(false);
  const { state, elapsed, level, start, stop, reset } = useRecorder(MAX_SECONDS);
  const file = useRef<HTMLInputElement>(null);

  // Closing the dialog stops the microphone and forgets the take (and the confirmation).
  useEffect(() => {
    if (!open) {
      reset();
      setAgreed(false);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t.recorderTitle} description={t.recorderIntro}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-chalk p-4">
          <p className="text-[12px] font-bold uppercase tracking-wide text-ink-3">{t.readThis}</p>
          <p lang={language} className={cn('mt-1 whitespace-pre-line text-[18px] font-semibold leading-snug text-ink', language === 'am' && 'am')}>
            {script.trim() || t.noScript}
          </p>
        </div>

        <Checkbox id="own-voice" checked={agreed} onChange={setAgreed} label={t.ownVoiceConsent} />

        {state.kind === 'review' ? (
          <div className="space-y-3">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <audio controls src={state.url} className="w-full" aria-label={t.yourTake} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={!agreed || sending} onClick={() => onUse(state.blob, state.name)}>
                {sending ? t.cleaningUp : t.useTake}
              </Button>
              <Button variant="secondary" icon={<RotateCcw className="size-4" />} disabled={sending} onClick={reset}>
                {t.recordAgain}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {state.kind === 'recording' ? (
              <Button variant="primary" icon={<Square className="size-4" />} onClick={stop}>
                {t.stopRecording}
              </Button>
            ) : (
              <Button variant="primary" icon={<Mic className="size-4" />} disabled={!agreed || state.kind === 'asking' || sending} onClick={() => void start()}>
                {t.startRecording}
              </Button>
            )}
            <div className="flex min-w-40 flex-1 items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-line" role="meter" aria-label={t.micLevel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                <div className="h-full rounded-full bg-lime transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%` }} />
              </div>
              <span className="text-[13px] font-semibold tabular text-ink-2" aria-live="polite">
                {state.kind === 'recording' ? t.recordingNow(clock(elapsed)) : `0:00 / 0:${MAX_SECONDS}`}
              </span>
            </div>
          </div>
        )}

        {state.kind === 'error' && (
          <p role="alert" className="rounded-xl bg-flare/10 p-2.5 text-[13px] font-semibold text-ink">
            {{ denied: t.micDenied, 'no-mic': t.noMic, unsupported: t.cantRecord }[state.reason]}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="min-w-40 flex-1 text-[12px] text-ink-3">{t.orUpload}</span>
          <input
            ref={file}
            type="file"
            accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,video/mp4"
            className="hidden"
            aria-label={t.chooseRecording}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onUse(f, f.name);
            }}
          />
          <Button size="sm" variant="secondary" icon={<FileAudio className="size-4" />} disabled={!agreed || sending || state.kind === 'recording'} onClick={() => file.current?.click()}>
            {t.chooseRecording}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
