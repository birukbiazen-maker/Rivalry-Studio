'use client';

import {
  captionIdeas,
  CLIP_EFFECTS,
  CLIP_FITS,
  CLIP_SOUNDS,
  CLIP_SPEEDS,
  type ComedyLevel,
  formatDuration,
  FREEZE_MS,
  type Language,
  type MashupSourceDto,
  MAX_CLIP_CAPTION,
  MAX_CLIP_MS,
  MIN_CLIP_MS,
  type MomentDto,
  restyle,
  slip,
  sourceSpanMs,
  type TimelineClip,
  TRANSITIONS,
  trimEnd,
} from '@sceneai/shared';
import { ArrowLeft, ArrowRight, Copy, Dices, Replace, Trash2, Volume2 } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, Segmented, Select, Slider } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { playCues } from '@/lib/sim-sound';
import { useT } from '@/i18n/provider';
import { SourceMark } from './timeline';

/** m:ss.s, for places in a longer video. */
export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${((ms % 60_000) / 1000).toFixed(1).padStart(4, '0')}`;

/** Everything about one clip. The preview follows every change. */
export function ClipInspector({ clip: c, index, count, source, moment, comedy, language, disabled, onChange, onMove, onDuplicate, onDelete, onSwap }: {
  clip: TimelineClip;
  index: number;
  count: number;
  source: MashupSourceDto | undefined;
  moment: MomentDto | undefined;
  comedy: ComedyLevel;
  language: Language;
  disabled: boolean;
  onChange: (next: TimelineClip, gesture?: string) => void;
  onMove: (by: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onSwap: () => void;
}) {
  const all = useT();
  const t = all.mashup;
  const long = source?.durationMs ?? 0;
  const span = sourceSpanMs(c);
  const longest = Math.max(MIN_CLIP_MS, Math.min(MAX_CLIP_MS, Math.floor((long - c.fromMs) / c.speed) + (c.effect === 'freeze' ? FREEZE_MS : 0)));
  const ideas = captionIdeas({ moment: moment ?? null, own: source?.type === 'recording', comedy, language });
  const set = (patch: Partial<TimelineClip>, gesture?: string) => onChange({ ...c, ...patch }, gesture && `${gesture}-${c.id}`);
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] font-bold text-ink">
            <SourceMark index={source?.order ?? 0} />
            <span className="truncate">{source?.title}</span>
          </div>
          <p className="mt-0.5 text-[12px] text-ink-3">
            {clock(c.fromMs)} – {clock(c.fromMs + span)}
            {moment && moment.category !== 'other' ? ` · ${t.category[moment.category]}` : ''}
          </p>
        </div>
        <div className="flex shrink-0">
          <IconButton label={t.earlier} size="sm" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowLeft className="size-4" />
          </IconButton>
          <IconButton label={t.later} size="sm" disabled={index === count - 1} onClick={() => onMove(1)}>
            <ArrowRight className="size-4" />
          </IconButton>
          <IconButton label={t.duplicate} size="sm" onClick={onDuplicate}>
            <Copy className="size-4" />
          </IconButton>
          <IconButton label={t.deleteClip} size="sm" onClick={onDelete} className="hover:text-danger">
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      </div>

      <Button variant="secondary" className="w-full" icon={<Replace className="size-4" />} onClick={onSwap}>
        {t.swap}
      </Button>

      <Field label={t.caption} htmlFor="clip-caption" hint={`${c.caption.length}/${MAX_CLIP_CAPTION}`}>
        <div className="flex gap-2">
          <Input id="clip-caption" value={c.caption} maxLength={MAX_CLIP_CAPTION} placeholder={t.captionPlaceholder} onChange={(e) => set({ caption: e.target.value }, 'caption')} className={cn(language === 'am' && 'am')} />
          <IconButton
            label={t.anotherLine}
            variant="secondary"
            className="size-12 shrink-0"
            onClick={() => {
              const at = ideas.indexOf(c.caption);
              set({ caption: ideas[(at + 1) % ideas.length]! });
            }}
          >
            <Dices className="size-5" />
          </IconButton>
        </div>
      </Field>

      <Slider label={t.startsAt} value={c.fromMs} min={0} max={Math.max(0, long - span)} step={100} onChange={(v) => onChange(slip(c, v, long), `from-${c.id}`)} format={clock} />
      <Slider label={t.lasts} value={c.durationMs} min={MIN_CLIP_MS} max={longest} step={100} onChange={(v) => onChange(trimEnd(c, v - c.durationMs, long), `length-${c.id}`)} format={formatDuration} />

      <div className="space-y-2">
        <div className="text-[13px] font-semibold text-ink-2">{t.speed}</div>
        <Segmented ariaLabel={t.speed} size="sm" value={c.speed} options={CLIP_SPEEDS.map((v) => ({ value: v, label: `${v}×` }))} onChange={(speed) => onChange(restyle(c, { speed }, long))} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t.effect} htmlFor="clip-effect">
          <Select id="clip-effect" value={c.effect} onChange={(e) => onChange(restyle(c, { effect: e.target.value as TimelineClip['effect'] }, long))}>
            {CLIP_EFFECTS.map((v) => (
              <option key={v} value={v}>
                {t.effects[v]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.comesIn} htmlFor="clip-transition">
          <Select id="clip-transition" value={c.transition} disabled={index === 0} onChange={(e) => set({ transition: e.target.value as TimelineClip['transition'] })}>
            {TRANSITIONS.map((v) => (
              <option key={v} value={v}>
                {all.videoEditor.transition[v]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t.sound} htmlFor="clip-sound">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <Select id="clip-sound" value={c.sound} onChange={(e) => set({ sound: e.target.value as TimelineClip['sound'] })}>
              {CLIP_SOUNDS.map((v) => (
                <option key={v} value={v}>
                  {t.sounds[v]}
                </option>
              ))}
            </Select>
          </div>
          <IconButton label={t.hear} variant="secondary" className="size-12 shrink-0" disabled={c.sound === 'none'} onClick={() => c.sound !== 'none' && playCues([{ t: 0, kind: c.sound, gain: 0.8 }])}>
            <Volume2 className="size-5" />
          </IconButton>
        </div>
      </Field>
      {source?.hasSound ? (
        <Slider label={t.volume} value={c.volume} min={0} max={1.5} step={0.05} onChange={(v) => set({ volume: v }, 'volume')} format={(v) => (v === 0 ? t.silent : `${Math.round(v * 100)}%`)} />
      ) : (
        <p className="text-[12.5px] text-ink-3">{t.noSound}</p>
      )}
      <div className="space-y-2">
        <div className="text-[13px] font-semibold text-ink-2">{t.fit}</div>
        <Segmented ariaLabel={t.fit} size="sm" value={c.fit} options={CLIP_FITS.map((v) => ({ value: v, label: t.fits[v] }))} onChange={(fit) => set({ fit })} />
      </div>
    </fieldset>
  );
}
