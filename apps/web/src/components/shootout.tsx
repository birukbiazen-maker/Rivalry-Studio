'use client';

import {
  isSaved,
  type LookClub,
  lookBrand,
  type MyFan,
  otherSide,
  type SealedPicks,
  shootoutEndPart,
  shootoutKickParts,
  SHOOTOUT_KICKS,
  SHOOTOUT_SPOTS,
  type ShootoutDto,
  type ShootoutKick,
  type ShootoutNames,
  type ShootoutPart,
  type ShootoutPlayerDto,
  shootoutScene,
  type ShootoutSide,
  type ShootoutSpot,
  shootoutWaiting,
  SHOT_AT,
  simFrameSvg,
  type SimScene,
  simSoundCues,
} from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, ChevronRight, CircleDot, Dices, FastForward, Goal, Hand, type LucideIcon, Play, Volume2, VolumeX } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fillBox } from '@/components/my-fan';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useLocale, useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { playCues } from '@/lib/sim-sound';

/* --------------------------------------------------------------- the stage */

/** How long one kick runs here, and how the last word stays (seconds). */
const KICK_S = 2.7;
const END_S = 3.2;
/** Someone who asked for less motion sees each kick as one picture, this long. */
const STILL_S = 1.8;
/** When the word is up and the faces are on: the frame that tells how it went, and when it is said in words. */
const TOLD_AT = 2.3;
const SAY_AT = 1.7;
const SIZE = 720;

/** The two people on the stage as the engine takes them: the viewer's side in their colours on the left of the board. */
export interface Cast {
  me: { fan: MyFan | null; club: LookClub | null; name: string | null };
  other: { fan: MyFan | null; club: LookClub | null; name: string | null };
}
const personOf = (p: ShootoutPlayerDto | null): Cast['me'] => ({ fan: p?.fan ?? null, club: p?.club ?? null, name: p?.name ?? null });
export function castOf(d: Pick<ShootoutDto, 'challenger' | 'friend'>, me: ShootoutSide): Cast {
  const people = { challenger: d.challenger, friend: d.friend };
  return { me: personOf(people[me]), other: personOf(people[otherSide(me)]) };
}

const SOUND_KEY = 'sceneai:shootout-sound';
/** Whether the kicks are heard: on, until switched off on this device. */
function useSound() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    try {
      setOn(localStorage.getItem(SOUND_KEY) !== 'off');
    } catch {
      // no storage: on
    }
  }, []);
  const toggle = () => {
    setOn(!on);
    try {
      localStorage.setItem(SOUND_KEY, on ? 'off' : 'on');
    } catch {
      // for this visit only
    }
  };
  return [on, toggle] as const;
}

/**
 * The goal from behind the ball. Shows `still`, or plays `part` once and says when it is
 * done. What is laid over it (the targets, a button) comes as children.
 */
