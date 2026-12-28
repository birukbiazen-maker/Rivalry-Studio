'use client';

import {
  CAPTION_LOOKS,
  COMMENTARY_STYLES,
  FORMAT_EFFECTS,
  FORMAT_KEYS,
  FORMAT_PACES,
  FORMAT_SIDES,
  type FormatKey,
  type FormatRecipe,
  isFormatKey,
  MOMENT_CATEGORIES,
  MUSIC_TRACK_KEYS,
  type OwnFormatDto,
  ownFormatId,
  ownFormatKey,
  recipeOf,
  STORY_ARCS,
  usesFirst,
  usesSecond,
  VOICE_PLANS,
  type VideoLanguage,
} from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Drama, Laugh, ListOrdered, type LucideIcon, Megaphone, Mic, PartyPopper, Pencil, Plus, Scale, Shuffle, SplitSquareHorizontal, Swords, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Segmented, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/provider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

const ICONS: Record<FormatKey, LucideIcon> = { expectation: SplitSquareHorizontal, meanwhile: Shuffle, commentary: Mic, fan: Drama, battle: Swords, comparison: Scale, rivalry: Megaphone, worst: ListOrdered, fails: Laugh, unexpected: PartyPopper };
const FORMATS_KEY = ['mashup-formats'];

/** Something picked from a row of small cards. */
function FormatCard({ selected, icon: Icon, title, body, onClick }: { selected: boolean; icon: LucideIcon; title: string; body?: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn('flex h-full w-full flex-col items-start gap-1 rounded-2xl bg-paper p-3 text-left ring-1 transition', selected ? 'shadow-[var(--shadow-lift)] ring-2 ring-ink' : 'ring-line hover:ring-ink-3')}>
      <Icon className={cn('size-5', selected ? 'text-ink' : 'text-pitch')} aria-hidden />
      <span className="text-[13.5px] font-bold leading-tight text-ink">{title}</span>
      {body && <span className="text-[12px] leading-snug text-ink-3">{body}</span>}
    </button>
  );
}

