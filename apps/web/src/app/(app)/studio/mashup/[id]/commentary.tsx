'use client';

import type { MashupDto } from '@sceneai/shared';
import { CloudOff, Mic } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui/primitives';
import { serverText } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import type { Spoken } from './speech';

/** How far the commentary is: which lines have their voice, and what the others cost. */
export function CommentaryBar({ mashup, spoken, missing, busy, starting, disabled, onSpeak }: { mashup: MashupDto; spoken: Spoken[]; missing: number; busy: boolean; starting: boolean; disabled: boolean; onSpeak: () => void }) {
  const t = useT().mashup;
  const { locale } = useFormat();
  const job = mashup.voiceJob;
  if (!spoken.length) return null;
  return (
    <div className="rounded-2xl bg-paper px-4 py-3 ring-1 ring-line" data-testid="commentary" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="flex min-w-0 items-center gap-2 text-[13.5px] font-bold text-ink">
          <Mic className="size-4 shrink-0 text-pitch" aria-hidden />
          {busy ? t.speaking : missing ? t.linesLeft(missing, spoken.length) : t.linesReady(spoken.length)}
        </p>
        {missing > 0 && !busy && (
          <Button size="sm" variant="secondary" disabled={disabled} loading={starting} onClick={onSpeak}>
            {t.hearAll(missing * mashup.costs.voice)}
          </Button>
        )}
      </div>
      {busy && job ? (
        <>
          <ProgressBar value={Math.max(4, job.progress)} label={t.speaking} className="mt-2.5" />
          <p className="mt-1.5 text-[12.5px] text-ink-3">{serverText(job.message, locale)}</p>
        </>
      ) : job?.status === 'FAILED' && missing > 0 ? (
        <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-danger">
          <CloudOff className="size-4 shrink-0" aria-hidden /> {t.speakingFailed}. {serverText(job.error, locale)}
        </p>
      ) : (
        missing > 0 && <p className="mt-1 text-[12.5px] text-ink-3">{t.linesNote}</p>
      )}
    </div>
  );
}
