'use client';

import {
  ASPECT_RATIO_KEYS,
  ASPECT_RATIOS,
  type AspectRatio,
  type BillingOverviewDto,
  estimateVideoCredits,
  type FixturesResponse,
  HUMOR_STYLE_META,
  HUMOR_STYLES,
  type HumorStyle,
  type JobDto,
  VIDEO_DURATIONS,
  VIDEO_FORMAT_META,
  VIDEO_FORMATS,
  type VideoFormat,
  type VideoProjectDto,
} from '@rivalry/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Clapperboard, Coins, Lock, PenLine, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ClubCrest } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { ClapperArt } from '@/components/illustrations';
import { Button, ButtonLink } from '@/components/ui/button';
import { ChoiceCard, Field, Segmented, Select, Textarea } from '@/components/ui/form';
import { Badge, Card, ProgressBar } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError, newKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useClubs, useMe } from '@/lib/hooks';
import { useJob } from '@/lib/use-job';

const STEPS = ['Idea', 'Settings', 'Review'] as const;
const SCENES_FOR: Record<number, number> = { 15: 4, 30: 6, 45: 8, 60: 10 };

export default function NewVideo() {
  const router = useRouter();
  const toast = useToast();
  const me = useMe();
  const clubs = useClubs();
  const billing = useQuery({ queryKey: ['billing'], queryFn: () => api<BillingOverviewDto>('/billing/overview') });
  const [step, setStep] = useState(0);
  const [idea, setIdea] = useState('');
  const [format, setFormat] = useState<VideoFormat>('derby_roast');
  const [fixtureId, setFixtureId] = useState<string | null>(null);
  const [durationSec, setDuration] = useState<15 | 30 | 45 | 60>(15);
  const [language, setLanguage] = useState<'en' | 'am'>('en');
  const [aspect, setAspect] = useState<AspectRatio>('9:16');
  const [humor, setHumor] = useState<HumorStyle>('savage_friendly');
  const [clubId, setClubId] = useState<string>('');
  const [rivalId, setRivalId] = useState<string>('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);

  useEffect(() => {
    if (!me.data) return;
    setLanguage(me.data.language);
    setClubId((v) => v || me.data.favoriteClub?.id || '');
    setRivalId((v) => v || me.data.rivalClubs[0]?.id || '');
  }, [me.data]);

  const fixtures = useQuery({ queryKey: ['fixtures', 'video', clubId], queryFn: () => api<FixturesResponse>(`/football/fixtures?window=all&limit=6${clubId ? `&clubId=${clubId}` : ''}`), enabled: !!clubId });
  const maxSeconds = billing.data?.plan.limits.maxVideoSeconds ?? 15;
  const estimate = useMemo(() => estimateVideoCredits(SCENES_FOR[durationSec] ?? 6, durationSec, billing.data ? (billing.data.costs as never) : undefined), [durationSec, billing.data]);
  const club = clubs.data?.find((c) => c.id === clubId);
  const rival = clubs.data?.find((c) => c.id === rivalId);

  const create = useMutation({
    mutationFn: () =>
      api<{ project: VideoProjectDto; job: JobDto }>('/video/projects', {
        method: 'POST',
        idempotencyKey: newKey(),
        body: { idea, format, durationSec, language, humorStyle: humor, aspectRatio: aspect, clubId: clubId || null, rivalClubId: rivalId || null, fixtureId },
      }),
    onSuccess: (r) => {
      setProjectId(r.project.id);
      setJobId(r.job.id);
      me.refetch();
    },
    onError: (e) => {
      const upgrade = e instanceof ApiError && (e.code === 'plan_limit' || e.code === 'insufficient_credits');
      toast({ tone: 'error', title: 'Couldn’t start your video', description: errorMessage(e), action: upgrade ? { label: 'Plans', onClick: () => router.push('/billing') } : undefined });
    },
  });
  const job = useJob(jobId, (j) => {
    if (j.status === 'SUCCEEDED' && projectId) router.replace(`/studio/video/${projectId}`);
  });

  if (jobId) {
    const failed = job?.status === 'FAILED' || job?.status === 'CANCELLED';
    return (
      <div className="mx-auto max-w-xl py-10 text-center">
        <ClapperArt className="mx-auto w-48" />
        <h1 className="display mt-4 text-[44px] text-ink">{failed ? 'The script didn’t land' : 'Writing your script'}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{failed ? (job?.error ?? 'Credits were refunded.') : (job?.message ?? 'Warming up the writers’ room…')}</p>
        {!failed && <ProgressBar value={Math.max(6, job?.progress ?? 6)} label="Storyboard progress" className="mt-6" />}
        <p className="mt-4 text-[12.5px] text-ink-4">You can leave this page — the storyboard keeps writing and will be waiting in My creations.</p>
        {failed && (
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="secondary" onClick={() => setJobId(null)}>
              Edit idea
            </Button>
            <ButtonLink href="/creations">My creations</ButtonLink>
          </div>
        )}
      </div>
    );
  }

  const canNext = [idea.trim().length >= 8, durationSec <= maxSeconds && clubId !== rivalId, true][step];

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <div className="eyebrow text-pitch">Video studio · step {step + 1} of 3</div>
          <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{['What’s the bit?', 'Shape the cut', 'Ready to roll'][step]}</h1>
        </div>
        <div className="hidden w-48 sm:block">
          <ProgressBar value={((step + 1) / 3) * 100} label="Wizard step" />
        </div>
      </div>

      {step === 0 && (
        <div className="space-y-6 animate-rise">
          <Card className="p-5">
            <Field label="Your idea" htmlFor="idea" hint={`${idea.length}/600 · One or two sentences is plenty — the AI writes the script.`}>
              <Textarea
                id="idea"
                lang={language}
                className={cn('min-h-28 text-[16px]', language === 'am' && 'am')}
                value={idea}
                maxLength={600}
                onChange={(e) => setIdea(e.target.value)}
                placeholder={language === 'am' ? 'የቡና ደጋፊዎች ከደርቢው በፊት ትልቅ ዕቅድ ሲያወጡ፣ የጊዮርጊስ ደጋፊዎች ቡናቸውን እየጠጡ ይዝናናሉ…' : 'Our fans sip buna calmly while the rivals draw up a ridiculous derby plan…'}
              />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                'A fan explains why this is finally our year — for the ninth year running',
                'The rival defence as an Addis minibus taxi: always room for one more',
                'Penalty shootout told like a soap-opera finale',
              ].map((s) => (
                <button key={s} type="button" onClick={() => setIdea(s)} className="rounded-full bg-chalk px-3 py-1.5 text-left text-[12.5px] font-semibold text-ink-2 ring-1 ring-line hover:ring-ink-3">
                  <PenLine className="mr-1 inline size-3.5" />
                  {s}
                </button>
              ))}
            </div>
          </Card>
          <div>
            <h2 className="mb-3 text-[15px] font-bold text-ink">Format</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {VIDEO_FORMATS.map((f) => (
                <ChoiceCard key={f} selected={format === f} onClick={() => setFormat(f)} title={VIDEO_FORMAT_META[f].label} description={VIDEO_FORMAT_META[f].blurb} />
              ))}
            </div>
          </div>
          {fixtures.data?.availability === 'available' && fixtures.data.fixtures.length > 0 && (
            <div>
              <h2 className="mb-1 text-[15px] font-bold text-ink">Tie it to a match (optional)</h2>
              <p className="mb-3 text-[13px] text-ink-3">The script may quote real match facts — always with the source shown.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {fixtures.data.fixtures.map((f) => (
                  <button key={f.id} type="button" aria-pressed={fixtureId === f.id} onClick={() => setFixtureId(fixtureId === f.id ? null : f.id)} className={cn('rounded-2xl text-left transition', fixtureId === f.id && 'ring-2 ring-ink')}>
                    <FixtureCard f={f} compact />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-5 animate-rise md:grid-cols-2">
          <Card className="space-y-5 p-5">
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">Length</div>
              <div className="grid grid-cols-4 gap-2">
                {VIDEO_DURATIONS.map((d) => {
                  const locked = d > maxSeconds;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={durationSec === d}
                      disabled={locked}
                      onClick={() => setDuration(d)}
                      title={locked ? 'Upgrade for longer videos' : undefined}
                      className={cn('relative rounded-2xl py-3 text-center ring-1 transition disabled:opacity-50', durationSec === d ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink ring-line hover:ring-ink-3')}
                    >
                      <span className="display text-[24px]">{d}s</span>
                      {locked && <Lock className="absolute right-2 top-2 size-3.5" />}
                    </button>
                  );
                })}
              </div>
              {maxSeconds < 60 && (
                <p className="mt-2 text-[12px] text-ink-3">
                  Your plan makes up to {maxSeconds}s.{' '}
                  <a href="/billing" className="font-semibold text-ink underline">
                    Upgrade
                  </a>{' '}
                  for longer cuts.
                </p>
              )}
            </div>
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">Language</div>
              <Segmented
                ariaLabel="Language"
                value={language}
                onChange={setLanguage}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'am', label: 'አማርኛ' },
                ]}
              />
            </div>
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">Shape</div>
              <div className="grid grid-cols-3 gap-2">
                {ASPECT_RATIO_KEYS.map((a) => (
                  <button key={a} type="button" aria-pressed={aspect === a} onClick={() => setAspect(a)} className={cn('flex flex-col items-center gap-2 rounded-2xl p-3 ring-1 transition', aspect === a ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink ring-line hover:ring-ink-3')}>
                    <span className={cn('rounded-md border-2', aspect === a ? 'border-lime' : 'border-ink-3', a === '9:16' ? 'h-9 w-5' : a === '1:1' ? 'size-7' : 'h-5 w-9')} />
                    <span className="text-[13px] font-bold">{a}</span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-ink-3">{ASPECT_RATIOS[aspect].label}</p>
            </div>
          </Card>
          <Card className="space-y-5 p-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Your side" htmlFor="club">
                <Select id="club" value={clubId} onChange={(e) => setClubId(e.target.value)}>
                  <option value="">No club</option>
                  {clubs.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Rival" htmlFor="rival">
                <Select id="rival" value={rivalId} onChange={(e) => setRivalId(e.target.value)}>
                  <option value="">No rival</option>
                  {clubs.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {clubId && clubId === rivalId && <p className="text-[13px] font-medium text-danger">Pick two different clubs.</p>}
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">Humour</div>
              <div className="flex flex-wrap gap-1.5">
                {HUMOR_STYLES.map((h) => (
                  <button key={h} type="button" aria-pressed={humor === h} onClick={() => setHumor(h)} className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition', humor === h ? 'bg-pitch text-chalk ring-pitch' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}>
                    {HUMOR_STYLE_META[h].label}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-5 animate-rise md:grid-cols-[1.2fr_1fr]">
          <Card className="p-6">
            <div className="flex items-center gap-3">
              {club && <ClubCrest club={club} size={44} />}
              {club && rival && <span className="display text-[18px] text-ink-4">vs</span>}
              {rival && <ClubCrest club={rival} size={44} />}
            </div>
            <p lang={language} className={cn('mt-4 text-[17px] font-semibold leading-relaxed text-ink', language === 'am' && 'am')}>
              “{idea}”
            </p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone="ink">{VIDEO_FORMAT_META[format].label}</Badge>
              <Badge>{durationSec}s</Badge>
              <Badge>{aspect}</Badge>
              <Badge>{language === 'am' ? 'Amharic' : 'English'}</Badge>
              <Badge tone="pitch">{HUMOR_STYLE_META[humor].label}</Badge>
            </div>
            <ol className="mt-6 space-y-2 text-[14px] text-ink-2">
              {['AI writes the script and storyboard (~' + (SCENES_FOR[durationSec] ?? 6) + ' scenes)', 'You review and edit every scene', 'Generate visuals and voiceover', 'Render with captions and music'].map((s, i) => (
                <li key={s} className="flex items-center gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-lime text-[12px] font-bold text-ink">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          </Card>
          <Card className="p-6">
            <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink">
              <Coins className="size-4 text-gold" /> Credits
            </h2>
            <dl className="mt-4 space-y-2 text-[14px]">
              {[
                ['Script & storyboard (now)', estimate.storyboard],
                ['Scene visuals (later)', estimate.images],
                ['Voiceover (later)', estimate.voice],
                ['Render (later)', estimate.render],
              ].map(([k, v]) => (
                <div key={k as string} className="flex justify-between">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="font-semibold tabular text-ink">{v}</dd>
                </div>
              ))}
              <div className="flex justify-between border-t border-line pt-2 text-[15px]">
                <dt className="font-bold text-ink">Full build, about</dt>
                <dd className="font-bold tabular text-ink">{estimate.total}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[12.5px] text-ink-3">
              You have <strong className="text-ink">{billing.data?.credits ?? me.data?.credits ?? '—'}</strong> credits. You’re only charged {estimate.storyboard} now; failed steps are refunded automatically.
            </p>
          </Card>
        </div>
      )}

      <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          Back
        </Button>
        {step < 2 ? (
          <Button size="lg" iconRight={<ArrowRight className="size-5" />} disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
            Continue
          </Button>
        ) : (
          <Button size="lg" variant="accent" icon={create.isPending ? undefined : <Sparkles className="size-5" />} loading={create.isPending} onClick={() => create.mutate()}>
            Write my script · {estimate.storyboard} credits
          </Button>
        )}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-ink-4">
        <Clapperboard className="size-3.5" /> Original illustrations and characters only — no real players, crests or broadcast footage.
      </p>
    </div>
  );
}
