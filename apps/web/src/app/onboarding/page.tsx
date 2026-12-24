'use client';

import { CONTENT_PREFERENCES, COUNTRIES, HUMOR_STYLE_META, HUMOR_STYLES, type HumorStyle, type MeDto, safeNextPath } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Logo } from '@/components/brand';
import { ClubCrest, ClubPicker } from '@/components/club';
import { Button } from '@/components/ui/button';
import { ChoiceCard, Select } from '@/components/ui/form';
import { ProgressBar, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useClubs, useMe } from '@/lib/hooks';
import { useLocale, useT } from '@/i18n/provider';
import { useRegionName } from '@/i18n/regions';
import { withNext } from '@/lib/next-path';



const STEPS = ['club', 'rivals', 'language', 'humour'] as const;

export default function Onboarding() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useMe();
  const t = useT();
  const { setLocale } = useLocale();
  const regionName = useRegionName();
  const clubs = useClubs();
  const [step, setStep] = useState(0);
  const [club, setClub] = useState<string | null>(null);
  const [rivals, setRivals] = useState<string[]>([]);
  const [language, setLanguage] = useState<'en' | 'am'>('en');
  const [country, setCountry] = useState('ET');
  const [humor, setHumor] = useState<HumorStyle[]>(['savage_friendly']);
  const [content, setContent] = useState<string[]>(['memes', 'banter']);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace(withNext('/login', window.location.pathname + window.location.search));
    // A guest has no profile to set up yet.
    if (me.data?.guest && !me.isFetching) router.replace('/signup');
  }, [me.error, me.data, me.isFetching, router]);

  const favorite = useMemo(() => clubs.data?.find((c) => c.id === club) ?? null, [clubs.data, club]);
  const rivalClubs = useMemo(() => clubs.data?.filter((c) => rivals.includes(c.id)) ?? [], [clubs.data, rivals]);

  const save = useMutation({
    mutationFn: () => api<MeDto>('/me/onboarding', { method: 'POST', body: { favoriteClubId: club, rivalClubIds: rivals, language, country, humorStyles: humor, contentPreferences: content } }),
    onSuccess: (data) => {
      qc.setQueryData(['me'], data);
      toast({ tone: 'success', title: t.onboarding.done, description: t.onboarding.doneBody });
      router.replace(safeNextPath(new URLSearchParams(window.location.search).get('next')) ?? '/home');
    },
    onError: (e) => toast({ tone: 'error', title: t.onboarding.couldNotSave, description: errorMessage(e) }),
  });

  const canNext = [!!club, rivals.length > 0, !!country, humor.length > 0 && content.length > 0][step];
  const toggle = <T,>(list: T[], v: T, max: number) => (list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v]);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-chalk/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-3">
          <Logo href="/" />
          <div className="ml-auto hidden w-56 sm:block">
            <ProgressBar value={((step + 1) / STEPS.length) * 100} label={t.onboarding.progress} />
          </div>
          <span className="text-[12px] font-bold text-ink-3">
            {step + 1} / {STEPS.length}
          </span>
        </div>
      </header>

      <div className="mx-auto grid max-w-5xl gap-8 px-5 pb-36 pt-8 lg:grid-cols-[1fr_300px]">
        <section className="animate-rise" key={step}>
          <div className="eyebrow text-pitch">{t.onboarding.steps[STEPS[step]!]}</div>
          {step === 0 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">{t.onboarding.clubTitle}</h1>
              <p className="mt-2 text-[15px] text-ink-3">{t.onboarding.clubBody}</p>
            </>
          )}
          {step === 1 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">{t.onboarding.rivalsTitle}</h1>
              <p className="mt-2 text-[15px] text-ink-3">{t.onboarding.rivalsBody}</p>
            </>
          )}
          {step === 2 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">{t.onboarding.languageTitle}</h1>
              <p className="mt-2 text-[15px] text-ink-3">{t.onboarding.languageBody}</p>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">{t.onboarding.humourTitle}</h1>
              <p className="mt-2 text-[15px] text-ink-3">{t.onboarding.humourBody}</p>
            </>
          )}

          <div className="mt-8">
            {(step === 0 || step === 1) &&
              (clubs.isLoading ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Array.from({ length: 9 }, (_, i) => (
                    <Skeleton key={i} className="h-14 rounded-2xl" />
                  ))}
                </div>
              ) : clubs.error ? (
                <ErrorState error={clubs.error} onRetry={() => clubs.refetch()} />
              ) : step === 0 ? (
                <ClubPicker
                  clubs={clubs.data ?? []}
                  selected={club ? [club] : []}
                  language={language}
                  onToggle={(id) => {
                    setClub(id);
                    setRivals((r) => r.filter((x) => x !== id));
                  }}
                />
              ) : (
                <ClubPicker clubs={clubs.data ?? []} selected={rivals} exclude={club ? [club] : []} max={3} language={language} onToggle={(id) => setRivals((r) => toggle(r, id, 3))} />
              ))}

            {step === 2 && (
              <div className="space-y-6">
                <div className="grid gap-3 sm:grid-cols-2">
                  <ChoiceCard selected={language === 'en'} onClick={() => { setLanguage('en'); setLocale('en'); }} title={t.common.language.en} description={t.onboarding.englishBody} icon={<span className="display text-[32px] text-ink">Aa</span>} />
                  <ChoiceCard selected={language === 'am'} onClick={() => { setLanguage('am'); setLocale('am'); }} title="አማርኛ · Amharic" description={t.onboarding.amharicBody} icon={<span className="am text-[30px] font-bold text-ink">ሀ</span>} />
                </div>
                <div className="max-w-sm">
                  <label htmlFor="country" className="mb-1.5 block text-[13px] font-semibold text-ink-2">
                    {t.onboarding.country}
                  </label>
                  <Select id="country" value={country} onChange={(e) => setCountry(e.target.value)}>
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {regionName(c.code, c.name)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-8">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {HUMOR_STYLES.map((h) => (
                    <ChoiceCard key={h} selected={humor.includes(h)} onClick={() => setHumor((list) => toggle(list, h, 3))} title={t.meta.humor[h].label} description={t.meta.humor[h].blurb} />
                  ))}
                </div>
                <div>
                  <h2 className="mb-3 text-[15px] font-bold text-ink">{t.onboarding.wantToSee}</h2>
                  <div className="flex flex-wrap gap-2">
                    {CONTENT_PREFERENCES.map((c) => {
                      const on = content.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setContent((list) => toggle(list, c, 6))}
                          className={cn('rounded-full px-4 py-2 text-[14px] font-semibold ring-1 transition', on ? 'bg-ink text-chalk ring-ink' : 'bg-paper text-ink ring-line hover:ring-ink-3')}
                        >
                          {t.meta.contentPref[c]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Live fan card */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 overflow-hidden rounded-[28px] bg-ink text-chalk shadow-[var(--shadow-pop)]">
            <div className="relative h-36" style={{ background: favorite ? `linear-gradient(135deg, ${favorite.primaryColor} 0 60%, ${favorite.secondaryColor} 60%)` : '#0E5C3A' }}>
              <div className="pitch-lines absolute inset-0" />
              {favorite && <ClubCrest club={favorite} size={72} className="absolute -bottom-8 left-6 drop-shadow-lg" />}
            </div>
            <div className="px-6 pb-6 pt-11">
              <div className="eyebrow text-chalk/50">{t.onboarding.fanCard}</div>
              <div className="display mt-1 text-[30px]">{me.data?.displayName ?? t.onboarding.you}</div>
              <div className="mt-1 text-[13px] text-chalk/60">{favorite ? (language === 'am' && favorite.nameAm ? favorite.nameAm : favorite.name) : t.onboarding.pickClub}</div>
              <div className="mt-5">
                <div className="eyebrow text-chalk/50">{t.onboarding.rivals}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {rivalClubs.length ? (
                    rivalClubs.map((r) => (
                      <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 py-0.5 pl-0.5 pr-2.5 text-[12px] font-semibold">
                        <ClubCrest club={r} size={20} />
                        {r.shortName}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-chalk/50">{t.onboarding.noRivals}</span>
                  )}
                </div>
              </div>
              <div className="mt-5">
                <div className="eyebrow text-chalk/50">{t.onboarding.style}</div>
                <div className="mt-1 text-[14px] font-semibold">{humor.map((h) => t.meta.humor[h].label).join(' · ')}</div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 pt-3">
          <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep((s) => s - 1)} disabled={step === 0}>
            {t.common.back}
          </Button>
          {step < STEPS.length - 1 ? (
            <Button variant="primary" size="lg" iconRight={<ArrowRight className="size-5" />} onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
              {t.common.continue}
            </Button>
          ) : (
            <Button variant="accent" size="lg" loading={save.isPending} disabled={!canNext} onClick={() => save.mutate()}>
              {t.onboarding.finish}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
