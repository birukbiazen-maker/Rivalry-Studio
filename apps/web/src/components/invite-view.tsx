'use client';

import type { FanInviteDto, MeDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, PartyPopper, UserRoundPen } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { DuelPreview, InviteLink, useLeave } from '@/components/friend-fan';
import { clubColour, FanPortrait } from '@/components/my-fan';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { clubName } from '@/i18n/data';
import { useLocale, useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { fanOf, useMe } from '@/lib/hooks';
import { withNext } from '@/lib/next-path';

/** An invitation to play the rival in a friend's video: who asks, what is said, what a yes means. Open to signed-out visitors too. */
export function InviteView({ token }: { token: string }) {
  const words = useT();
  const t = words.friendFan;
  const me = useMe();
  const fan = fanOf(me.data);
  const q = useQuery({
    queryKey: ['fan-invite', token],
    queryFn: () => api<FanInviteDto>(`/fan-invites/${encodeURIComponent(token)}`),
    retry: (n, e) => !(e instanceof ApiError && e.status < 500 && e.status > 0) && n < 2,
  });
  const closed = q.error instanceof ApiError && [404, 410].includes(q.error.status);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-chalk/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <Logo href={fan ? '/home' : '/'} />
          {fan && (
            <ButtonLink href="/home" variant="secondary" size="sm">
              {words.postPage.backToFeed}
            </ButtonLink>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-5 px-4 py-6">
        {q.isPending || me.isPending ? (
          <>
            <Skeleton className="h-10 w-3/4 rounded-xl" />
            <Skeleton className="h-72 rounded-3xl" />
            <Skeleton className="h-40 rounded-3xl" />
          </>
        ) : closed ? (
          <Card className="p-6 text-center">
            <h1 className="display text-[34px] text-ink">{t.closed}</h1>
            <p className="mt-2 text-[15px] text-ink-3">{t.closedBody}</p>
            <ButtonLink href={fan ? '/home' : '/'} variant="secondary" className="mt-5">
              {fan ? words.postPage.backToFeed : words.common.continue}
            </ButtonLink>
          </Card>
        ) : q.data ? (
          <Invitation invite={q.data} me={fan ?? null} />
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )}
        <p className="text-center text-[11.5px] text-ink-4">
          {words.common.disclaimer} <Link href="/community-rules" className="underline">{words.postPage.rules}</Link>
        </p>
      </main>
    </div>
  );
}

function Invitation({ invite, me }: { invite: FanInviteDto; me: MeDto | null }) {
  const words = useT();
  const t = words.friendFan;
  const { locale } = useLocale();
  const toast = useToast();
  const qc = useQueryClient();
  const here = `/invite/${invite.token}`;
  const name = invite.from.displayName;
  const { ask, dialog } = useLeave(() => void qc.resetQueries({ queryKey: ['fan-invite', invite.token] }));
  const accept = useMutation({
    mutationFn: () => api<FanInviteDto>(`/fan-invites/${invite.token}/accept`, { method: 'POST' }),
    onSuccess: (d) => {
      qc.setQueryData(['fan-invite', invite.token], d);
      void qc.invalidateQueries({ queryKey: ['fan-parts'] });
      window.scrollTo({ top: 0 });
    },
    onError: (e) => {
      toast({ tone: 'error', title: t.notJoined, description: errorMessage(e) });
      // Taken, withdrawn or run out meanwhile: the page says so.
      if (e instanceof ApiError && e.status === 410) void qc.invalidateQueries({ queryKey: ['fan-invite', invite.token] });
    },
  });
  const owner = invite.you === 'owner';
  const inIt = invite.you === 'friend';
  const [title, body] = owner
    ? invite.status === 'accepted'
      ? [t.yoursTaken, t.yoursTakenBody]
      : [t.yours, t.yoursBody]
    : inIt
      ? [t.joined, t.joinedBody(name)]
      : [t.asks(name), invite.rivalClub ? t.roleFor(clubName(invite.rivalClub, '', locale)) : t.role];
  const speaker = (s: FanInviteDto['words'][number]['speaker']) => (s === 'narrator' ? t.speaker.narrator : owner ? words.videoEditor.speakers[s] : s === 'hero' ? t.fanOf(name) : t.speaker.you);

  /** The fan that would play, or plays, the rival. */
  const myFan = me?.fan && (
    <div className="flex items-center gap-3">
      <FanPortrait fan={me.fan} club={clubColour(invite.rivalClub)} className="size-14 rounded-xl" />
      <div>
        <p className="text-[14px] font-bold text-ink">{t.speaker.you}</p>
        <Link href={withNext('/studio/fan', here)} className="text-[13px] font-semibold text-ink underline">
          {words.myFan.change}
        </Link>
      </div>
    </div>
  );

  let answer: ReactNode = null;
  if (owner) {
    answer = (
      <Card className="space-y-4 p-5">
        {invite.status === 'open' && <InviteLink token={invite.token} />}
        <ButtonLink href={`/studio/video/${invite.projectId}`} variant="secondary">
          {t.openVideo}
        </ButtonLink>
      </Card>
    );
  } else if (inIt) {
    answer = me && (
      <Card className="space-y-4 p-5">
        {myFan}
        <Button variant="ghost" className="-ml-3 text-danger" onClick={() => ask(invite.token)}>
          {t.leave}
        </Button>
      </Card>
    );
  }

  return (
    <>
      <div aria-live="polite">
        {inIt && <PartyPopper className="mb-2 size-8 text-pitch" aria-hidden />}
        <h1 className="display text-[38px] leading-[1.05] text-ink [overflow-wrap:anywhere] sm:text-[46px]">{title}</h1>
        <p className="mt-2 text-[15px] text-ink-2">{body}</p>
      </div>
      <DuelPreview invite={invite} friend={owner ? null : (me?.fan ?? null)} className="aspect-[4/3] rounded-3xl" />
      {answer}
      <Card className="p-5">
        <h2 className="text-[16px] font-bold text-ink">{t.words}</h2>
        <p className="text-[13px] text-ink-3 [overflow-wrap:anywhere]">{invite.title}</p>
        {invite.words.length ? (
          <ul className="mt-3 space-y-2.5" lang={invite.language}>
            {invite.words.map((w, i) => (
              <li key={i} className="text-[14.5px] text-ink [overflow-wrap:anywhere]">
                <span lang={locale} className={w.speaker === (owner ? 'hero' : 'villain') ? 'mr-1.5 rounded-md bg-lime px-1.5 py-0.5 text-[12px] font-bold text-ink' : 'mr-1.5 text-[12px] font-bold text-ink-3'}>
                  {speaker(w.speaker)}
                </span>
                {w.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[14.5px] text-ink-3">{t.noWords}</p>
        )}
      </Card>
      {!owner && !inIt && (
        <Card className="space-y-4 p-5">
          <h2 className="text-[16px] font-bold text-ink">{t.ifYes}</h2>
          <ul className="space-y-2.5">
            {[t.terms.look(name), t.terms.once, t.terms.words(name), t.terms.leave].map((line) => (
              <li key={line} className="flex gap-2.5 text-[14px] text-ink-2">
                <Check className="mt-0.5 size-4 shrink-0 text-pitch" aria-hidden /> <span>{line}</span>
              </li>
            ))}
          </ul>
          {!me ? (
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={withNext('/signup', here)} variant="accent" size="lg">
                {t.signUp}
              </ButtonLink>
              <ButtonLink href={withNext('/login', here)} variant="secondary" size="lg">
                {t.logIn}
              </ButtonLink>
            </div>
          ) : me.fan ? (
            <>
              {myFan}
              <Button variant="accent" size="lg" className="w-full" loading={accept.isPending} onClick={() => accept.mutate()}>
                {t.accept}
              </Button>
            </>
          ) : (
            <ButtonLink href={withNext('/studio/fan', here)} variant="accent" size="lg" className="w-full" icon={<UserRoundPen className="size-5" aria-hidden />}>
              {t.design}
            </ButtonLink>
          )}
        </Card>
      )}
      {dialog}
    </>
  );
}
