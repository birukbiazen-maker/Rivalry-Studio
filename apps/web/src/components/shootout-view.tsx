'use client';

import { type MeDto, SHOOTOUT_NAME_MAX, type ShootoutDto, type VideoProjectDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clapperboard, Play, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/brand';
import { Confirm } from '@/components/friend-fan';
import { ShareLink } from '@/components/share-link';
import { castOf, PlayShootout, SealPicks, shootoutKey } from '@/components/shootout';
import { Button, ButtonLink } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Avatar, Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useFormat, useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { fanOf, useMe } from '@/lib/hooks';
import { withNext } from '@/lib/next-path';

/** One shootout, for whoever has its link: its two fans, a friend taking it up, or someone who came too late. No account needed. */
export function ShootoutView({ token }: { token: string }) {
  const words = useT();
  const t = words.shootout;
  const me = useMe();
  const fan = fanOf(me.data);
  const path = `/shootouts/${encodeURIComponent(token)}`;
  const q = useQuery({
    queryKey: shootoutKey(token),
    queryFn: () => api<ShootoutDto>(path),
    retry: (n, e) => !(e instanceof ApiError && e.status < 500 && e.status > 0) && n < 2,
    // While the other one plays, look in now and then. In the middle of a game nothing changes by itself.
    refetchInterval: ({ state }) => (state.data?.move === 'wait' ? 15_000 : false),
    refetchOnWindowFocus: ({ state }) => state.data?.move === 'wait' || state.data?.move === 'join',
  });
  const closed = q.error instanceof ApiError && [404, 410].includes(q.error.status);
  useClaim(q.data);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-chalk/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <Logo href={fan ? '/home' : '/'} />
          {fan && (
            <ButtonLink href="/shootout" variant="secondary" size="sm">
              {t.all}
            </ButtonLink>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-5 px-4 pb-10 sm:pt-6">
        {q.isPending || me.isPending ? (
          <Skeleton className="-mx-4 aspect-square sm:mx-0 sm:rounded-[28px]" />
        ) : closed ? (
          <Closed signedIn={!!fan} title={t.closedTitle} body={t.closedBody} />
        ) : q.data ? (
          <Shootout d={q.data} fan={fan} path={path} />
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} className="mt-6" />
        )}
        <p className="text-center text-[11.5px] text-ink-4">
          {t.forFun} {words.common.disclaimer} <Link href="/community-rules" className="underline">{words.postPage.rules}</Link>
        </p>
      </main>
    </div>
  );
}

/** A visitor who has signed up since they played gets the shootout into their account. */
function useClaim(d: ShootoutDto | undefined) {
  const t = useT().shootout;
  const toast = useToast();
  const qc = useQueryClient();
  const asked = useRef(false);
  const token = d?.token;
  const claimable = !!d?.claimable;
  useEffect(() => {
    if (!claimable || !token || asked.current) return;
    asked.current = true;
    api<ShootoutDto>(`/shootouts/${token}/join`, { method: 'POST', body: {} })
      .then((v) => {
        qc.setQueryData(shootoutKey(token), v);
        if (!v.claimable) toast({ tone: 'success', title: t.claimed });
      })
      .catch(() => undefined); // still theirs through this browser; the next visit tries again
  }, [claimable, token, qc, toast, t.claimed]);
}

function Closed({ signedIn, title, body, children }: { signedIn: boolean; title: string; body: string; children?: ReactNode }) {
  const t = useT().shootout;
  return (
    <Card className="mt-6 p-6 text-center">
      <h1 className="display text-[34px] text-ink">{title}</h1>
      <p className="mt-2 text-[15px] text-ink-3">{body}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {children}
        <ButtonLink href={signedIn ? '/shootout' : withNext('/signup', '/shootout')} variant={children ? 'secondary' : 'accent'}>
          {t.startOwn}
        </ButtonLink>
      </div>
    </Card>
  );
}

function Shootout({ d, fan, path }: { d: ShootoutDto; fan: MeDto | undefined; path: string }) {
  const t = useT().shootout;
  const here = `/shootout/${d.token}`;
  // Each step starts at its top: the button that led to it was further down.
  const step = !d.me ? 'join' : d.move === 'seal' ? 'seal' : d.status === 'open' ? 'open' : 'play';
  const before = useRef(step);
  useEffect(() => {
    if (before.current !== step) window.scrollTo({ top: 0 });
    before.current = step;
  }, [step]);
  if (!d.me && d.move === 'join') return <Join d={d} fan={fan} path={path} />;
  if (!d.me) {
    // Sent to one fan, who may only need to log in.
    return (
      <Closed signedIn={!!fan} title={t.forSomeoneElse} body={fan ? t.closedBody : t.forSomeoneElseBody}>
        {!fan && <ButtonLink href={withNext('/login', here)} variant="accent">{t.logIn}</ButtonLink>}
      </Closed>
    );
  }
  if (d.status === 'expired' || d.status === 'cancelled') return <Closed signedIn={!!fan} title={t.closedTitle} body={t.closedBody} />;
  if (d.move === 'seal') return <SealMore d={d} path={path} />;
  if (d.status === 'open') return <Sent d={d} path={path} />;
  // A new game for each of its two sides, so nothing of one is left when the other signs in.
  return (
    <PlayShootout key={d.me} d={d} me={d.me}>
      {(again) => (d.status === 'over' ? <Result d={d} fan={fan} path={path} again={again} /> : <Waiting d={d} fan={fan} path={path} />)}
    </PlayShootout>
  );
}

/* ------------------------------------------------------------- taking it up */

function Join({ d, fan, path }: { d: ShootoutDto; fan: MeDto | undefined; path: string }) {
  const t = useT().shootout;
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState('');
  const who = d.challenger.user;
  const challenger = d.challenger.name ?? t.someone;
  const refused = (e: unknown) => {
    toast({ tone: 'error', title: t.notJoined, description: errorMessage(e) });
    if (e instanceof ApiError && e.status === 410) void qc.invalidateQueries({ queryKey: shootoutKey(d.token) });
  };
  const join = useMutation({
    mutationFn: () => api<ShootoutDto>(`${path}/join`, { method: 'POST', body: fan ? {} : { name: name.trim() || null } }),
    onSuccess: (v) => {
      qc.setQueryData(shootoutKey(d.token), v);
      void qc.invalidateQueries({ queryKey: ['shootouts'] });
    },
    onError: refused,
  });
  const decline = useMutation({
    mutationFn: () => api(path, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['shootouts'] });
      router.push('/shootout');
    },
    onError: refused,
  });
  return (
    <form
      className="space-y-5 pt-6"
      onSubmit={(e) => {
        e.preventDefault();
        join.mutate();
      }}
    >
      <div>
        {who && <Avatar src={who.avatarUrl} name={who.displayName} size={56} ring={who.favoriteClub?.primaryColor} className="mb-3" />}
        <h1 className="display text-[38px] leading-[1.05] text-ink [overflow-wrap:anywhere] sm:text-[48px]">{t.challenges(challenger)}</h1>
        <p className="mt-2 text-[16px] text-ink-2">{t.joinIntro}</p>
      </div>
      <Card className="space-y-4 p-5">
        {!fan && (
          <Field label={t.yourName} hint={t.yourNameHint} htmlFor="shootout-name" optional>
            <Input id="shootout-name" value={name} maxLength={SHOOTOUT_NAME_MAX} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <Button type="submit" variant="accent" size="lg" className="w-full" loading={join.isPending} icon={<Play className="size-4" fill="currentColor" aria-hidden />}>
          {t.play}
        </Button>
        {d.sent && (
          <Button variant="ghost" className="w-full" loading={decline.isPending} onClick={() => decline.mutate()}>
            {t.decline}
          </Button>
        )}
        {!fan && (
          <p className="text-center text-[13.5px]">
            <Link href={withNext('/login', `/shootout/${d.token}`)} className="font-semibold text-ink underline">
              {t.haveAccount}
            </Link>
          </p>
        )}
      </Card>
      <ul className="space-y-1.5 text-[13.5px] text-ink-3">
        <li>{t.rule}</li>
        <li>{t.videoNote}</li>
      </ul>
    </form>
  );
}

/* ----------------------------------------------------------------- waiting */

function CallOff({ d, path }: { d: ShootoutDto; path: string }) {
  const t = useT().shootout;
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const off = useMutation({
    mutationFn: () => api(path, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['shootouts'] });
      router.push('/shootout');
    },
    onError: (e) => {
      setAsking(false);
      toast({ tone: 'error', title: t.notCalledOff, description: errorMessage(e) });
      void qc.invalidateQueries({ queryKey: shootoutKey(d.token) });
    },
  });
  return (
    <>
      <Button variant="ghost" size="sm" className="text-danger" onClick={() => setAsking(true)}>
        {t.callOff}
      </Button>
      <Confirm open={asking} onClose={() => setAsking(false)} title={t.callOffTitle} body={t.callOffBody} keep={t.keep} yes={t.callOff} pending={off.isPending} onYes={() => off.mutate()} />
    </>
  );
}

