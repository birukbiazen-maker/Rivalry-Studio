'use client';

import { type Chant, CHANT_PACES, CHANT_PARTS, CHANT_SCENES, type ChantPace, type ChantPart, type ChantScene, chantMs, chantSchema, CHANT_MAX_MS, formatDuration, isChantScene, MAX_CHANT_CHARS, MAX_CHANT_LINES, MAX_CHANT_TIMES, type UpdateSceneInput, type VideoProjectDto } from '@sceneai/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';

/** The chant worth saving: its lines with words in them; null when there are none. */
const filled = (chant: Chant): Chant | null => {
  const lines = chant.lines.map((l) => ({ by: l.by, text: l.text.trim() })).filter((l) => l.text);
  return lines.length ? { lines, pace: chant.pace, times: chant.times } : null;
};

/** What to save for the chant as typed; null when it is empty, too long for a scene, or already saved. */
export function savedChant(chant: Chant, saved: Chant | null): Pick<UpdateSceneInput, 'chant'> | null {
  const now = filled(chant);
  return now && chantSchema.safeParse(now).success && JSON.stringify(now) !== JSON.stringify(saved) ? { chant: now } : null;
}

/**
 * A chant's words: who shouts each line, how fast the drum beats and how many times round.
 * The scene becomes as long as the chant takes. In the stand and the street the crowd is
 * seen chanting, the words lighting up on the beat.
 */
export function ChantLines({ project, scene, chant, setChant, onSave, onPlace, busy }: {
  project: VideoProjectDto;
  scene: VideoProjectDto['scenes'][number];
  chant: Chant;
  setChant: (chant: Chant) => void;
  onSave: (chant: Chant) => void;
  onPlace: (place: ChantScene) => void;
  busy: boolean;
}) {
  const t = useT().videoEditor;
  const am = project.language === 'am';
  const root = useRef<HTMLDivElement>(null);
  const { lines } = chant;
  const now = filled(chant);
  const ms = now ? chantMs(now) : 0;
  const tooLong = ms > CHANT_MAX_MS;
  const change = (patch: Partial<Chant>) => {
    const next = { ...chant, ...patch };
    setChant(next);
    return next;
  };
  const changeLine = (i: number, patch: Partial<Chant['lines'][number]>) => change({ lines: lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const seen = !!scene.simulation && isChantScene(scene.simulation.moment);

  return (
    <div ref={root} className="space-y-3">
      <ol className="space-y-2" aria-label={t.chant}>
        {lines.map((l, i) => (
          <li key={i} className={cn('rounded-2xl p-2.5', l.by === 'crowd' ? 'bg-lime/30' : 'bg-chalk')}>
            <div className="mb-1.5 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Select aria-label={t.chantWho(i + 1)} value={l.by} onChange={(e) => onSave(changeLine(i, { by: e.target.value as ChantPart }))}>
                  {CHANT_PARTS.map((who) => (
                    <option key={who} value={who}>
                      {t.chantParts[who]}
                    </option>
                  ))}
                </Select>
              </div>
              <IconButton label={t.removeLine(i + 1)} size="sm" disabled={lines.length <= 1} onClick={() => onSave(change({ lines: lines.filter((_, j) => j !== i) }))}>
                <Trash2 className="size-4" />
              </IconButton>
            </div>
            <Input
              aria-label={t.chantWords(i + 1)}
              data-line={i}
              lang={project.language}
              className={cn(am && 'am')}
              value={l.text}
              maxLength={MAX_CHANT_CHARS}
              placeholder={t.chantPlaceholder[l.by]}
              onChange={(e) => changeLine(i, { text: e.target.value })}
              onBlur={() => onSave(chant)}
            />
          </li>
        ))}
      </ol>
      <Button
        size="sm"
        variant="secondary"
        icon={<Plus className="size-4" />}
        disabled={lines.length >= MAX_CHANT_LINES}
        onClick={() => {
          change({ lines: [...lines, { by: lines.at(-1)!.by === 'leader' ? 'crowd' : 'leader', text: '' }] });
          requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>(`[data-line="${lines.length}"]`)?.focus());
        }}
      >
        {t.addLine}
      </Button>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t.chantPace} htmlFor="chantpace">
          <Select id="chantpace" value={chant.pace} onChange={(e) => onSave(change({ pace: e.target.value as ChantPace }))}>
            {CHANT_PACES.map((p) => (
              <option key={p} value={p}>
                {t.chantPaces[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.chantTimes} htmlFor="chanttimes">
          <Select id="chanttimes" value={chant.times} onChange={(e) => onSave(change({ times: Number(e.target.value) }))}>
            {Array.from({ length: MAX_CHANT_TIMES }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n} disabled={n > chant.times && !!now && chantMs({ ...now, times: n }) > CHANT_MAX_MS}>
                {t.chantTimesOf(n)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p aria-live="polite" className={cn('text-[12.5px] font-semibold', tooLong ? 'text-danger' : 'text-ink-2')}>
        {tooLong ? t.chantTooLong(formatDuration(ms)) : now ? t.chantTakes(formatDuration(ms), scene.durationMs < ms - 700) : ''}
      </p>
      <p className="text-[12px] text-ink-3">{t.chantHint}</p>
      {!seen && scene.chant && (
        <div className="space-y-2 rounded-2xl bg-sky-50 p-3">
          <p className="text-[12.5px] font-semibold text-ink-2">{t.chantNotSeen}</p>
          <Field label={t.chantMoveTo} htmlFor="chantplace">
            <Select id="chantplace" value="" disabled={busy} onChange={(e) => e.target.value && onPlace(e.target.value as ChantScene)}>
              <option value="">{t.choosePlace}</option>
              {CHANT_SCENES.map((p) => (
                <option key={p} value={p}>
                  {t.chantScenes[p]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
    </div>
  );
}
