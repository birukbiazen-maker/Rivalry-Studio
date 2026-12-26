'use client';

import {
  CAPTION_LOOKS,
  type CaptionLook,
  captionIdeas,
  CLIP_EFFECTS,
  CLIP_FITS,
  CLIP_MARKS,
  CLIP_SOUNDS,
  CLIP_SPEEDS,
  type ComedyLevel,
  type CommentaryStyle,
  formatDuration,
  isSaid,
  lengthOnMs,
  LINE_SPEAKERS,
  type MashupSourceDto,
  MAX_CLIP_CAPTION,
  MAX_CLIP_MS,
  MAX_SAY,
  MIN_CLIP_MS,
  type MomentDto,
  restyle,
  sayIdeas,
  slip,
  sourceSpanMs,
  type TimelineClip,
  TRANSITIONS,
  trimEnd,
  type VideoLanguage,
} from '@sceneai/shared';
import { ArrowLeft, ArrowRight, Copy, Crosshair, Dices, Mic, Play, Replace, Rewind, Trash2, UserRound, Volume2, WandSparkles } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, Segmented, Select, Slider, Switch, Textarea } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { inLanguage } from '@/lib/language';
import { playCues } from '@/lib/sim-sound';
import { useT } from '@/i18n/provider';
import type { Spoken } from './speech';
import { SourceMark } from './timeline';

