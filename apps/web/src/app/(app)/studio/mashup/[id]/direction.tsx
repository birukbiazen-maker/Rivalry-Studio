'use client';

import { COMEDY_LEVELS, type MashupChoices, type MashupDto, MASHUP_MODES } from '@sceneai/shared';
import { Copy, Shuffle, Sparkles, SplitSquareHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ChoiceCard, Segmented } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card } from '@/components/ui/primitives';
import { useT } from '@/i18n/provider';

const ICONS = { similar: Copy, opposite: SplitSquareHorizontal, chaotic: Shuffle };
const LENGTHS = [10, 15, 20, 30, 45, 60];

/** What kind of joke, how far it goes and how long it runs. */
export function Direction({ mashup, choices, hasClips, busy, starting, onChange, onMake, onByHand }: { mashup: MashupDto; choices: MashupChoices; hasClips: boolean; busy: boolean; starting: boolean; onChange: (c: Partial<MashupChoices>) => void; onMake: () => void; onByHand: () => void }) {
  const t = useT().mashup;
  const [asking, setAsking] = useState(false);
  const ready = mashup.sources.some((s) => s.status === 'ready');
  const coming = mashup.sources.some((s) => s.status === 'preparing' || s.status === 'uploading');
  const left = mashup.sources.some((s) => s.status === 'needs_file');
  const lengths = [...new Set([...LENGTHS.filter((n) => n <= mashup.limits.videoSeconds), choices.targetSec])].sort((a, b) => a - b);
  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <section>
        <h2 className="mb-3 text-[17px] font-bold text-ink">{t.modeTitle}</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {MASHUP_MODES.map((m) => {
            const Icon = ICONS[m];
            return <ChoiceCard key={m} selected={choices.mode === m} onClick={() => onChange({ mode: m })} icon={<Icon className="size-6 text-pitch" aria-hidden />} title={t.mode[m].label} description={t.mode[m].body} />;
          })}
        </div>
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