function Stage({ cast, part, still, onDone, seed, label, sound, children }: { cast: Cast; part?: { play: ShootoutPart; key: string } | null; still: { scene: SimScene; t: number }; onDone?: () => void; seed: string; label: string; sound: readonly [boolean, () => void]; children?: ReactNode }) {
  const t = useT().shootout;
  const { locale } = useLocale();
  const { me, other } = cast;
  const brand = useMemo(() => {
    // Two fans of one club: the other side gets its second colours.
    const same = me.club && other.club && me.club.shortName === other.club.shortName;
    return lookBrand(me.club, same ? null : other.club, locale);
  }, [me.club, other.club, locale]);
  const names: ShootoutNames = useMemo(() => ({ hero: me.name, villain: other.name }), [me.name, other.name]);
  const seconds = part?.play.kind === 'end' ? END_S : KICK_S;
  const scene = useMemo(() => (part ? shootoutScene(part.play, seconds) : null), [part, seconds]);
  // With the part it belongs to: a new one starts from its own beginning, never from the last one's end.
  const [clock, setClock] = useState<{ key?: string; t: number }>({ t: 0 });
  const done = useRef(onDone);
  done.current = onDone;
  const [on, toggle] = sound;
  const heard = useRef(on);
  heard.current = on;
  const key = part?.key;

  useEffect(() => {
    if (!key || !scene) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const length = calm ? STILL_S : seconds;
    const stop = heard.current ? playCues(simSoundCues(scene, seconds), { volume: 0.9 }) : () => undefined;
    const started = performance.now();
    let raf = 0;
    setClock({ key, t: calm ? TOLD_AT : 0 });
    const tick = () => {
      const now = (performance.now() - started) / 1000;
      if (now >= length) return done.current?.();
      if (!calm) setClock({ key, t: now });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      stop();
    };
    // Once per part: `key` names it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const at = !scene ? still.t : clock.key === key ? clock.t : 0;
  const svg = useMemo(
    () => fillBox(simFrameSvg(scene ?? still.scene, at, SIZE, SIZE, brand, seed, { fan: me.fan, friend: other.fan, names, badge: false })),
    [scene, still.scene, at, brand, seed, me.fan, other.fan, names],
  );
  return (
    <div className="relative -mx-4 aspect-square overflow-hidden bg-pitch sm:mx-0 sm:rounded-[28px]" data-testid="shootout-stage" data-playing={part ? part.play.kind : undefined}>
      <div role="img" aria-label={label} className="absolute inset-0" dangerouslySetInnerHTML={{ __html: svg }} />
      {children}
      <button type="button" aria-label={on ? t.soundOff : t.soundOn} onClick={toggle} className="absolute bottom-3 right-3 grid size-11 place-items-center rounded-full bg-ink/80 text-chalk hover:bg-ink">
        {on ? <Volume2 className="size-5" aria-hidden /> : <VolumeX className="size-5" aria-hidden />}
      </button>
    </div>
  );
}

const ARROW: Record<ShootoutSpot, LucideIcon> = { low_left: ArrowDownLeft, high_left: ArrowUpLeft, middle: CircleDot, high_right: ArrowUpRight, low_right: ArrowDownRight };

/** The five places in the goal, as buttons where they are. They stay in the page while a kick plays, so the keyboard keeps its place. */
function Targets({ kind, chosen, busy, hidden, onPick }: { kind: 'shoot' | 'dive'; chosen?: ShootoutSpot | null; busy?: boolean; hidden?: boolean; onPick: (s: ShootoutSpot) => void }) {
  const t = useT().shootout;
  const off = busy || hidden;
  return (
    <div role="group" aria-label={kind === 'shoot' ? t.whereShoot : t.whereDive} className={cn('absolute inset-0 transition-opacity', hidden && 'pointer-events-none opacity-0')}>
      {SHOOTOUT_SPOTS.map((spot) => {
        const Icon = kind === 'dive' ? Hand : ARROW[spot];
        // The middle one a little lower, so the keeper keeps their face.
        const [x, y] = [SHOT_AT[spot][0], SHOT_AT[spot][1] + (spot === 'middle' ? 110 : 0)];
        const mine = chosen === spot;
        return (
          <button
            key={spot}
            type="button"
            aria-disabled={off || undefined}
            aria-label={kind === 'shoot' ? t.shootAt(t.spots[spot]) : spot === 'middle' ? t.stay : t.diveTo(t.spots[spot])}
            onClick={() => !off && onPick(spot)}
            style={{ left: `${x / 10}%`, top: `${y / 10}%` }}
            className={cn(
              'absolute grid size-[15%] min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] text-chalk shadow-[0_2px_10px_rgb(0_0_0/0.35)] transition active:scale-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-chalk',
              mine ? 'border-lime bg-lime text-ink' : 'border-lime bg-ink/70 hover:bg-lime hover:text-ink',
              busy && !mine && 'opacity-40',
            )}
          >
            {busy && mine ? <Spinner className="size-5" /> : <Icon className="size-[46%]" strokeWidth={2.6} aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------- picking in advance */

const NOBODY: Cast['me'] = { fan: null, club: null, name: null };
const nothing = (): (ShootoutSpot | null)[] => Array<ShootoutSpot | null>(SHOOTOUT_KICKS * 2).fill(null);

/** Hides five shots and five dives: ten taps on the goal, each of them changeable until they are sent. `finish` is what comes once all are picked. */
export function SealPicks({ me, other, seed, finish }: { me: Cast['me'] | undefined; other?: Cast['me']; seed: string; finish: (picks: SealedPicks) => ReactNode }) {
  const t = useT().shootout;
  const sound = useSound();
  const [picks, setPicks] = useState(nothing);
  const [at, setAt] = useState(0);
  const all = picks.every(Boolean);
  const now = Math.min(at, picks.length - 1);
  const kind = now < SHOOTOUT_KICKS ? 'shoot' : 'dive';
  const showing = all && at >= picks.length;
  const next = (list: typeof picks, from: number) => {
    const empty = list.findIndex((p, i) => i > from && !p);
    return empty >= 0 ? empty : list.every(Boolean) ? list.length : list.findIndex((p) => !p);
  };
  const pick = (spot: ShootoutSpot) => {
    const list = picks.map((p, i) => (i === now ? spot : p));
    setPicks(list);
    setAt(next(list, now));
  };
  const cast = useMemo<Cast>(() => ({ me: me ?? NOBODY, other: other ?? NOBODY }), [me, other]);
  const still = useMemo(() => ({ scene: shootoutWaiting(kind === 'shoot' ? 'hero' : 'villain'), t: 0.4 }), [kind]);
  const row = (what: string, from: number) => (
    <div className="flex items-center gap-2">
      <span className="w-[4.25rem] shrink-0 text-[13px] font-semibold leading-tight text-ink-2 sm:w-24">{what}</span>
      <div className="flex flex-1 justify-between gap-1 sm:justify-start sm:gap-2.5">
        {picks.slice(from, from + SHOOTOUT_KICKS).map((p, k) => {
          const i = from + k;
          const Icon = p && ARROW[p];
          const current = !showing && i === now;
          return (
            <button
              key={i}
              type="button"
              disabled={!p}
              aria-current={current ? 'step' : undefined}
              aria-label={p ? t.slot(what, k + 1, t.spots[p]) : t.slotEmpty(what, k + 1)}
              onClick={() => setAt(i)}
              className={cn('grid size-11 place-items-center rounded-xl text-ink ring-1 transition', p ? 'bg-lime ring-lime-600 hover:bg-lime-600' : 'bg-chalk ring-line', current && 'ring-[3px] ring-ink')}
            >
              {Icon ? <Icon className="size-5" strokeWidth={2.6} aria-hidden /> : <span className="text-[13px] font-bold text-ink-3">{k + 1}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      <Stage cast={cast} still={still} seed={seed} label={t.title} sound={sound}>
        <Targets kind={kind} chosen={picks[now]} hidden={showing} onPick={pick} />
      </Stage>
      <div role="status">
        <p className="text-[13px] font-semibold text-ink-3">{showing ? t.rule : (kind === 'shoot' ? t.shotOf : t.diveOf)((now % SHOOTOUT_KICKS) + 1)}</p>
        <h2 className="mt-0.5 text-[20px] font-bold leading-snug text-ink">{showing ? t.ready : kind === 'shoot' ? t.whereShoot : t.whereDive}</h2>
        {showing && <p className="mt-1 text-[14px] text-ink-3">{t.readyBody}</p>}
      </div>
      <div className="space-y-2.5">
        {row(t.yourShots, 0)}
        {row(t.yourDives, SHOOTOUT_KICKS)}
      </div>
      {showing ? (
        finish({ shots: picks.slice(0, SHOOTOUT_KICKS) as ShootoutSpot[], dives: picks.slice(SHOOTOUT_KICKS) as ShootoutSpot[] })
      ) : (
        <Button
          variant="secondary"
          icon={<Dices className="size-4" aria-hidden />}
          onClick={() => {
            const list = picks.map((p) => p ?? SHOOTOUT_SPOTS[Math.floor(Math.random() * SHOOTOUT_SPOTS.length)]!);
            setPicks(list);
            setAt(list.length);
          }}
        >
          {t.random}
        </Button>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- playing */

export const shootoutKey = (token: string) => ['shootout', token];

/** What a kick meant to `me`, in words: for whoever listens rather than looks, and to read it again. */
function useTold(me: ShootoutSide) {
  const t = useT().shootout;
  return useCallback(
    (k: ShootoutKick) => {
      const [shot, dived] = [t.spots[k.shot], t.dived[k.dive]];
      if (k.by === me) return isSaved(k.shot, k.dive) ? t.iMissed(shot) : t.iScored(shot, dived);
      return isSaved(k.shot, k.dive) ? t.iSaved(shot) : t.theyScored(shot, dived);
    },
    [t, me],
  );
}

/**
 * The game for one of its two: answers the next kick, watches the kicks that were taken
 * while they were away, or sees how it ended. `children` is what stands under the stage
 * when there is nothing to pick or play.
 */
export function PlayShootout({ d, me, children }: { d: ShootoutDto; me: ShootoutSide; children: (again: () => void) => ReactNode }) {
  const t = useT().shootout;
  const toast = useToast();
  const qc = useQueryClient();
  const sound = useSound();
  const told = useTold(me);
  const cast = useMemo(() => castOf(d, me), [d, me]);
  const other = cast.other.name ?? t.someone;
  const over = d.status === 'over';
  /** How many kicks this screen has shown. */
  const [shown, setShown] = useState(d.seen);
  const [ended, setEnded] = useState(over && d.seen >= d.kicks.length);
  /** What was taken while they were away waits for their tap; what they do themselves plays at once. */
  const [rolling, setRolling] = useState(false);
  const [chosen, setChosen] = useState<ShootoutSpot | null>(null);
  const path = `/shootouts/${encodeURIComponent(d.token)}`;
  const keep = (v: ShootoutDto) => qc.setQueryData(shootoutKey(d.token), v);

  const parts = useMemo(() => shootoutKickParts(d.kicks, me), [d.kicks, me]);
  const end = useMemo(() => shootoutEndPart(d.kicks, me, d.winner), [d.kicks, d.winner, me]);
  const kick = rolling && shown < parts.length ? parts[shown]! : null;
  const playing = kick ?? (rolling && over && !ended ? end : null);
  const part = useMemo(() => (playing ? { play: playing, key: `${playing.kind}:${shown}` } : null), [playing, shown]);

  const seen = useMutation({
    mutationFn: (n: number) => api<ShootoutDto>(`${path}/seen`, { method: 'POST', body: { n } }),
    onSuccess: (v) => {
      keep(v);
      void qc.invalidateQueries({ queryKey: ['shootouts'] });
    },
  });
  const shoot = useMutation({
    mutationFn: (v: { n: number; spot: ShootoutSpot }) => api<ShootoutDto>(`${path}/kicks`, { method: 'POST', body: v }),
    onSuccess: (v) => {
      keep(v);
      setRolling(true);
      if (v.status === 'over') void qc.invalidateQueries({ queryKey: ['shootouts'] });
    },
    onError: (e) => {
      setChosen(null);
      toast({ tone: 'error', title: t.notSent, description: errorMessage(e) });
      // Someone was faster, or it is closed: see how it stands.
      if (e instanceof ApiError && e.status < 500 && e.status > 0) void qc.invalidateQueries({ queryKey: shootoutKey(d.token) });
    },
  });

  const onDone = () => {
    setChosen(null);
    if (kick) {
      const n = shown + 1;
      setShown(n);
      if (n < parts.length || over) return;
      setRolling(false);
    } else {
      setEnded(true);
      setRolling(false);
    }
    if (d.move === 'watch') seen.mutate(d.kicks.length);
  };
  const again = () => {
    setShown(0);
    setEnded(false);
    setRolling(true);
  };
  const skip = () => {
    setShown(parts.length);
    if (over) return;
    setRolling(false);
    if (d.move === 'watch') seen.mutate(d.kicks.length);
  };

  // The next kick to pick for: the shooter behind the ball, the marks so far on the board.
  const mine = shown % 2 === (me === 'challenger' ? 0 : 1);
  const marks = useMemo(() => {
    const last = shootoutEndPart(d.kicks.slice(0, shown), me, null);
    return { hero: last.hero, villain: last.villain };
  }, [d.kicks, shown, me]);
  const still = useMemo(() => (ended ? { scene: shootoutScene(end, END_S), t: 1.3 } : { scene: shootoutWaiting(mine ? 'hero' : 'villain', marks), t: 0.4 }), [ended, end, mine, marks]);

  const toWatch = d.move === 'watch' && !rolling && !seen.isPending;
  const picking = d.move === 'answer' && shown >= parts.length;
  const sudden = d.kicks.length >= SHOOTOUT_KICKS * 2 && !over;
  // In words too, once the ball has got there: never before, and not while the next one is on its way.
  const [said, setSaid] = useState<string | null>(null);
  const key = part?.key ?? null;
  useEffect(() => {
    if (!key?.startsWith('kick')) return;
    const timer = setTimeout(() => setSaid(key), SAY_AT * 1000);
    return () => clearTimeout(timer);
  }, [key]);
  const last = kick ? (said === key ? d.kicks[shown] : undefined) : !ended && !playing && shown > 0 ? d.kicks[shown - 1] : undefined;
  const watching = rolling && (parts.length - shown > 1 || over) && d.move !== 'answer';
  return (
    <div className="space-y-4">
      <Stage cast={cast} part={part} still={still} onDone={onDone} seed={`shootout:${d.token}`} label={last ? told(last) : t.title} sound={sound}>
        {(d.move === 'answer' || shoot.isPending) && <Targets kind={mine ? 'shoot' : 'dive'} chosen={chosen} busy={shoot.isPending} hidden={!picking || rolling} onPick={(spot) => { setChosen(spot); shoot.mutate({ n: parts.length, spot }); }} />}
        {toWatch && (
          <button type="button" onClick={() => setRolling(true)} aria-label={t.watch} className="absolute inset-0 grid place-items-center bg-ink/35 transition hover:bg-ink/25">
            <span className="grid size-20 place-items-center rounded-full bg-lime text-ink shadow-lg">
              <Play className="ml-1 size-9" fill="currentColor" aria-hidden />
            </span>
          </button>
        )}
      </Stage>
      <div role="status" className={cn(rolling || picking || shoot.isPending ? 'min-h-[3.6rem]' : last && !toWatch ? '' : 'sr-only')}>
        {last && !toWatch && <p className="text-[14.5px] text-ink-2">{told(last)}</p>}
        {picking && !rolling && (
          <>
            {sudden && shown === SHOOTOUT_KICKS * 2 && (
              <p className="text-[14px] text-ink-3">
                <b className="text-ink">{t.suddenDeath}.</b> {t.suddenDeathBody}
              </p>
            )}
            <h2 className="mt-0.5 text-[20px] font-bold leading-snug text-ink [overflow-wrap:anywhere]">{mine ? t.youShoot : t.theyShoot(other)}</h2>
          </>
        )}
      </div>
      {watching && kick && (
        <Button variant="secondary" size="sm" icon={<FastForward className="size-4" aria-hidden />} onClick={skip}>
          {t.skip}
        </Button>
      )}
      {toWatch && (
        <div>
          <h1 className="display text-[34px] leading-[1.05] text-ink [overflow-wrap:anywhere]">{t.watchTitle(other)}</h1>
          <p className="mt-1.5 text-[15px] text-ink-2">{t.watchBody}</p>
          <Button variant="accent" size="lg" className="mt-4 w-full" icon={<Play className="size-4" fill="currentColor" aria-hidden />} onClick={() => setRolling(true)}>
            {t.watch}
          </Button>
        </div>
      )}
      {!rolling && !toWatch && !picking && !seen.isPending && children(again)}
    </div>
  );
}

/* --------------------------------------------------------- ways to get there */

export function ShootoutLink() {
  const t = useT().shootout;
  return (
    <Link href="/shootout" className="flex items-center gap-3.5 rounded-[24px] bg-paper p-4 shadow-[var(--shadow-card)] ring-1 ring-line/70 transition hover:ring-ink">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-pitch text-chalk">
        <Goal className="size-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold text-ink">{t.title}</span>
        <span className="block text-[13px] text-ink-3">{t.promo}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-4" aria-hidden />
    </Link>
  );
}