/** The ready-made formats and the creator's own. Picking one brings its voices and its music along. */
export function Formats({ format, language, onPick }: { format: string | null; language: VideoLanguage; onPick: (key: string, recipe: FormatRecipe) => void }) {
  const t = useT().mashup;
  const own = useQuery({ queryKey: FORMATS_KEY, queryFn: () => api<OwnFormatDto[]>('/mashup-formats') });
  const [editing, setEditing] = useState<{ id: string | null; name: string; recipe: FormatRecipe } | null>(null);
  const mine = own.data?.find((f) => f.id === ownFormatId(format));
  return (
    <section>
      <h2 className="text-[17px] font-bold text-ink">{t.formatTitle}</h2>
      <p className="mb-3 text-[13px] text-ink-3">{t.formatBody}</p>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" data-testid="formats">
        {FORMAT_KEYS.map((key) => (
          <li key={key}>
            <FormatCard selected={format === key} icon={ICONS[key]} title={t.formats[key].label} body={t.formats[key].body} onClick={() => onPick(key, recipeOf(key, language))} />
          </li>
        ))}
      </ul>
      {!!own.data?.length && (
        <>
          <h3 className="mb-2 mt-5 text-[14px] font-bold text-ink">{t.yourFormats}</h3>
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" data-testid="own-formats">
            {own.data.map((f) => (
              <li key={f.id}>
                <FormatCard selected={mine?.id === f.id} icon={BookOpen} title={f.name} body={t.arcs[f.recipe.arc]} onClick={() => onPick(ownFormatKey(f.id), f.recipe)} />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {mine ? (
          <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing({ ...mine })}>
            {t.editFormat}
          </Button>
        ) : (
          isFormatKey(format) && (
            <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing({ id: null, name: '', recipe: recipeOf(format, language) })}>
              {t.customise}
            </Button>
          )
        )}
        <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setEditing({ id: null, name: '', recipe: recipeOf('commentary', language) })}>
          {t.newFormat}
        </Button>
      </div>
      {editing && <FormatDialog key={editing.id ?? 'new'} start={editing} onClose={() => setEditing(null)} onSaved={(f) => onPick(ownFormatKey(f.id), f.recipe)} />}
    </section>
  );
}

function FormatDialog({ start, onClose, onSaved }: { start: { id: string | null; name: string; recipe: FormatRecipe }; onClose: () => void; onSaved: (f: OwnFormatDto) => void }) {
  const all = useT();
  const t = all.mashup;
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(start.name);
  const [r, setRecipe] = useState(start.recipe);
  const set = (patch: Partial<FormatRecipe>) => setRecipe((now) => ({ ...now, ...patch }));
  const onError = (e: unknown) => toast({ tone: 'error', title: t.didntWork, description: errorMessage(e) });
  const save = useMutation({
    mutationFn: () =>
      api<OwnFormatDto>(start.id ? `/mashup-formats/${start.id}` : '/mashup-formats', {
        method: start.id ? 'PUT' : 'POST',
        // A word that this story never writes isn't kept.
        body: { name: name.trim(), recipe: { ...r, first: usesFirst(r.arc) ? r.first : '', second: usesSecond(r.arc) ? r.second : '' } },
      }),
    onSuccess: (f) => {
      qc.setQueryData<OwnFormatDto[]>(FORMATS_KEY, (now = []) => (now.some((x) => x.id === f.id) ? now.map((x) => (x.id === f.id ? f : x)) : [...now, f]));
      toast({ tone: 'success', title: t.formatSaved });
      onSaved(f);
      onClose();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api(`/mashup-formats/${start.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.setQueryData<OwnFormatDto[]>(FORMATS_KEY, (now = []) => now.filter((x) => x.id !== start.id));
      toast({ tone: 'info', title: t.formatDeleted });
      onClose();
    },
    onError,
  });
  const select = <K extends 'arc' | 'sides' | 'look' | 'music' | 'style'>(id: K, label: string, options: readonly FormatRecipe[K][], text: (o: FormatRecipe[K]) => string) => (
    <Field label={label} htmlFor={`format-${id}`}>
      <Select id={`format-${id}`} value={r[id]} onChange={(e) => set({ [id]: e.target.value } as Partial<FormatRecipe>)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {text(o)}
          </option>
        ))}
      </Select>
    </Field>
  );
  const word = (id: 'first' | 'second' | 'opening' | 'ending', label: string) => (
    <Field label={label} htmlFor={`format-${id}`}>
      <Input id={`format-${id}`} value={r[id]} maxLength={40} onChange={(e) => set({ [id]: e.target.value })} />
    </Field>
  );
  const row = <T extends string>(label: string, value: T, options: readonly T[], text: (o: T) => string, onChange: (v: T) => void) => (
    <div className="space-y-2">
      <div className="text-[13px] font-semibold text-ink-2">{label}</div>
      <Segmented ariaLabel={label} size="sm" value={value} options={options.map((o) => ({ value: o, label: text(o) }))} onChange={onChange} />
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={t.formatDialog}
      description={t.formatDialogBody}
      footer={
        <>
          {start.id && (
            <Button variant="ghost" className="text-danger sm:mr-auto" icon={<Trash2 className="size-4" />} loading={remove.isPending} onClick={() => remove.mutate()}>
              {t.formatDelete}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="accent" disabled={name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>
            {t.formatSave}
          </Button>
        </>
      }
    >
      <div className="space-y-5 pb-4">
        <Field label={t.formatName} htmlFor="format-name">
          <Input id="format-name" value={name} maxLength={40} placeholder={t.formatNamePlaceholder} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {select('arc', t.arc, STORY_ARCS, (o) => t.arcs[o])}
          {select('sides', t.sides, FORMAT_SIDES, (o) => t.sidesOf[o])}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {row(t.pace, r.pace, FORMAT_PACES, (o) => t.paces[o], (pace) => set({ pace }))}
          {row(t.amount, r.effects, FORMAT_EFFECTS, (o) => t.amounts[o], (effects) => set({ effects }))}
        </div>
        <div className="space-y-2">
          <div className="text-[13px] font-semibold text-ink-2">{t.favours}</div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.favours}>
            {MOMENT_CATEGORIES.filter((c) => c !== 'other' && c !== 'talking').map((c) => {
              const on = r.favours.includes(c);
              return (
                <button key={c} type="button" aria-pressed={on} disabled={!on && r.favours.length >= 8} onClick={() => set({ favours: on ? r.favours.filter((x) => x !== c) : [...r.favours, c] })} className={cn('rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 transition disabled:opacity-40', on ? 'bg-ink text-chalk ring-ink' : 'bg-paper text-ink-2 ring-line hover:ring-ink-3')}>
                  {t.category[c]}
                </button>
              );
            })}
          </div>
          <p className="text-[12px] text-ink-3">{t.favoursHint}</p>
        </div>
        <fieldset className="space-y-3 border-t border-line pt-4">
          <legend className="sr-only">{t.words}</legend>
          <div>
            <div className="text-[14px] font-bold text-ink" aria-hidden>
              {t.words}
            </div>
            <p className="text-[12px] text-ink-3">{t.wordsHint}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {usesFirst(r.arc) && word('first', r.arc === 'countdown' ? t.countWord : r.arc === 'meanwhile' ? t.meanwhileWord : t.firstWord)}
            {usesSecond(r.arc) && word('second', t.secondWord)}
            {word('opening', t.openingWord)}
            {word('ending', t.endingWord)}
          </div>
        </fieldset>
        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          {select('look', t.look, CAPTION_LOOKS, (o) => t.looks[o])}
          {select('music', t.musicOf, MUSIC_TRACK_KEYS, (o) => all.videoEditor.music[o as keyof typeof all.videoEditor.music].label)}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {row(t.whoTitle, r.voices, VOICE_PLANS, (o) => t.who[o], (voices) => set({ voices }))}
          {r.voices !== 'none' && select('style', t.manner, COMMENTARY_STYLES, (o) => t.styles[o].label)}
        </div>
      </div>
    </Dialog>
  );
}
