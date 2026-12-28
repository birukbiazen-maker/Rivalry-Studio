'use client';

import { COMEDY_LEVELS, COMMENTARY_STYLES, type MashupChoices, type MashupDto, MASHUP_MODES, type MashupSettings, VOICE_PLANS } from '@sceneai/shared';
import { Copy, Shuffle, Sparkles, SplitSquareHorizontal } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChoiceCard, Segmented } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';
import { Formats } from './formats';

const ICONS = { similar: Copy, opposite: SplitSquareHorizontal, chaotic: Shuffle };
const LENGTHS = [10, 15, 20, 30, 45, 60];

/** What kind of joke, or which format tells it; who talks over it, how far it goes and how long it runs. */
export function Direction({ mashup, choices, hasClips, busy, starting, languageField, onChange, onMake, onByHand }: { mashup: MashupDto; choices: MashupChoices; hasClips: boolean; busy: boolean; starting: boolean; languageField: ReactNode; onChange: (c: Partial<MashupChoices>, s?: MashupSettings) => void; onMake: () => void; onByHand: () => void }) {
  const t = useT().mashup;
  const [asking, setAsking] = useState(false);
  const ready = mashup.sources.some((s) => s.status === 'ready');
  const coming = mashup.sources.some((s) => s.status === 'preparing' || s.status === 'uploading');
  const left = mashup.sources.some((s) => s.status === 'needs_file');
  const lengths = [...new Set([...LENGTHS.filter((n) => n <= mashup.limits.videoSeconds), choices.targetSec])].sort((a, b) => a - b);
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <section>{languageField}</section>
      <section>
        <h2 className="mb-3 text-[17px] font-bold text-ink">{t.modeTitle}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {MASHUP_MODES.map((m) => {
            const Icon = ICONS[m];
            return <ChoiceCard key={m} selected={!choices.format && choices.mode === m} onClick={() => onChange({ mode: m, format: null })} icon={<Icon className="size-6 text-pitch" aria-hidden />} title={t.mode[m].label} description={t.mode[m].body} />;
          })}
        </div>
      </section>
      <Formats
        format={choices.format}
        language={mashup.language}
        // A format comes with its voices and its music; both can be changed afterwards.
        onPick={(format, r) => onChange({ format, voices: r.voices, style: r.style }, { musicTrack: r.music, ...(r.voices === 'none' ? {} : { voiceEnabled: true }) })}
      />
      <section>
        <h2 className="mb-3 text-[17px] font-bold text-ink">{t.whoTitle}</h2>
        <Segmented ariaLabel={t.whoTitle} value={choices.voices} options={VOICE_PLANS.map((v) => ({ value: v, label: t.who[v] }))} onChange={(voices) => onChange({ voices }, voices === 'none' ? undefined : { voiceEnabled: true })} className="flex-wrap" />
        <p className="mt-2 text-[13px] text-ink-3">{choices.voices === 'none' ? t.whoHint.none : t.whoHint[choices.voices](mashup.costs.voice)}</p>
        {choices.voices !== 'none' && (
          <>
            <ul className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label={t.manner}>
              {COMMENTARY_STYLES.map((s) => (
                <li key={s}>
                  <button type="button" aria-pressed={choices.style === s} onClick={() => onChange({ style: s })} className={cn('h-full w-full rounded-2xl bg-paper p-3 text-left ring-1 transition', choices.style === s ? 'shadow-[var(--shadow-lift)] ring-2 ring-ink' : 'ring-line hover:ring-ink-3')}>
                    <span className="block text-[13.5px] font-bold text-ink">{t.styles[s].label}</span>
                    <span className="block text-[12px] leading-snug text-ink-3">{t.styles[s].body}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-ink-3">{t.notAPerson}</p>
          </>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-[17px] font-bold text-ink">{t.comedyTitle}</h2>
        <Segmented ariaLabel={t.comedyTitle} value={choices.comedy} options={COMEDY_LEVELS.map((n) => ({ value: n, label: t.comedy[n] }))} onChange={(comedy) => onChange({ comedy })} />
        <p className="mt-2 text-[13px] text-ink-3">{t.comedyHint[choices.comedy]}</p>
      </section>
      <section>
        <h2 className="mb-3 text-[17px] font-bold text-ink">{t.lengthTitle}</h2>
        <Segmented ariaLabel={t.lengthTitle} value={choices.targetSec} options={lengths.map((n) => ({ value: n, label: t.seconds(n) }))} onChange={(targetSec) => onChange({ targetSec })} className="flex-wrap" />
        <p className="mt-2 text-[13px] text-ink-3">{t.longer(mashup.limits.videoSeconds)}</p>
      </section>
      <Card className="space-y-3 p-5">
        <Button variant="accent" size="lg" className="w-full" icon={<Sparkles className="size-5" />} disabled={!ready || coming || busy} loading={starting} onClick={() => (hasClips ? setAsking(true) : onMake())}>
          {hasClips ? t.makeAgain(mashup.costs.plan) : t.make(mashup.costs.plan)}
        </Button>
        {(coming || !ready || left) && <p className="text-center text-[13px] font-medium text-ink-3">{coming ? t.notReady : !ready ? t.needVideo : t.leaveOut}</p>}
        {ready && !hasClips && (
          <Button variant="ghost" className="w-full" onClick={onByHand}>
            {t.byHand}
          </Button>
        )}
      </Card>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        size="sm"
        title={t.againTitle}
        description={t.againBody}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              {t.keep}
            </Button>
            <Button variant="accent" onClick={() => (setAsking(false), onMake())}>
              {t.makeAgain(mashup.costs.plan)}
            </Button>
          </>
        }
      />
    </div>
  );
}
