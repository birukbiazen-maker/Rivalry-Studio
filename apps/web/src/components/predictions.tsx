'use client';

import { type CompetitionDto, type FixtureDto, isPlayed, MAX_LEAGUE_NAME, MAX_PREDICTED_GOALS, type PredictionLeagueDto, type PredictionMatchDto, type PredictionResultDto, type PredictionRowDto, type PredictionsOverviewDto, type PredictionWeekDto, type ScoreGuess } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Clapperboard, Database, Minus, Plus, Target, Trophy, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { fixtureSides, leagueName } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';
import { ClubCrest } from './club';
import { Button, ButtonLink, IconButton } from './ui/button';
import { Field, Input, Select } from './ui/form';
import { Dialog } from './ui/overlay';
import { Avatar, Badge } from './ui/primitives';
import { errorMessage, useToast } from './ui/toast';

export const usePredictions = () => useQuery({ queryKey: ['predictions', 'overview'], queryFn: () => api<PredictionsOverviewDto>('/predictions') });
export const teasePath = (leagueId: string, week: string, friendId: string) => `/studio/video/new?${new URLSearchParams({ tease: leagueId, week, friend: friendId })}`;

/* -------------------------------------------------------------- guessing */

const SAVE_AFTER_MS = 450;

/** A guess that saves itself shortly after the last tap, one request at a time, and also when the fan leaves the page first. */
function useGuess(m: PredictionMatchDto) {
  const t = useT().predictions;
  const toast = useToast();
  const qc = useQueryClient();
  const [score, setScore] = useState<ScoreGuess | null>(m.guess);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>(m.guess ? 'saved' : 'idle');
  const kept = useRef(m.guess);
  const next = useRef<ScoreGuess | null>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = m.fixture.id;
  // Changed elsewhere (another phone, or saved while this page was opening): shown, unless they are just tapping.
  const [home, visitor] = [m.guess?.homeScore, m.guess?.awayScore];
  useEffect(() => {
    if (busy.current || next.current) return;
    kept.current = home === undefined || visitor === undefined ? null : { homeScore: home, awayScore: visitor };
    setScore(kept.current);
    setState(kept.current ? 'saved' : 'idle');
  }, [home, visitor]);

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    if (busy.current || !next.current) return;
    busy.current = true;
    while (next.current) {
      const guess: ScoreGuess = next.current;
      next.current = null;
      try {
        await api(`/predictions/matches/${id}`, { method: 'PUT', body: guess });
        kept.current = guess;
        // Every list that holds this match has it at once, also the page they went to meanwhile.
        await qc.cancelQueries({ queryKey: ['predictions'] });
        qc.setQueriesData<{ matches?: PredictionMatchDto[] }>({ queryKey: ['predictions'] }, (d) => (d?.matches ? { ...d, matches: d.matches.map((x) => (x.fixture.id === id ? { ...x, guess } : x)) } : d));
        if (!next.current) setState('saved');
      } catch (e) {
        next.current = null;
        setScore(kept.current);
        setState(kept.current ? 'saved' : 'idle');
        toast({ tone: 'error', title: t.notSaved, description: errorMessage(e) });
        // It has kicked off, or been called off: show it as it is now.
        if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: ['predictions'] });
      }
    }
    busy.current = false;
    // How many are left to guess, and whatever was being loaded when it was saved.
    void qc.invalidateQueries({ queryKey: ['predictions'] });
  }, [id, qc, t, toast]);

  const set = (guess: ScoreGuess) => {
    setScore(guess);
    setState('saving');
    next.current = guess;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), SAVE_AFTER_MS);
  };
  const flush = useRef(send);
  useEffect(() => {
    flush.current = send;
  }, [send]);
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && void flush.current();
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      void flush.current();
    };
  }, []);
  return { score, state, set };
}

