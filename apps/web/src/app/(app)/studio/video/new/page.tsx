'use client';

import {
  ASPECT_RATIO_KEYS,
  type AspectRatio,
  type BillingOverviewDto,
  estimateVideoCredits,
  sceneCountFor,
  type FixturesResponse,
  HUMOR_STYLES,
  type HumorStyle,
  type JobDto,
  VIDEO_DURATIONS,
  VIDEO_FORMATS,
  type VideoFormat,
  type VideoProjectDto,
} from '@sceneai/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Clapperboard, Coins, Lock, PenLine, Sparkles } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, useRef } from 'react';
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
import { useReply } from '@/lib/use-reply';
import { FanCard } from '@/components/my-fan';
import { ReplyingTo } from '@/components/replying-to';
import { useJob } from '@/lib/use-job';
import { useFormat, useT } from '@/i18n/provider';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { clubName, serverText } from '@/i18n/data';

const STEPS = ['idea', 'settings', 'review'] as const;
/** What was filled in, kept (in this tab) while the creator goes off to design their fan. */
const DRAFT = 'sceneai:new-video';

export default function NewVideoPage() {
  return (
    <Suspense>
      <NewVideo />
    </Suspense>
  );
}

interface Draft { idea: string; format: VideoFormat; fixtureId: string | null; durationSec: 15 | 30 | 45 | 60; language: 'en' | 'am'; aspect: AspectRatio; humor: HumorStyle; clubId: string; rivalId: string }
/** The kept draft, once: only for whoever wrote it, and only for a while. */
function takeDraft(by: string): Draft | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null') as (Draft & { by: string; at: number }) | null;
    sessionStorage.removeItem(DRAFT);
    return v && v.by === by && Date.now() - v.at < 30 * 60_000 ? v : null;
  } catch {
    return null; // no storage (private mode)
  }
}
function keepDraft(by: string, d: Draft) {
  try {
    sessionStorage.setItem(DRAFT, JSON.stringify({ ...d, by, at: Date.now() }));
  } catch {
    // no storage: the form starts over
  }
}

