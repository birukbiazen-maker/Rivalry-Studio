'use client';

import { CONTENT_PREFERENCES, COUNTRIES, HUMOR_STYLE_META, HUMOR_STYLES, type HumorStyle, type MeDto } from '@rivalry/shared';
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

const CONTENT_LABELS: Record<(typeof CONTENT_PREFERENCES)[number], string> = {
  memes: 'Memes',
  videos: 'Short videos',
  banter: 'Banter & jokes',
  predictions: 'Predictions',
  match_talk: 'Match talk',
  stories: 'Funny stories',
};

const STEPS = ['Your club', 'Your rivals', 'Language', 'Your humour'] as const;

export default function Onboarding() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useMe();
  const clubs = useClubs();
  const [step, setStep] = useState(0);
  const [club, setClub] = useState<string | null>(null);
  const [rivals, setRivals] = useState<string[]>([]);
  const [language, setLanguage] = useState<'en' | 'am'>('en');
  const [country, setCountry] = useState('ET');
  const [humor, setHumor] = useState<HumorStyle[]>(['savage_friendly']);
  const [content, setContent] = useState<string[]>(['memes', 'banter']);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace('/login?next=/onboarding');
  }, [me.error, router]);

  const favorite = useMemo(() => clubs.data?.find((c) => c.id === club) ?? null, [clubs.data, club]);
  const rivalClubs = useMemo(() => clubs.data?.filter((c) => rivals.includes(c.id)) ?? [], [clubs.data, rivals]);

  const save = useMutation({
    mutationFn: () => api<MeDto>('/me/onboarding', { method: 'POST', body: { favoriteClubId: club, rivalClubIds: rivals, language, country, humorStyles: humor, contentPreferences: content } }),
    onSuccess: (data) => {
      qc.setQueryData(['me'], data);
      toast({ tone: 'success', title: 'You’re in. Kick-off!', description: 'Your feed is tuned to your club and your rivals.' });
      router.replace('/home');
    },
    onError: (e) => toast({ tone: 'error', title: 'Could not save', description: errorMessage(e) }),
  });

  const canNext = [!!club, rivals.length > 0, !!country, humor.length > 0 && content.length > 0][step];
  const toggle = <T,>(list: T[], v: T, max: number) => (list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v]);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-chalk/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-3">
          <Logo href="/" />
          <div className="ml-auto hidden w-56 sm:block">
            <ProgressBar value={((step + 1) / STEPS.length) * 100} label="Onboarding step" />
          </div>
          <span className="text-[12px] font-bold text-ink-3">
            {step + 1} / {STEPS.length}
          </span>
        </div>
      </header>

      <div className="mx-auto grid max-w-5xl gap-8 px-5 pb-36 pt-8 lg:grid-cols-[1fr_300px]">
        <section className="animate-rise" key={step}>
          <div className="eyebrow text-pitch">{STEPS[step]}</div>
          {step === 0 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">Who do you live and die for?</h1>
              <p className="mt-2 text-[15px] text-ink-3">Your club shapes your feed, your communities and your banter. You can change it later (we won’t tell anyone).</p>
            </>
          )}
          {step === 1 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">Now… who do you love to hate?</h1>
              <p className="mt-2 text-[15px] text-ink-3">Pick up to three rivals. These are the clubs the Studio will roast for you.</p>
            </>
          )}
          {step === 2 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">How should we talk to you?</h1>
              <p className="mt-2 text-[15px] text-ink-3">Your default language for creating content. You can create in either language any time.</p>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="display mt-2 text-[44px] text-ink sm:text-[56px]">What’s your comedy style?</h1>
              <p className="mt-2 text-[15px] text-ink-3">Pick up to three. We’ll use these as defaults in the Studio.</p>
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
                  <ChoiceCard selected={language === 'en'} onClick={() => setLanguage('en')} title="English" description="Banter in English" icon={<span className="display text-[32px] text-ink">Aa</span>} />
                  <ChoiceCard selected={language === 'am'} onClick={() => setLanguage('am')} title="አማርኛ · Amharic" description="ቀልድ በአማርኛ" icon={<span className="am text-[30px] font-bold text-ink">ሀ</span>} />
                </div>
                <div className="max-w-sm">
                  <label htmlFor="country" className="mb-1.5 block text-[13px] font-semibold text-ink-2">
                    Where are you watching from?
                  </label>
                  <Select id="country" value={country} onChange={(e) => setCountry(e.target.value)}>
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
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
                    <ChoiceCard key={h} selected={humor.includes(h)} onClick={() => setHumor((list) => toggle(list, h, 3))} title={HUMOR_STYLE_META[h].label} description={HUMOR_STYLE_META[h].blurb} />
                  ))}
                </div>
                <div>
                  <h2 className="mb-3 text-[15px] font-bold text-ink">What do you want to see?</h2>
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
                          {CONTENT_LABELS[c]}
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
              <div className="eyebrow text-chalk/50">Fan card</div>
              <div className="display mt-1 text-[30px]">{me.data?.displayName ?? 'You'}</div>
              <div className="mt-1 text-[13px] text-chalk/60">{favorite ? (language === 'am' && favorite.nameAm ? favorite.nameAm : favorite.name) : 'Pick your club'}</div>
              <div className="mt-5">
                <div className="eyebrow text-chalk/50">Rivals</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {rivalClubs.length ? (
                    rivalClubs.map((r) => (
                      <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 py-0.5 pl-0.5 pr-2.5 text-[12px] font-semibold">
                        <ClubCrest club={r} size={20} />
                        {r.shortName}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-chalk/50">None yet</span>
                  )}
                </div>
              </div>
              <div className="mt-5">
                <div className="eyebrow text-chalk/50">Style</div>
                <div className="mt-1 text-[14px] font-semibold">{humor.map((h) => HUMOR_STYLE_META[h].label).join(' · ')}</div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 pt-3">
          <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep((s) => s - 1)} disabled={step === 0}>
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button variant="primary" size="lg" iconRight={<ArrowRight className="size-5" />} onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
              Continue
            </Button>
          ) : (
            <Button variant="accent" size="lg" loading={save.isPending} disabled={!canNext} onClick={() => save.mutate()}>
              Let’s go
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