/** m:ss.s, for places in a longer video. */
export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${((ms % 60_000) / 1000).toFixed(1).padStart(4, '0')}`;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-line pt-4">
      <h3 className="text-[14px] font-bold text-ink">{title}</h3>
      {children}
    </section>
  );
}

/** Everything about one clip. The preview follows every change. */
export function ClipInspector({ clip: c, index, count, source, moment, comedy, style, two, language, disabled, speech, act, onChange }: {
  clip: TimelineClip;
  index: number;
  count: number;
  source: MashupSourceDto | undefined;
  moment: MomentDto | undefined;
  comedy: ComedyLevel;
  style: CommentaryStyle;
  /** Two commentators in this video. */
  two: boolean;
  language: VideoLanguage;
  disabled: boolean;
  /** Its line in the finished video, and what it takes to hear it. */
  speech: { on: boolean; line: Spoken | undefined; cost: number; busy: boolean; onSpeak: () => void; onSwitchOn: () => void };
  act: { move: (by: -1 | 1) => void; duplicate: () => void; remove: () => void; swap: () => void; suggest: (() => void) | null; replay: (() => void) | null; react: (() => void) | null; aim: () => void; aiming: boolean };
  onChange: (next: TimelineClip, gesture?: string) => void;
}) {
  const all = useT();
  const t = all.mashup;
  const long = source?.durationMs ?? 0;
  const span = sourceSpanMs(c);
  const longest = Math.max(MIN_CLIP_MS, Math.min(MAX_CLIP_MS, lengthOnMs(c, long - c.fromMs)));
  const ideas = captionIdeas({ moment: moment ?? null, own: source?.type === 'recording', comedy, language });
  const place = index === 0 ? 'first' : index === count - 1 ? 'last' : 'inside';
  const sayings = sayIdeas({ moment: moment ?? null, by: c.by, style, two: two || c.by === 'b', place, language });
  const set = (patch: Partial<TimelineClip>, gesture?: string) => onChange({ ...c, ...patch }, gesture && `${gesture}-${c.id}`);
  const playing = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => playing.current?.pause(), []);
  const hear = () => {
    const url = speech.line?.voice?.audio.url;
    if (!url) return speech.onSpeak();
    playing.current?.pause();
    playing.current = new Audio(url);
    void playing.current.play().catch(() => undefined);
  };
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
          <IconButton label={t.earlier} size="sm" disabled={index === 0} onClick={() => act.move(-1)}>
            <ArrowLeft className="size-4" />
          </IconButton>
          <IconButton label={t.later} size="sm" disabled={index === count - 1} onClick={() => act.move(1)}>
            <ArrowRight className="size-4" />
          </IconButton>
          <IconButton label={t.duplicate} size="sm" onClick={act.duplicate}>
            <Copy className="size-4" />
          </IconButton>
          <IconButton label={t.deleteClip} size="sm" onClick={act.remove} className="hover:text-danger">
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={<Replace className="size-4" />} onClick={act.swap}>
          {t.swap}
        </Button>
        {act.suggest && (
          <Button size="sm" variant="secondary" icon={<WandSparkles className="size-4" />} onClick={act.suggest}>
            {t.suggest}
          </Button>
        )}
        {act.replay && (
          <Button size="sm" variant="secondary" icon={<Rewind className="size-4" />} onClick={act.replay}>
            {t.addReplay}
          </Button>
        )}
        {act.react && (
          <Button size="sm" variant="secondary" icon={<UserRound className="size-4" />} onClick={act.react}>
            {t.reactHere}
          </Button>
        )}
      </div>

      <div className="space-y-3">
        <Field label={t.caption} htmlFor="clip-caption" hint={`${c.caption.length}/${MAX_CLIP_CAPTION}`}>
          <div className="flex gap-2">
            <Input id="clip-caption" value={c.caption} maxLength={MAX_CLIP_CAPTION} placeholder={t.captionPlaceholder} onChange={(e) => set({ caption: e.target.value }, 'caption')} {...inLanguage(language)} />
            <IconButton label={t.anotherLine} variant="secondary" className="size-12 shrink-0" onClick={() => set({ caption: ideas[(ideas.indexOf(c.caption) + 1) % ideas.length]! })}>
              <Dices className="size-5" />
            </IconButton>
          </div>
        </Field>
        <Field label={t.look} htmlFor="clip-look">
          <Select id="clip-look" value={c.look} disabled={!c.caption} onChange={(e) => set({ look: e.target.value as CaptionLook })}>
            {CAPTION_LOOKS.map((v) => (
              <option key={v} value={v}>
                {t.looks[v]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Part title={t.commentary}>
        {speech.on ? (
          <>
            <Field label={t.line} htmlFor="clip-say" hint={t.lineHint}>
              <div className="flex gap-2">
                <Textarea id="clip-say" value={c.say} maxLength={MAX_SAY} rows={2} placeholder={t.linePlaceholder} onChange={(e) => set({ say: e.target.value.replace(/\n/g, ' ') }, 'say')} className="min-h-[76px]" {...inLanguage(language)} />
                <IconButton label={t.anotherSaying} variant="secondary" className="size-12 shrink-0" onClick={() => set({ say: sayings[(sayings.indexOf(c.say) + 1) % sayings.length]! })}>
                  <Dices className="size-5" />
                </IconButton>
              </div>
            </Field>
            {speech.line?.place.over && (
              <p role="alert" className="text-[12.5px] font-semibold text-danger">
                {t.lineTooLong}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Segmented ariaLabel={t.speaker} size="sm" value={c.by} options={LINE_SPEAKERS.map((v) => ({ value: v, label: t.speakers[v] }))} onChange={(by) => set({ by })} />
              {isSaid(c.say) && (
                <Button size="sm" variant="secondary" icon={speech.line?.voice ? <Play className="size-4" /> : <Mic className="size-4" />} loading={speech.busy && !speech.line?.voice} onClick={hear}>
                  {speech.line?.voice ? t.playLine : t.hearLine(speech.cost)}
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="text-[13px] text-ink-3">
            {t.commentaryOff}{' '}
            <button type="button" className="font-semibold text-ink underline" onClick={speech.onSwitchOn}>
              {t.commentaryOn}
            </button>
          </p>
        )}
      </Part>

      <Part title={t.partPicture}>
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
          <Field label={t.mark} htmlFor="clip-mark">
            <Select id="clip-mark" value={c.mark} onChange={(e) => set({ mark: e.target.value as TimelineClip['mark'] })}>
              {CLIP_MARKS.map((v) => (
                <option key={v} value={v}>
                  {t.marks[v]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div>
          <div className="flex flex-wrap gap-2">
            <Button id="clip-aim" size="sm" variant={act.aiming ? 'primary' : 'secondary'} aria-pressed={act.aiming} icon={<Crosshair className="size-4" />} onClick={act.aim}>
              {c.spot ? t.aimAgain : t.aim}
            </Button>
            {c.spot && (
              <Button size="sm" variant="ghost" onClick={() => set({ spot: null })}>
                {t.aimOff}
              </Button>
            )}
          </div>
          <p className="mt-1.5 text-[12px] text-ink-3">{t.aimWhy}</p>
        </div>
        <div className="space-y-2">
          <div className="text-[13px] font-semibold text-ink-2">{t.fit}</div>
          <Segmented ariaLabel={t.fit} size="sm" value={c.fit} options={CLIP_FITS.map((v) => ({ value: v, label: t.fits[v] }))} onChange={(fit) => set({ fit })} />
        </div>
        <Switch label={t.isReplay} checked={c.replay} onCheckedChange={(replay) => set({ replay })} />
      </Part>

      <Part title={t.partTiming}>
        <Slider label={t.startsAt} value={c.fromMs} min={0} max={Math.max(0, long - span)} step={100} onChange={(v) => onChange(slip(c, v, long), `from-${c.id}`)} format={clock} />
        <Slider label={t.lasts} value={c.durationMs} min={MIN_CLIP_MS} max={longest} step={100} onChange={(v) => onChange(trimEnd(c, v - c.durationMs, long), `length-${c.id}`)} format={formatDuration} />
        <div className="space-y-2">
          <div className="text-[13px] font-semibold text-ink-2">{t.speed}</div>
          <Segmented ariaLabel={t.speed} size="sm" value={c.speed} options={CLIP_SPEEDS.map((v) => ({ value: v, label: `${v}×` }))} onChange={(speed) => onChange(restyle(c, { speed }, long))} />
        </div>
        <Field label={t.comesIn} htmlFor="clip-transition">
          <Select id="clip-transition" value={c.transition} disabled={index === 0} onChange={(e) => set({ transition: e.target.value as TimelineClip['transition'] })}>
            {TRANSITIONS.map((v) => (
              <option key={v} value={v}>
                {all.videoEditor.transition[v]}
              </option>
            ))}
          </Select>
        </Field>
      </Part>

      <Part title={t.partSound}>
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
      </Part>
    </fieldset>
  );
}