function NewVideo() {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const me = useMe();
  const clubs = useClubs();
  const billing = useQuery({ queryKey: ['billing'], queryFn: () => api<BillingOverviewDto>('/billing/overview') });
  const [step, setStep] = useState(0);
  const [idea, setIdea] = useState('');
  const [format, setFormat] = useState<VideoFormat>('derby_roast');
  const [fixtureId, setFixtureId] = useState<string | null>(null);
  const [durationSec, setDuration] = useState<15 | 30 | 45 | 60>(15);
  const [language, setLanguage] = useState<'en' | 'am'>('en');
  // The idea's own language (it can differ from the interface): placeholder and suggestions follow it.
  const contentT = useMemo(() => pick(dict, language), [language]);
  const [aspect, setAspect] = useState<AspectRatio>('9:16');
  const [humor, setHumor] = useState<HumorStyle>('savage_friendly');
  const [clubId, setClubId] = useState<string>('');
  const [rivalId, setRivalId] = useState<string>('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);

  const replyTo = useSearchParams().get('reply');
  const answered = useRef(false);
  const started = useRef(false);
  useEffect(() => {
    if (!me.data || started.current) return;
    started.current = true;
    const draft = takeDraft(me.data.id);
    if (draft) {
      answered.current = true; // an answer to a post keeps what they made of it
      setStep(1);
      setIdea(draft.idea);
      setFormat(draft.format);
      setFixtureId(draft.fixtureId);
      setDuration(draft.durationSec);
      setLanguage(draft.language);
      setAspect(draft.aspect);
      setHumor(draft.humor);
      setClubId(draft.clubId);
      setRivalId(draft.rivalId);
      return;
    }
    setLanguage(me.data.language);
    setClubId((v) => v || me.data.favoriteClub?.id || '');
    setRivalId((v) => v || me.data.rivalClubs[0]?.id || '');
  }, [me.data]);

  // Answering a shared post: its rivalry from the other side, and an idea to start from.
  const reply = useReply(replyTo, me.data);
  useEffect(() => {
    if (!reply || !me.data || answered.current) return;
    answered.current = true;
    if (reply.clubId) setClubId(reply.clubId);
    if (reply.rivalClubId) setRivalId(reply.rivalClubId);
    // In the video's language, which starts as the fan's own.
    const words = pick(dict, me.data.language).common;
    setIdea((v) => v || words.replyIdea(reply.title));
  }, [reply, me.data]);

  const fixtures = useQuery({ queryKey: ['fixtures', 'video', clubId], queryFn: () => api<FixturesResponse>(`/football/fixtures?window=all&limit=6${clubId ? `&clubId=${clubId}` : ''}`), enabled: !!clubId });
  const maxSeconds = billing.data?.plan.limits.maxVideoSeconds ?? 15;
  const estimate = useMemo(() => estimateVideoCredits(sceneCountFor(durationSec, format), durationSec, billing.data ? (billing.data.costs as never) : undefined), [durationSec, format, billing.data]);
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
      toast({ tone: 'error', title: t.videoNew.couldNotStart, description: errorMessage(e), action: upgrade ? { label: t.videoNew.plans, onClick: () => router.push('/billing') } : undefined });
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
        <h1 className="display mt-4 text-[44px] text-ink">{failed ? t.videoNew.scriptFailed : t.videoNew.writingScript}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{failed ? (serverText(job?.error, fmt.locale) ?? t.videoNew.creditsRefunded) : (serverText(job?.message, fmt.locale) ?? t.videoNew.warmingUp)}</p>
        {!failed && <ProgressBar value={Math.max(6, job?.progress ?? 6)} label={t.videoNew.storyboardProgress} className="mt-6" />}
        <p className="mt-4 text-[12.5px] text-ink-4">{t.videoNew.canLeave}</p>
        {failed && (
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="secondary" onClick={() => setJobId(null)}>
              {t.videoNew.editIdea}
            </Button>
            <ButtonLink href="/creations">{t.videoNew.myCreations}</ButtonLink>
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
          <div className="eyebrow text-pitch">{t.videoNew.stepOf(step + 1)}</div>
          <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{t.videoNew.stepTitles[STEPS[step]!]}</h1>
          {reply && <ReplyingTo reply={reply} />}
        </div>
        <div className="hidden w-48 sm:block">
          <ProgressBar value={((step + 1) / 3) * 100} label={t.videoNew.wizardStep} />
        </div>
      </div>

      {step === 0 && (
        <div className="space-y-6 animate-rise">
          <Card className="p-5">
            <Field label={t.videoNew.yourIdea} htmlFor="idea" hint={t.videoNew.ideaHint(idea.length)}>
              <Textarea
                id="idea"
                lang={language}
                className={cn('min-h-28 text-[16px]', language === 'am' && 'am')}
                value={idea}
                maxLength={600}
                onChange={(e) => setIdea(e.target.value)}
                placeholder={contentT.videoNew.ideaPlaceholder}
              />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2">
              {[contentT.videoNew.suggestion1, contentT.videoNew.suggestion2, contentT.videoNew.suggestion3].map((s) => (
                <button key={s} type="button" lang={language} onClick={() => setIdea(s)} className="rounded-full bg-chalk px-3 py-1.5 text-left text-[12.5px] font-semibold text-ink-2 ring-1 ring-line hover:ring-ink-3">
                  <PenLine className="mr-1 inline size-3.5" />
                  {s}
                </button>
              ))}
            </div>
          </Card>
          <div>
            <h2 className="mb-3 text-[15px] font-bold text-ink">{t.videoNew.formatTitle}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {VIDEO_FORMATS.map((f) => (
                <ChoiceCard key={f} selected={format === f} onClick={() => setFormat(f)} title={t.videoNew.format[f].label} description={t.videoNew.format[f].blurb} />
              ))}
            </div>
          </div>
          {fixtures.data?.availability === 'available' && fixtures.data.fixtures.length > 0 && (
            <div>
              <h2 className="mb-1 text-[15px] font-bold text-ink">{t.videoNew.tieToMatch}</h2>
              <p className="mb-3 text-[13px] text-ink-3">{t.videoNew.tieToMatchBody}</p>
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
              <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.videoNew.length}</div>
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
                      title={locked ? t.videoNew.upgradeLonger : undefined}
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
                  {t.videoNew.planMax(maxSeconds)}{' '}
                  <a href="/billing" className="font-semibold text-ink underline">
                    {t.videoNew.upgrade}
                  </a>{' '}
                  {t.videoNew.forLonger}
                </p>
              )}
            </div>
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.videoNew.language}</div>
              <Segmented
                ariaLabel={t.videoNew.language}
                value={language}
                onChange={setLanguage}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'am', label: 'አማርኛ' },
                ]}
              />
            </div>
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.videoNew.shape}</div>
              <div className="grid grid-cols-3 gap-2">
                {ASPECT_RATIO_KEYS.map((a) => (
                  <button key={a} type="button" aria-pressed={aspect === a} onClick={() => setAspect(a)} className={cn('flex flex-col items-center gap-2 rounded-2xl p-3 ring-1 transition', aspect === a ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink ring-line hover:ring-ink-3')}>
                    <span className={cn('rounded-md border-2', aspect === a ? 'border-lime' : 'border-ink-3', a === '9:16' ? 'h-9 w-5' : a === '1:1' ? 'size-7' : 'h-5 w-9')} />
                    <span className="text-[13px] font-bold">{a}</span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-ink-3">{t.videoNew.aspect[aspect]}</p>
            </div>
          </Card>
          <Card className="space-y-5 p-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t.videoNew.yourSide} htmlFor="club">
                <Select id="club" value={clubId} onChange={(e) => setClubId(e.target.value)}>
                  <option value="">{t.videoNew.noClub}</option>
                  {clubs.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {clubName(c, c.name, fmt.locale)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.videoNew.rival} htmlFor="rival">
                <Select id="rival" value={rivalId} onChange={(e) => setRivalId(e.target.value)}>
                  <option value="">{t.videoNew.noRival}</option>
                  {clubs.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {clubName(c, c.name, fmt.locale)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {clubId && clubId === rivalId && <p className="text-[13px] font-medium text-danger">{t.videoNew.differentClubs}</p>}
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.videoNew.humour}</div>
              <div className="flex flex-wrap gap-1.5">
                {HUMOR_STYLES.map((h) => (
                  <button key={h} type="button" aria-pressed={humor === h} onClick={() => setHumor(h)} className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition', humor === h ? 'bg-pitch text-chalk ring-pitch' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}>
                    {t.meta.humor[h].label}
                  </button>
                ))}
              </div>
            </div>
            {me.data && <FanCard me={me.data} club={club} next={`/studio/video/new${replyTo ? `?reply=${encodeURIComponent(replyTo)}` : ''}`} onLeave={() => keepDraft(me.data.id, { idea, format, fixtureId, durationSec, language, aspect, humor, clubId, rivalId })} />}
          </Card>
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-5 animate-rise md:grid-cols-[1.2fr_1fr]">
          <Card className="p-6">
            <div className="flex items-center gap-3">
              {club && <ClubCrest club={club} size={44} />}
              {club && rival && <span className="display text-[18px] text-ink-4">{t.common.vs}</span>}
              {rival && <ClubCrest club={rival} size={44} />}
            </div>
            <p lang={language} className={cn('mt-4 text-[17px] font-semibold leading-relaxed text-ink', language === 'am' && 'am')}>
              “{idea}”
            </p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone="ink">{t.videoNew.format[format].label}</Badge>
              <Badge>{durationSec}s</Badge>
              <Badge>{aspect}</Badge>
              <Badge>{language === 'am' ? t.videoNew.amharic : t.videoNew.english}</Badge>
              <Badge tone="pitch">{t.meta.humor[humor].label}</Badge>
            </div>
            <ol className="mt-6 space-y-2 text-[14px] text-ink-2">
              {[t.videoNew.plan1(sceneCountFor(durationSec, format)), t.videoNew.plan2, t.videoNew.plan3, t.videoNew.plan4].map((s, i) => (
                <li key={s} className="flex items-center gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-lime text-[12px] font-bold text-ink">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          </Card>
          <Card className="p-6">
            <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink">
              <Coins className="size-4 text-gold" /> {t.videoNew.credits}
            </h2>
            <dl className="mt-4 space-y-2 text-[14px]">
              {[
                [t.videoNew.costStoryboard, estimate.storyboard],
                [t.videoNew.costVisuals, estimate.images || t.videoNew.costFree],
                [t.videoNew.costVoice, estimate.voice],
                [t.videoNew.costRender, estimate.render],
              ].map(([k, v]) => (
                <div key={k as string} className="flex justify-between">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="font-semibold tabular text-ink">{v}</dd>
                </div>
              ))}
              <div className="flex justify-between border-t border-line pt-2 text-[15px]">
                <dt className="font-bold text-ink">{t.videoNew.fullBuild}</dt>
                <dd className="font-bold tabular text-ink">{estimate.total}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[12.5px] text-ink-3">
              {t.videoNew.youHave(String(billing.data?.credits ?? me.data?.credits ?? '—'), estimate.storyboard)}
            </p>
          </Card>
        </div>
      )}

      <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
          {t.common.back}
        </Button>
        {step < 2 ? (
          <Button size="lg" iconRight={<ArrowRight className="size-5" />} disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
            {t.common.continue}
          </Button>
        ) : (
          <Button size="lg" variant="accent" icon={create.isPending ? undefined : <Sparkles className="size-5" />} loading={create.isPending} onClick={() => create.mutate()}>
            {t.videoNew.writeScript(estimate.storyboard)}
          </Button>
        )}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-ink-4">
        <Clapperboard className="size-3.5" /> {t.videoNew.originalOnly}
      </p>
    </div>
  );
}