/** The challenger's side of one nobody has taken up yet. */
function Sent({ d, path }: { d: ShootoutDto; path: string }) {
  const t = useT().shootout;
  const fmt = useFormat();
  const name = d.friend?.name;
  return (
    <div className="space-y-5 pt-6">
      <div>
        <h1 className="display text-[36px] leading-[1.05] text-ink [overflow-wrap:anywhere] sm:text-[46px]">{d.sent && name ? t.sentTitle(name) : t.sendTitle}</h1>
        <p className="mt-2 text-[16px] text-ink-2">{d.sent ? t.sentBody : t.sendBody(fmt.longDate(d.expiresAt))}</p>
      </div>
      <Card className="p-5">
        <ShareLink path={`/shootout/${d.token}`} label={t.link} text={t.sendText} />
      </Card>
      <CallOff d={d} path={path} />
    </div>
  );
}

function Waiting({ d, fan, path }: { d: ShootoutDto; fan: MeDto | undefined; path: string }) {
  const t = useT().shootout;
  const other = (d.me === 'challenger' ? d.friend : d.challenger)?.name ?? t.someone;
  const level = d.status === 'level';
  return (
    <div className="space-y-4">
      <div>
        <h1 className="display text-[34px] leading-[1.05] text-ink [overflow-wrap:anywhere]">{level ? t.levelWait : t.waiting(other)}</h1>
        <p className="mt-1.5 text-[15px] text-ink-2">{level ? t.levelWaitBody(other) : fan ? t.waitingBody : t.waitingGuest}</p>
      </div>
      {!fan && <SignUp token={d.token} />}
      {fan && <CallOff d={d} path={path} />}
    </div>
  );
}

