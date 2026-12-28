'use client';

import {
  ASPECT_RATIO_KEYS,
  type AspectRatio,
  type BillingOverviewDto,
  estimateVideoCredits,
  GUEST_KEEP_DAYS,
  sceneCountFor,
  type FixtureDto,
  type FixturesResponse,
  HUMOR_STYLES,
  type HumorStyle,
  isPlayed,
  type JobDto,
  type MeDto,
  type TeaseDto,
  VIDEO_DURATIONS,
  VIDEO_FORMATS,
  type VideoFormat,
  type VideoProjectDto,
} from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Clapperboard, Coins, Lock, PenLine, Sparkles, Timer } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, useRef } from 'react';
import { ClubCrest } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { ClapperArt } from '@/components/illustrations';
import { Button, ButtonLink } from '@/components/ui/button';
import { ChoiceCard, Field, Segmented, Select, Textarea } from '@/components/ui/form';
import { Badge, Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError, newKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { fanOf, isSignedOut, useClubs, useMe } from '@/lib/hooks';
import { useGuest } from '@/components/guest';
import { useReply } from '@/lib/use-reply';
import { FanCard } from '@/components/my-fan';
import { ReplyingTo } from '@/components/replying-to';
import { useJob } from '@/lib/use-job';
import { useFormat, useT } from '@/i18n/provider';
import { guessLines, type MatchIdea, matchIdeas, scoreLine, sideOf, teaseIdeas } from '@/lib/matchday';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { clubName, fixtureSides, serverText } from '@/i18n/data';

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
/** `reply`, `fixture` and `tease`: the post, the match or the friend in the page's address, which the draft was written for. */
interface Kept extends Draft { by: string; at: number; step?: number; reply?: string | null; fixture?: string | null; tease?: string | null }
/**
 * Without an account the draft is kept in the browser for a day, not just in this tab: signing
 * up goes through an email, which opens another one. Whoever signs up here picks it up.
 */
const VISITOR = 'visitor';
const KEEP_MS = { [VISITOR]: 24 * 3600_000, tab: 30 * 60_000 };

function read(store: 'localStorage' | 'sessionStorage'): Kept | null {
  try {
    return JSON.parse(window[store].getItem(DRAFT) ?? 'null') as Kept | null;
  } catch {
    return null; // no storage (private mode)
  }
}
function dropDraft() {
  try {
    sessionStorage.removeItem(DRAFT);
    localStorage.removeItem(DRAFT);
  } catch {
    // no storage: nothing was kept
  }
}
/** The kept draft, once: this fan's own from this tab, or what was written here before signing up. */
function takeDraft(by: string): Kept | null {
  const mine = read('sessionStorage');
  const before = read('localStorage');
  dropDraft();
  if (mine && mine.by === by && Date.now() - mine.at < KEEP_MS.tab) return mine;
  return before && before.by === VISITOR && Date.now() - before.at < KEEP_MS[VISITOR] ? before : null;
}
function keepDraft(by: string, d: Draft & Pick<Kept, 'step' | 'reply' | 'fixture' | 'tease'>) {
  try {
    (by === VISITOR ? localStorage : sessionStorage).setItem(DRAFT, JSON.stringify({ ...d, by, at: Date.now() }));
  } catch {
    // no storage: the form starts over
  }
}

function NewVideo() {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const qc = useQueryClient();
  const me = useMe();
  // Anyone may make their first video here; an account is asked for when they download or publish it.
  const { guest, ask } = useGuest();
  const fan = fanOf(me.data);
  const theirVideo = guest && !isSignedOut(me.error) ? (me.data?.guest?.projectId ?? null) : null;
  const clubs = useClubs();
  const billing = useQuery({ queryKey: ['billing'], queryFn: () => api<BillingOverviewDto>('/billing/overview'), enabled: !!fan });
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

  const params = useSearchParams();
  const replyTo = params.get('reply');
  // From a match reminder, a full-time message or the home page: a video about this match.
  const about = replyTo ? null : params.get('fixture');
  // From a prediction league: a video for the friend who came last.
  const [leagueId, week, friendId] = replyTo || about ? [null, null, null] : [params.get('tease'), params.get('week'), params.get('friend')];
  const teasing = leagueId && week && friendId ? new URLSearchParams({ tease: leagueId, week, friend: friendId }).toString() : null;
  const answered = useRef(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !(fan || guest)) return;
    started.current = true;
    const draft = takeDraft(fan?.id ?? VISITOR);
    // What was written belongs to the page it was written on: another match starts afresh.
    if (draft && (draft.reply ?? null) === replyTo && (draft.fixture ?? null) === about && (draft.tease ?? null) === teasing) {
      answered.current = true; // an answer to a post, or a video about a match, keeps what they made of it
      setStep(draft.step ?? 1);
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
    setLanguage(fan?.language ?? fmt.locale);
    setClubId((v) => v || fan?.favoriteClub?.id || '');
    setRivalId((v) => v || fan?.rivalClubs[0]?.id || '');
  }, [fan, guest, fmt.locale, replyTo, about, teasing]);
  // Without an account, what is typed is kept as it is typed.
  useEffect(() => {
    if (guest && started.current && !jobId && idea.trim()) keepDraft(VISITOR, { idea, format, fixtureId, durationSec, language, aspect, humor, clubId, rivalId, step, reply: replyTo, fixture: about });
  }, [guest, jobId, replyTo, about, idea, format, fixtureId, durationSec, language, aspect, humor, clubId, rivalId, step]);

  // Answering a shared post: its rivalry from the other side, and an idea to start from.
  const reply = useReply(replyTo, guest ? null : fan);
  useEffect(() => {
    if (!reply || answered.current) return;
    answered.current = true;
    if (reply.clubId) setClubId(reply.clubId);
    if (reply.rivalClubId) setRivalId(reply.rivalClubId);
    // In the video's language, which starts as the fan's own.
    const words = pick(dict, fan?.language ?? fmt.locale).common;
    setIdea((v) => v || words.replyIdea(reply.title));
  }, [reply, fan, fmt.locale]);

  // A video about a match: both clubs, and an idea that fits how it went for the fan's own.
  const opened = useQuery({ queryKey: ['fixture', about], queryFn: () => api<FixtureDto>(`/football/fixtures/${encodeURIComponent(about!)}`), enabled: !!about, retry: false }).data;
  useEffect(() => {
    if (!opened || answered.current || !(fan || guest)) return;
    answered.current = true;
    const mine = fan?.favoriteClub?.id;
    const side = sideOf(opened, mine) ?? 'home';
    const [ours, theirs] = side === 'home' ? [opened.homeClub, opened.awayClub] : [opened.awayClub, opened.homeClub];
    setFixtureId(opened.id);
    setClubId(ours?.id ?? '');
    setRivalId(theirs?.id ?? '');
    const first = ours && matchIdeas(opened, ours.id, fan?.language ?? fmt.locale)?.[0];
    if (!first) return;
    setIdea((v) => v || first.text);
    setFormat(first.format);
  }, [opened, fan, guest, fmt.locale]);

  // About a friend who came last: their club as the rival, and their guess to joke about.
  const lost = useQuery({
    queryKey: ['tease', teasing],
    queryFn: () => api<TeaseDto>(`/predictions/leagues/${encodeURIComponent(leagueId!)}/tease?${new URLSearchParams({ week: week!, friendId: friendId! })}`),
    enabled: !!teasing && !!fan,
    retry: false,
  });
  const teased = lost.data;
  useEffect(() => {
    if (!teased || answered.current || !fan) return;
    answered.current = true;
    const theirs = teased.friend.favoriteClub?.id;
    if (theirs && theirs !== fan.favoriteClub?.id) setRivalId(theirs);
    const first = teaseIdeas(teased, fan.language)[0]!;
    setIdea((v) => v || first.text);
    setFormat(first.format);
  }, [teased, fan]);

  const fixtures = useQuery({ queryKey: ['fixtures', 'video', clubId], queryFn: () => api<FixturesResponse>(`/football/fixtures?window=all&limit=6${clubId ? `&clubId=${clubId}` : ''}`), enabled: !!clubId });
  const listed = fixtures.data?.fixtures ?? [];
  const tied = fixtureId ? (listed.find((f) => f.id === fixtureId) ?? (opened?.id === fixtureId ? opened : null)) : null;
  // The match they came for stays on offer, wherever it is in the list.
  const offered = opened && !listed.some((f) => f.id === opened.id) ? [opened, ...listed] : listed;
  const ideas = useMemo(() => (teased ? teaseIdeas(teased, language) : tied && clubId ? matchIdeas(tied, clubId, language) : null), [teased, tied, clubId, language]);
  // An idea of ours that they left as it was follows the match, the side and the language they choose.
  const before = useRef<MatchIdea[] | null>(null);
  useEffect(() => {
    if (!ideas) return;
    const now = ideas[before.current?.findIndex((i) => i.text === idea) ?? -1];
    before.current = ideas;
    if (!now || now.text === idea) return;
    setIdea(now.text);
    setFormat(now.format);
  }, [ideas, idea]);
  const maxSeconds = billing.data?.plan.limits.maxVideoSeconds ?? 15;
  const estimate = useMemo(() => estimateVideoCredits(sceneCountFor(durationSec, format), durationSec, billing.data ? (billing.data.costs as never) : undefined), [durationSec, format, billing.data]);
  const club = clubs.data?.find((c) => c.id === clubId);
  const rival = clubs.data?.find((c) => c.id === rivalId);

  const create = useMutation({
    mutationFn: async () => {
      // Only now, when they mean it: a session that holds this one video until they sign up.
      if (guest) {
        await api('/auth/guest', { method: 'POST', noRefresh: true });
        qc.setQueryData(['me'], await api<MeDto>('/me'));
      }
      return api<{ project: VideoProjectDto; job: JobDto }>('/video/projects', {
        method: 'POST',
        idempotencyKey: newKey(),
        body: { idea, format, durationSec, language, humorStyle: humor, aspectRatio: aspect, clubId: clubId || null, rivalClubId: rivalId || null, fixtureId, replyToId: reply?.answers?.id ?? null, tease: teased ? { leagueId, week, friendId } : null },
      });
    },
    onSuccess: (r) => {
      if (guest) dropDraft();
      setProjectId(r.project.id);
      setJobId(r.job.id);
      me.refetch();
    },
    onError: (e) => {
      if (guest && e instanceof ApiError && (e.code === 'guest_limit' || e.code === 'signup_required')) return ask(e.code === 'guest_limit' ? 'full' : 'more');
      const upgrade = e instanceof ApiError && (e.code === 'plan_limit' || e.code === 'insufficient_credits');
      toast({ tone: 'error', title: t.videoNew.couldNotStart, description: errorMessage(e), action: upgrade ? { label: t.videoNew.plans, onClick: () => router.push('/billing') } : undefined });
    },
  });
  const job = useJob(jobId, (j) => {
    if (j.status === 'SUCCEEDED' && projectId) router.replace(`/studio/video/${projectId}`);
    else if (guest) me.refetch(); // a script that failed isn't their one video: they may try again
  });

  if (jobId) {
    const failed = job?.status === 'FAILED' || job?.status === 'CANCELLED';
    return (
      <div className="mx-auto max-w-xl py-10 text-center">
        <ClapperArt className="mx-auto w-48" />
        <h1 className="display mt-4 text-[44px] text-ink">{failed ? t.videoNew.scriptFailed : t.videoNew.writingScript}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{failed ? (serverText(job?.error, fmt.locale) ?? t.videoNew.creditsRefunded) : (serverText(job?.message, fmt.locale) ?? t.videoNew.warmingUp)}</p>
        {!failed && <ProgressBar value={Math.max(6, job?.progress ?? 6)} label={t.videoNew.storyboardProgress} className="mt-6" />}
        <p className="mt-4 text-[12.5px] text-ink-4">{guest ? t.guest.stays(GUEST_KEEP_DAYS) : t.videoNew.canLeave}</p>
        {failed && (
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="secondary" onClick={() => setJobId(null)}>
              {t.videoNew.editIdea}
            </Button>
            {!guest && <ButtonLink href="/creations">{t.videoNew.myCreations}</ButtonLink>}
          </div>
        )}
      </div>
    );
  }

  // Come back in the same browser: the one video is still here.
  if (theirVideo) {
    return (
      <div className="mx-auto max-w-xl py-10 text-center">
        <ClapperArt className="mx-auto w-48" />
        <h1 className="display mt-4 text-[44px] text-ink">{t.guest.haveOne}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{t.guest.haveOneBody}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <ButtonLink href={`/studio/video/${theirVideo}`} variant="accent" size="lg">
            {t.guest.open}
          </ButtonLink>
          <Button variant="secondary" size="lg" onClick={() => ask('more')}>
            {t.guest.signUp}
          </Button>
        </div>
      </div>
    );
  }

  // Someone else came last, they would rather not, or the week is long gone.
  if (teasing && fan && (lost.isPending || lost.error)) {
    return lost.isPending ? (
      <Skeleton className="mx-auto h-72 max-w-4xl rounded-3xl" />
    ) : (
      <Card className="mx-auto max-w-md p-6 text-center">
        <h1 className="display text-[34px] text-ink">{t.predictions.noVideo}</h1>
        <p className="mt-2 text-[15px] text-ink-3">{errorMessage(lost.error)}</p>
        <ButtonLink href="/predictions" variant="secondary" className="mt-5">
          {t.predictions.allLeagues}
        </ButtonLink>
      </Card>
    );
  }

  const canNext = [idea.trim().length >= 8, durationSec <= maxSeconds && (!clubId || clubId !== rivalId), true][step];

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <div className="eyebrow text-pitch">{t.videoNew.stepOf(step + 1)}</div>
          <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{t.videoNew.stepTitles[STEPS[step]!]}</h1>
          {reply && <ReplyingTo post={reply.post} />}
          {teased && (
            <p className="mt-2 text-[14px] text-ink-2 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{t.predictions.about(teased.friend.displayName, teased.league)}</span>
              {teased.worst && <span className="text-ink-3">{t.predictions.guessed(...guessLines(teased.worst, fmt.locale)).replaceAll('–', '\u2060–\u2060')}</span>}
            </p>
          )}
          {tied && (
            <p className="mt-2 flex items-start gap-1.5 text-[14px] font-semibold text-ink-2">
              <Timer className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {isPlayed(tied) ? t.videoNew.aboutResult(scoreLine(tied, fmt.locale)) : t.videoNew.aboutMatch(t.common.versus(fixtureSides(tied, fmt.locale).home, fixtureSides(tied, fmt.locale).away))}
                {tied.source.isSample && <span className="font-medium text-ink-3"> · {t.home.sampleData}</span>}
              </span>
            </p>
          )}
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
                className={cn('min-h-28 field-sizing-content text-[16px]', language === 'am' && 'am')}
                value={idea}
                maxLength={600}
                onChange={(e) => setIdea(e.target.value)}
                placeholder={contentT.videoNew.ideaPlaceholder}
              />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2">
              {(ideas ?? [contentT.videoNew.suggestion1, contentT.videoNew.suggestion2, contentT.videoNew.suggestion3].map((text) => ({ text, format: null }))).map(({ text: s, format: suits }) => (
                <button
                  key={s}
                  type="button"
                  lang={language}
                  onClick={() => {
                    setIdea(s);
                    if (suits) setFormat(suits);
                  }}
                  className="rounded-2xl bg-chalk px-3 py-1.5 text-left text-[12.5px] font-semibold text-ink-2 ring-1 ring-line hover:ring-ink-3"
                >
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
          {!teased && offered.length > 0 && (
            <div>
              <h2 className="mb-1 text-[15px] font-bold text-ink">{t.videoNew.tieToMatch}</h2>
              <p className="mb-3 text-[13px] text-ink-3">{t.videoNew.tieToMatchBody}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {offered.map((f) => (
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
              {guest && <p className="mt-2 text-[12px] text-ink-3">{t.guest.length}</p>}
              {fan && maxSeconds < 60 && (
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
            {fan && <FanCard me={fan} club={club} next={`/studio/video/new${replyTo ? `?reply=${encodeURIComponent(replyTo)}` : about ? `?fixture=${encodeURIComponent(about)}` : teasing ? `?${teasing}` : ''}`} onLeave={() => keepDraft(fan.id, { idea, format, fixtureId, durationSec, language, aspect, humor, clubId, rivalId, reply: replyTo, fixture: about, tease: teasing })} />}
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
          {guest ? (
            <Card className="h-fit bg-lime/25 p-6 ring-lime/60">
              <h2 className="flex items-center gap-2 text-[17px] font-bold text-ink">
                <Sparkles className="size-5" aria-hidden /> {t.guest.freeTitle}
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-ink-2">{t.guest.freeBody}</p>
              <p className="mt-4 text-[12.5px] text-ink-2">
                {t.guest.accept}{' '}
                <Link href="/terms" target="_blank" className="font-semibold text-ink underline">
                  {t.auth.signup.terms}
                </Link>
                ,{' '}
                <Link href="/community-rules" target="_blank" className="font-semibold text-ink underline">
                  {t.auth.signup.rules}
                </Link>{' '}
                {t.auth.signup.and}{' '}
                <Link href="/privacy" target="_blank" className="font-semibold text-ink underline">
                  {t.auth.signup.privacy}
                </Link>
                .
              </p>
            </Card>
          ) : (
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
          )}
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
            {guest ? t.guest.write : t.videoNew.writeScript(estimate.storyboard)}
          </Button>
        )}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-ink-4">
        <Clapperboard className="size-3.5" /> {t.videoNew.originalOnly}
      </p>
    </div>
  );
}
