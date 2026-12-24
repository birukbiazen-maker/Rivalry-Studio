'use client';

import {
  COLOURED_HEADWEAR,
  DEFAULT_FAN,
  FAN_BEARDS,
  FAN_BOTTOMS,
  FAN_GLASSES,
  FAN_HAIR,
  FAN_HEADWEAR,
  FAN_TOPS,
  FAN_VOICES,
  HAIR_COLOURS,
  HEADWEAR_COLOURS,
  lookBrand,
  type MeDto,
  type MyFan,
  randomFan,
  safeNextPath,
  SKIN_TONES,
} from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Camera, Check, Dices, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useMemo, useState } from 'react';
import { FanParts } from '@/components/friend-fan';
import { clubColour, FanPortrait, FanPreview, type FanView } from '@/components/my-fan';
import { useMyVoice } from '@/components/my-voice';
import { Button } from '@/components/ui/button';
import { Segmented, Switch } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useLocale, useT } from '@/i18n/provider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as T[];

export default function MyFanPage() {
  const me = useMe();
  if (!me.data)
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-96 rounded-3xl" />
        <Skeleton className="h-96 rounded-3xl" />
      </div>
    );
  return (
    <Suspense>
      <Designer me={me.data} />
    </Suspense>
  );
}

/** One choice out of a few, as pictures, colours or words. Real radio buttons, so arrow keys and screen readers work. */
function Choices<T extends string>({ name, label, value, options, onChange, picture, colour, text, disabled, children }: { name: string; label: string; value: T; options: readonly T[]; onChange: (v: T) => void; picture?: (v: T) => ReactNode; colour?: (v: T) => string; text: (v: T) => string; disabled?: (v: T) => boolean; children?: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-[14px] font-bold text-ink">{label}</legend>
      <div className={cn('grid gap-2', picture ? 'grid-cols-[repeat(auto-fill,minmax(84px,1fr))]' : 'flex flex-wrap')}>
        {options.map((o) => (
          <label key={o} className={cn('relative cursor-pointer', disabled?.(o) && 'cursor-not-allowed')} title={colour ? text(o) : undefined}>
            <input type="radio" name={name} value={o} checked={value === o} disabled={disabled?.(o)} onChange={() => onChange(o)} className="peer sr-only" />
            {picture ? (
              <span className="block overflow-hidden rounded-2xl bg-white text-center ring-1 ring-line-2 transition hover:ring-ink-3 peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pitch">
                {picture(o)}
                <span className="block px-1 py-1.5 text-[12px] font-semibold leading-tight text-ink">{text(o)}</span>
              </span>
            ) : colour ? (
              <>
                <span className="grid size-11 place-items-center rounded-full ring-1 ring-ink/25 transition peer-checked:ring-[3px] peer-checked:ring-ink peer-checked:ring-offset-2 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-pitch" style={{ background: colour(o) }}>
                  {value === o && (
                    <span className="grid size-5 place-items-center rounded-full bg-lime text-ink">
                      <Check className="size-3.5" strokeWidth={3} aria-hidden />
                    </span>
                  )}
                </span>
                <span className="sr-only">{text(o)}</span>
              </>
            ) : (
              <span className="flex min-h-11 items-center rounded-full bg-white px-4 text-[13.5px] font-semibold text-ink ring-1 ring-line-2 transition hover:ring-ink-3 peer-checked:bg-ink peer-checked:text-chalk peer-checked:ring-ink peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pitch peer-disabled:bg-chalk peer-disabled:text-ink-3">
                {text(o)}
              </span>
            )}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

function Designer({ me }: { me: MeDto }) {
  const words = useT();
  const t = words.myFan;
  const { locale } = useLocale();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const next = safeNextPath(useSearchParams().get('next'));
  const myVoice = useMyVoice().data;
  const voiceReady = myVoice?.voice?.status === 'READY';
  const [fan, setFan] = useState<MyFan>(me.fan ?? DEFAULT_FAN);
  const [view, setView] = useState<FanView>('street');
  const [deleting, setDeleting] = useState(false);
  const set = (change: Partial<MyFan>) => setFan((f) => ({ ...f, ...change }));
  const club = clubColour(me.favoriteClub);
  const rival = me.rivalClubs[0] ?? null;
  const brand = useMemo(() => lookBrand(me.favoriteClub, rival, locale), [me.favoriteClub, rival, locale]);
  const same = me.fan !== null && JSON.stringify(me.fan) === JSON.stringify({ ...me.fan, ...fan });
  /** Every video that is open or cached is drawn with the new look. */
  const took = (d: MeDto) => {
    qc.setQueryData(['me'], d);
    void qc.invalidateQueries({ queryKey: ['video'] });
    void qc.invalidateQueries({ queryKey: ['fan-parts'] });
  };
  const put = () => api<MeDto>('/me/fan', { method: 'PUT', body: fan });
  const save = useMutation({
    mutationFn: put,
    onSuccess: (d) => {
      took(d);
      toast({ tone: 'success', title: t.saved, description: t.savedBody, action: next ? undefined : { label: t.makeVideo, onClick: () => router.push('/studio/video/new') } });
      if (next) router.push(next);
    },
    onError: (e) => toast({ tone: 'error', title: t.notSaved, description: errorMessage(e) }),
  });
  const photo = useMutation({
    // The picture is of the saved fan: save this one first.
    mutationFn: async () => {
      if (!same) took(await put());
      return api<MeDto>('/me/fan/photo', { method: 'POST' });
    },
    onSuccess: (d) => {
      took(d);
      toast({ tone: 'success', title: t.photoDone });
    },
    onError: (e) => toast({ tone: 'error', title: t.photoFailed, description: errorMessage(e) }),
  });
  const remove = useMutation({
    mutationFn: () => api<MeDto>('/me/fan', { method: 'DELETE' }),
    onSuccess: (d) => {
      took(d);
      setDeleting(false);
      setFan(DEFAULT_FAN);
      toast({ tone: 'success', title: t.deleted });
    },
    onError: (e) => toast({ tone: 'error', title: t.notDeleted, description: errorMessage(e) }),
  });
  const portrait = (change: Partial<MyFan>) => <FanPortrait fan={{ ...fan, ...change }} club={club} className="aspect-square w-full" />;

  return (
    <div className="mx-auto max-w-5xl">
      {next && (
        <Link href={next} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-2 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden /> {words.common.back}
        </Link>
      )}
      <h1 className="display text-[44px] text-ink sm:text-[52px]">{t.title}</h1>
      <p className="mb-5 mt-1 max-w-2xl text-[15px] text-ink-3">{t.intro}</p>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start lg:gap-5">
        {/* The moving picture stays in sight while choosing (on phones, only the picture). */}
        <div className="contents lg:sticky lg:top-20 lg:block">
          <div className="sticky top-[60px] z-10 -mx-4 bg-chalk px-4 pb-2 pt-1 sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:p-0">
            <FanPreview fan={fan} brand={brand} view={view} className="h-[27dvh] min-h-44 rounded-3xl lg:h-[min(56dvh,520px)]" />
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 lg:mt-3">
            <Segmented size="sm" ariaLabel={t.view} value={view} onChange={setView} options={(['street', 'pitch'] as const).map((v) => ({ value: v, label: t.views[v] }))} />
            <Button size="sm" variant="secondary" icon={<Dices className="size-4" aria-hidden />} onClick={() => setFan((f) => randomFan(f.voice))}>
              {t.surprise}
            </Button>
          </div>
          <p className="mt-2 text-[12.5px] text-ink-3">{t.clubNote}</p>
        </div>
        <div className="mt-4 lg:mt-0">
          <Card className="space-y-6 p-5">
            <Choices name="skin" label={t.skin} value={fan.skin} options={keys(SKIN_TONES)} onChange={(skin) => set({ skin })} colour={(v) => SKIN_TONES[v]} text={(v) => t.tone(keys(SKIN_TONES).indexOf(v) + 1)} />
            <Choices name="headwear" label={t.headwear} value={fan.headwear} options={FAN_HEADWEAR} onChange={(headwear) => set({ headwear })} picture={(headwear) => portrait({ headwear })} text={(v) => t.headwears[v]} />
            {COLOURED_HEADWEAR.includes(fan.headwear) && (
              <Choices name="headwear-colour" label={t.headwearColour} value={fan.headwearColour} options={keys(HEADWEAR_COLOURS)} onChange={(headwearColour) => set({ headwearColour })} colour={(v) => HEADWEAR_COLOURS[v] ?? club} text={(v) => t.headwearColours[v]} />
            )}
            {fan.headwear === 'headscarf' ? (
              <p className="text-[13.5px] text-ink-3">{t.hairCovered}</p>
            ) : (
              <>
                <Choices name="hair" label={t.hair} value={fan.hair} options={FAN_HAIR} onChange={(hair) => set({ hair })} picture={(hair) => portrait({ hair, headwear: 'none' })} text={(v) => t.hairs[v]} />
                {fan.hair !== 'bald' && <Choices name="hair-colour" label={t.hairColour} value={fan.hairColour} options={keys(HAIR_COLOURS)} onChange={(hairColour) => set({ hairColour })} colour={(v) => HAIR_COLOURS[v]} text={(v) => t.hairColours[v]} />}
              </>
            )}
            <Choices name="beard" label={t.beard} value={fan.beard} options={FAN_BEARDS} onChange={(beard) => set({ beard })} picture={(beard) => portrait({ beard })} text={(v) => t.beards[v]} />
            <Choices name="glasses" label={t.glasses} value={fan.glasses} options={FAN_GLASSES} onChange={(glasses) => set({ glasses })} picture={(glasses) => portrait({ glasses })} text={(v) => t.glassesKinds[v]} />
            <Choices name="top" label={t.top} value={fan.top} options={FAN_TOPS} onChange={(top) => set({ top })} text={(v) => t.tops[v]} />
            <Choices name="bottoms" label={t.bottoms} value={fan.bottoms} options={FAN_BOTTOMS} onChange={(bottoms) => set({ bottoms })} text={(v) => t.bottomsKinds[v]} />
            <Switch label={t.scarf} description={t.scarfHint} checked={fan.scarf} onCheckedChange={(scarf) => set({ scarf })} />
            <Choices name="voice" label={t.voice} value={fan.voice} options={FAN_VOICES} onChange={(voice) => set({ voice })} text={(v) => t.voices[v]} disabled={(v) => v === 'mine' && !voiceReady && fan.voice !== 'mine'}>
              <p className="mt-2 text-[12.5px] text-ink-3">
                {t.voiceHint}{' '}
                {myVoice?.available && !voiceReady && (
                  <Link href="/settings#my-voice" className="font-semibold text-ink underline">
                    {t.saveVoice}
                  </Link>
                )}
              </p>
            </Choices>
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
              <Button size="sm" variant="secondary" icon={<Camera className="size-4" aria-hidden />} loading={photo.isPending} disabled={save.isPending} onClick={() => photo.mutate()}>
                {t.photo}
              </Button>
              {me.fan && (
                <Button size="sm" variant="ghost" className="text-danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setDeleting(true)}>
                  {t.delete}
                </Button>
              )}
            </div>
          </Card>
          {/* Always in reach; on phones, above the tab bar. */}
          <div className="sticky bottom-[84px] z-10 mt-4 lg:bottom-4">
            <Button size="lg" className="w-full shadow-[var(--shadow-pop)] disabled:opacity-100 disabled:bg-[#d9d5ca] disabled:text-ink-2" disabled={same || photo.isPending} loading={save.isPending} onClick={() => save.mutate()}>
              {same ? t.saved : t.save}
            </Button>
          </div>
        </div>
      </div>
      <FanParts />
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
    </div>
  );
}