/** Level after five: the friend hides five more. */
function SealMore({ d, path }: { d: ShootoutDto; path: string }) {
  const t = useT().shootout;
  const toast = useToast();
  const qc = useQueryClient();
  const cast = castOf(d, 'friend');
  const seal = useMutation({
    mutationFn: (picks: object) => api<ShootoutDto>(`${path}/seal`, { method: 'POST', body: picks }),
    onSuccess: (v) => qc.setQueryData(shootoutKey(d.token), v),
    onError: (e) => {
      toast({ tone: 'error', title: t.notSent, description: errorMessage(e) });
      if (e instanceof ApiError && e.status < 500 && e.status > 0) void qc.invalidateQueries({ queryKey: shootoutKey(d.token) });
    },
  });
  return (
    <div className="space-y-5 pt-6">
      <div>
        <h1 className="display text-[36px] leading-[1.05] text-ink">{t.levelTitle}</h1>
        <p className="mt-2 text-[15.5px] text-ink-2 [overflow-wrap:anywhere]">{t.levelBody(cast.other.name ?? t.someone)}</p>
      </div>
      <SealPicks
        me={cast.me}
        other={cast.other}
        seed={`shootout:${d.token}`}
        finish={(picks) => (
          <Button variant="accent" size="lg" className="w-full" loading={seal.isPending} onClick={() => seal.mutate(picks)}>
            {t.sealMore}
          </Button>
        )}
      />
    </div>
  );
}