function Stepper({ team, value, onChange }: { team: string; value: number | null; onChange: (v: number) => void }) {
  const t = useT().predictions;
  const button = 'grid size-10 shrink-0 place-items-center rounded-full bg-white text-ink ring-1 ring-line-2 transition hover:ring-ink-3 active:scale-95 disabled:opacity-35';
  return (
    <div role="group" aria-label={t.goals(team)} className="flex items-center">
      <button type="button" className={button} aria-label={t.fewer(team)} disabled={value === 0} onClick={() => onChange(Math.max(0, (value ?? 0) - 1))}>
        <Minus className="size-4" aria-hidden />
      </button>
      <span aria-live="polite" className={cn('display tabular w-11 text-center text-[28px] leading-none', value === null ? 'text-ink-4' : 'text-ink')}>
        {value === null ? <span aria-label={t.noGuess}>–</span> : value}
      </span>
      <button type="button" className={button} aria-label={t.more(team)} disabled={value === MAX_PREDICTED_GOALS} onClick={() => onChange((value ?? 0) + 1)}>
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

function Side({ club, name, children }: { club: FixtureDto['homeClub']; name: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center gap-2.5">
      {club ? <ClubCrest club={club} size={32} /> : <span className="size-8 shrink-0 rounded-full bg-chalk-2" />}
      <span className="min-w-0 flex-1 text-[15px] font-bold leading-tight text-ink [overflow-wrap:anywhere]">{name}</span>
      {children}
    </div>
  );
}

function Earned({ points }: { points: number }) {
  const t = useT().predictions;
  return <Badge tone={points === 3 ? 'lime' : points ? 'pitch' : 'neutral'}>{t.got(points)}</Badge>;
}

/** A match that can still be guessed. */
function OpenMatch({ m }: { m: PredictionMatchDto }) {
  const words = useT();
  const t = words.predictions;
  const fmt = useFormat();
  const { score, state, set } = useGuess(m);
  const { home, away } = fixtureSides(m.fixture, fmt.locale);
  return (
    <div className={cn('rounded-2xl bg-paper p-3.5 ring-1', score ? 'ring-line' : 'ring-ink/25')}>
      <div className="mb-2 flex items-center justify-between gap-2 text-[12px] font-semibold text-ink-3">
        <span className="tabular">{fmt.kickoff(m.fixture.kickoffAt)}</span>
        <span role="status" className="flex items-center gap-1">
          {state === 'saving' ? (
            words.common.saving
          ) : state === 'saved' ? (
            <>
              <Check className="size-3.5 text-pitch" aria-hidden /> {t.saved}
            </>
          ) : (
            t.tapToGuess
          )}
        </span>
      </div>
      <div className="space-y-2">
        <Side club={m.fixture.homeClub} name={home}>
          <Stepper team={home} value={score?.homeScore ?? null} onChange={(homeScore) => set({ homeScore, awayScore: score?.awayScore ?? 0 })} />
        </Side>
        <Side club={m.fixture.awayClub} name={away}>
          <Stepper team={away} value={score?.awayScore ?? null} onChange={(awayScore) => set({ homeScore: score?.homeScore ?? 0, awayScore })} />
        </Side>
      </div>
    </div>
  );
}

/** One that has started, is over, or was called off: the score, the fan's guess, and in a league what everyone said. */
function ClosedMatch({ m }: { m: PredictionMatchDto }) {
  const words = useT();
  const t = words.predictions;
  const fmt = useFormat();
  const f = m.fixture;
  const { home, away } = fixtureSides(f, fmt.locale);
  const live = f.status === 'LIVE' || f.status === 'HALFTIME';
  const off = f.status === 'POSTPONED' || f.status === 'CANCELLED';
  const score = (n: number | null) => <span className="display tabular text-[28px] leading-none text-ink">{live || f.status === 'FINISHED' ? (n ?? 0) : '–'}</span>;
  return (
    <div className="rounded-2xl bg-paper p-3.5 ring-1 ring-line">
      <div className="mb-2 flex items-center justify-between gap-2 text-[12px] font-semibold text-ink-3">
        <span className="tabular">{fmt.kickoff(f.kickoffAt)}</span>
        {live ? <Badge tone="flare">{f.status === 'HALFTIME' ? words.fixture.ht : words.fixture.live(f.minute != null ? `${f.minute}'` : '')}</Badge> : off ? <Badge tone="danger">{f.status === 'POSTPONED' ? words.fixture.postponed : words.fixture.cancelled}</Badge> : isPlayed(f) ? <Badge>{words.fixture.ft}</Badge> : null}
      </div>
      <Side club={f.homeClub} name={home}>
        {score(f.homeScore)}
      </Side>
      <Side club={f.awayClub} name={away}>
        {score(f.awayScore)}
      </Side>
      {!off && (m.guess || m.guesses?.length !== 0) && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2.5 text-[13.5px]">
          <span className={m.guess ? 'font-semibold text-ink' : 'text-ink-3'}>{m.guess ? t.yourGuess(`${m.guess.homeScore}–${m.guess.awayScore}`) : t.youMissed}</span>
          {m.points !== null && <Earned points={m.points} />}
        </div>
      )}
      {m.guesses &&
        (m.guesses.length ? (
          <details className="group mt-2">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-[13px] font-semibold text-ink-2 [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 transition group-open:rotate-90" aria-hidden /> {t.everyone(m.guesses.length)}
            </summary>
            <ul className="mt-1 space-y-2">
              {m.guesses.map((g) => (
                <li key={g.user.id} className="flex items-center gap-2.5 text-[13.5px]">
                  <Avatar src={g.user.avatarUrl} name={g.user.displayName} size={24} />
                  <span className="min-w-0 flex-1 truncate text-ink-2">{g.user.displayName}</span>
                  <span className="tabular font-bold text-ink">
                    {g.homeScore}–{g.awayScore}
                  </span>
                  {g.points !== null && <Earned points={g.points} />}
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="mt-2 text-[13px] text-ink-3">{t.nobody}</p>
        ))}
    </div>
  );
}

/** Matches under their days. */
function Days({ matches, many, level: Heading }: { matches: PredictionMatchDto[]; many: boolean; level: 'h3' | 'h4' }) {
  const fmt = useFormat();
  const days = new Map<string, PredictionMatchDto[]>();
  for (const m of matches) {
    const day = fmt.fullDay(m.fixture.kickoffAt);
    days.set(day, [...(days.get(day) ?? []), m]);
  }
  return [...days].map(([day, list]) => (
    <section key={day}>
      <Heading className="mb-2 text-[14px] font-bold text-ink">{day}</Heading>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(290px,100%),1fr))] gap-3">
        {list.map((m, i) => (
          <li key={m.fixture.id}>
            {many && m.fixture.leagueName !== list[i - 1]?.fixture.leagueName && <p className="mb-1.5 text-[12px] font-semibold text-ink-3">{leagueName(m.fixture.leagueName, fmt.locale)}</p>}
            {m.open ? <OpenMatch m={m} /> : <ClosedMatch m={m} />}
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** A week's matches: those still to guess first, then the others. */
export function MatchList({ matches }: { matches: PredictionMatchDto[] }) {
  const words = useT();
  if (!matches.length) return <p className="rounded-2xl bg-paper p-5 text-[14px] text-ink-3 ring-1 ring-line">{words.predictions.emptyWeek}</p>;
  const many = new Set(matches.map((m) => m.fixture.leagueName)).size > 1;
  const open = matches.filter((m) => m.open);
  const closed = matches.filter((m) => !m.open);
  return (
    <div className="space-y-5">
      {matches.some((m) => m.fixture.source.isSample) && (
        <Badge tone="gold" icon={<Database className="size-3" />}>
          {words.common.sampleDataDev}
        </Badge>
      )}
      <Days matches={open} many={many} level="h3" />
      {open.length > 0 && closed.length > 0 && <h3 className="display border-t border-line pt-5 text-[24px] text-ink">{words.predictions.underWay}</h3>}
      <Days matches={closed} many={many} level={open.length ? 'h4' : 'h3'} />
    </div>
  );
}

export function WeekNav({ week, onChange }: { week: PredictionWeekDto; onChange: (week: string) => void }) {
  const t = useT().predictions;
  const fmt = useFormat();
  return (
    <div className="flex items-center gap-1" role="group" aria-label={t.week}>
      <IconButton label={t.previousWeek} size="sm" disabled={!week.previous} onClick={() => week.previous && onChange(week.previous)}>
        <ChevronLeft className="size-5" />
      </IconButton>
      <span aria-live="polite" className="min-w-32 text-center text-[14px] font-bold tabular text-ink">
        {fmt.dayRange(week.from, week.to)}
      </span>
      <IconButton label={t.nextWeek} size="sm" disabled={!week.next} onClick={() => week.next && onChange(week.next)}>
        <ChevronRight className="size-5" />
      </IconButton>
    </div>
  );
}

/* ---------------------------------------------------------------- tables */

export function LeagueTable({ rows, label }: { rows: PredictionRowDto[]; label: string }) {
  const t = useT().predictions;
  const me = useMe().data?.id;
  return (
    <ol aria-label={label} className="overflow-hidden rounded-2xl bg-paper ring-1 ring-line">
      {rows.map((r) => (
        <li key={r.user.id} className={cn('flex items-center gap-3 border-b border-line px-3.5 py-3 last:border-0', r.user.id === me && 'bg-lime-50')}>
          <span className={cn('display tabular w-6 shrink-0 text-center text-[22px]', r.rank === 1 ? 'text-ink' : 'text-ink-4')}>{r.rank ?? '–'}</span>
          <Avatar src={r.user.avatarUrl} name={r.user.displayName} size={34} ring={r.user.favoriteClub?.primaryColor} />
          <div className="min-w-0 flex-1">
            <Link href={`/u/${r.user.username}`} className="block truncate text-[14.5px] font-bold text-ink hover:underline">
              {r.user.displayName}
            </Link>
            <span className="block text-[12px] text-ink-3">{r.guesses ? t.record(r.exact, r.right, r.guesses) : t.noRecord}</span>
          </div>
          <span className="display tabular text-[24px] text-ink">{r.points}</span>
        </li>
      ))}
    </ol>
  );
}

/** How a finished week went, with the video about whoever came last. */
export function WeekResult({ league, result, days }: { league: Pick<PredictionLeagueDto, 'id'>; result: PredictionResultDto; days: string }) {
  const t = useT().predictions;
  const { locale } = useFormat();
  const me = useMe().data?.id;
  const names = (list: { user: { displayName: string } }[]) => {
    const shown = list.slice(0, 3).map((p) => p.user.displayName);
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(list.length > 3 ? [...shown, `+${list.length - 3}`] : shown);
  };
  const mine = (list: { user: { id: string } }[]) => list.length === 1 && list[0]!.user.id === me;
  const { first, last } = result;
  return (
    <section aria-label={t.resultOf(days)} className="relative overflow-hidden rounded-[24px] bg-ink p-5 text-chalk sm:p-6">
      <div className="pitch-lines absolute inset-0 opacity-50" aria-hidden />
      <div className="relative">
        <p className="text-[13px] font-semibold text-chalk/70">{t.resultOf(days)}</p>
        <p className="mt-2 flex items-start gap-2 text-[20px] font-bold leading-snug [overflow-wrap:anywhere] sm:text-[24px]">
          <Trophy className="mt-1 size-5 shrink-0 text-lime" aria-hidden /> {mine(first) ? t.youWon(first[0]!.points) : t.won(names(first), first[0]!.points)}
        </p>
        <p className="mt-1.5 text-[15px] text-chalk/80 [overflow-wrap:anywhere]">{mine(last) ? t.youLast(last[0]!.points) : t.last(names(last), last[0]!.points)}</p>
        {last.some((l) => l.video) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {last
              .filter((l) => l.video)
              .slice(0, 3)
              .map((l, i) => (
                <ButtonLink key={l.user.id} href={teasePath(league.id, result.week, l.user.id)} variant={i ? 'inverse' : 'accent'} className="max-w-full" icon={<Clapperboard className="size-4 shrink-0" aria-hidden />}>
                  <span className="truncate">{t.makeVideo(l.user.displayName)}</span>
                </ButtonLink>
              ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- starting */

export function StartLeagueDialog({ open, onOpenChange, competitions }: { open: boolean; onOpenChange: (o: boolean) => void; competitions: CompetitionDto[] }) {
  const words = useT();
  const t = words.predictions;
  const { locale } = useFormat();
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [competitionId, setCompetition] = useState('');
  const create = useMutation({
    mutationFn: () => api<PredictionLeagueDto>('/predictions/leagues', { method: 'POST', body: { name: name.trim(), competitionId: competitionId || competitions[0]!.id } }),
    onSuccess: (l) => {
      void qc.invalidateQueries({ queryKey: ['predictions'] });
      onOpenChange(false);
      router.push(`/predictions/${l.id}`);
    },
    onError: (e) => toast({ tone: 'error', title: t.notStarted, description: errorMessage(e) }),
  });
  const ready = name.trim().length >= 2 && competitions.length > 0;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t.start}
      description={t.startBody}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {words.common.cancel}
          </Button>
          <Button type="submit" form="start-league" variant="accent" disabled={!ready} loading={create.isPending}>
            {t.start}
          </Button>
        </>
      }
    >
      <form
        id="start-league"
        className="space-y-4 pb-4 pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !create.isPending) create.mutate();
        }}
      >
        <Field label={t.name} htmlFor="league-name">
          <Input id="league-name" value={name} maxLength={MAX_LEAGUE_NAME} onChange={(e) => setName(e.target.value)} placeholder={t.namePlaceholder} autoComplete="off" />
        </Field>
        <Field label={t.competition} htmlFor="league-competition">
          <Select id="league-competition" value={competitionId || competitions[0]?.id || ''} onChange={(e) => setCompetition(e.target.value)}>
            {competitions.map((c) => (
              <option key={c.id} value={c.id}>
                {leagueName(c.name, locale)}
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------- home and battles */

/** The way in from Battles, which is also how phones reach it when Home has nothing to say. */
export function PredictionsLink() {
  const t = useT().predictions;
  return (
    <Link href="/predictions" className="flex items-center gap-3.5 rounded-[24px] bg-paper p-4 shadow-[var(--shadow-card)] ring-1 ring-line/70 transition hover:ring-ink">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-lime text-ink">
        <Target className="size-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold text-ink">{t.title}</span>
        <span className="block text-[13px] text-ink-3">{t.promoBody}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-4" aria-hidden />
    </Link>
  );
}

const PROMO = 'sceneai:predictions-promo';

/** Home: the matches still to guess; for someone in no league, a way in they can put away. */
export function PredictionsCard() {
  const words = useT();
  const t = words.predictions;
  const fmt = useFormat();
  const q = usePredictions();
  const [away, setAway] = useState(true);
  useEffect(() => {
    try {
      setAway(localStorage.getItem(PROMO) === 'off');
    } catch {
      setAway(false); // no storage (private mode)
    }
  }, []);
  if (!q.data) return null;
  const { leagues, toGuess, nextKickoffAt, competitions } = q.data;
  if (leagues.length ? !toGuess : away || !competitions.length) return null;
  const href = leagues.length === 1 ? `/predictions/${leagues[0]!.id}` : '/predictions';
  return (
    <section aria-label={t.title} className="flex items-center gap-3.5 rounded-[24px] bg-paper p-4 shadow-[var(--shadow-card)] ring-1 ring-line/70">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-lime text-ink">
        <Target className="size-6" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[16px] font-bold leading-snug text-ink">{leagues.length ? t.toGuess(toGuess) : t.promo}</h2>
        <p className="mt-0.5 text-[13px] text-ink-3">{leagues.length ? nextKickoffAt && t.firstAt(fmt.dayAndTime(nextKickoffAt)) : t.promoBody}</p>
        <ButtonLink href={href} variant="accent" size="sm" className="mt-2.5" iconRight={<ArrowRight className="size-4" aria-hidden />}>
          {leagues.length ? t.guessNow : t.start}
        </ButtonLink>
      </div>
      {!leagues.length && (
        <IconButton
          label={words.common.dismiss}
          size="sm"
          className="self-start"
          onClick={() => {
            setAway(true);
            try {
              localStorage.setItem(PROMO, 'off');
            } catch {
              // no storage: it is back next time
            }
          }}
        >
          <X className="size-4" />
        </IconButton>
      )}
    </section>
  );
}