/* ------------------------------------------------------------- how it ended */

function SignUp({ token }: { token: string }) {
  const t = useT().shootout;
  const here = `/shootout/${token}`;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-[17px] font-bold text-ink">{t.signUpTitle}</h2>
      <p className="text-[14px] text-ink-2">{t.signUpBody}</p>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={withNext('/signup', here)} variant="accent">
          {t.signUp}
        </ButtonLink>
        <ButtonLink href={withNext('/login', here)} variant="secondary">
          {t.haveAccount}
        </ButtonLink>
      </div>
    </Card>
  );
}

function Result({ d, fan, path, again }: { d: ShootoutDto; fan: MeDto | undefined; path: string; again: () => void }) {
  const t = useT().shootout;
  const { locale } = useFormat();
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const goals = (side: 'challenger' | 'friend') => d.kicks.filter((k) => k.by === side && k.goal).length;
  const me = d.me!;
  const [mine, theirs] = me === 'challenger' ? [goals('challenger'), goals('friend')] : [goals('friend'), goals('challenger')];
  const how = d.winner === null ? 'drawn' : d.winner === me ? 'won' : 'lost';
  const other = me === 'challenger' ? d.friend : d.challenger;
  const video = useMutation({
    mutationFn: () => api<VideoProjectDto>(`/video${path}`, { method: 'POST', body: { language: locale } }),
    onSuccess: (v) => {
      qc.setQueryData(['video', v.id], v);
      void qc.invalidateQueries({ queryKey: shootoutKey(d.token) });
      router.push(`/studio/video/${v.id}`);
    },
    onError: (e) => toast({ tone: 'error', title: t.videoFailed, description: errorMessage(e) }),
  });
  const inAccount = !!fan && !d.claimable;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="display text-[40px] leading-[1.05] text-ink">{t[how](mine, theirs)}</h1>
        <p className="mt-1.5 text-[15.5px] text-ink-2">{t[`${how}Body`]}</p>
        {d.record && d.record.won + d.record.lost + d.record.drawn > 1 && (
          <p className="mt-2 text-[14px] font-semibold text-ink-2 [overflow-wrap:anywhere]">
            {t.record(other?.name ?? t.someone)}: {t.recordLine(d.record.won, d.record.lost, d.record.drawn)}
          </p>
        )}
      </div>
      {inAccount ? (
        <>
          {d.videoId ? (
            <ButtonLink href={`/studio/video/${d.videoId}`} variant="accent" size="lg" className="w-full" icon={<Clapperboard className="size-5" aria-hidden />}>
              {t.openVideo}
            </ButtonLink>
          ) : (
            <div>
              <Button variant="accent" size="lg" className="w-full" loading={video.isPending} icon={<Clapperboard className="size-5" aria-hidden />} onClick={() => video.mutate()}>
                {t.makeVideo}
              </Button>
              <p className="mt-2 text-center text-[13px] text-ink-3">{t.videoFree}</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={other?.user ? `/shootout?rematch=${encodeURIComponent(d.token)}` : '/shootout?new=1'} variant="secondary">
              {other?.user ? t.rematch : t.startOwn}
            </ButtonLink>
            <Button variant="ghost" icon={<RotateCcw className="size-4" aria-hidden />} onClick={again}>
              {t.again}
            </Button>
          </div>
        </>
      ) : (
        <>
          {!fan && <SignUp token={d.token} />}
          <Button variant="ghost" icon={<RotateCcw className="size-4" aria-hidden />} onClick={again}>
            {t.again}
          </Button>
        </>
      )}
    </div>
  );
}
