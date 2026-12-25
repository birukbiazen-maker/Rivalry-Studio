'use client';

import type { LeagueInviteDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/brand';
import { Button, ButtonLink } from '@/components/ui/button';
import { Avatar, Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { leagueName } from '@/i18n/data';
import { useLocale, useT } from '@/i18n/provider';
import { api, ApiError } from '@/lib/api';
import { fanOf, useMe } from '@/lib/hooks';
import { withNext } from '@/lib/next-path';

/** An invitation to a prediction league: who asks, how it works, and what joining means. Open to signed-out visitors too. */
export function LeagueInvite({ token }: { token: string }) {
  const words = useT();
  const t = words.predictions;
  const me = useMe();
  const fan = fanOf(me.data);
  const q = useQuery({
    queryKey: ['league-invite', token],
    queryFn: () => api<LeagueInviteDto>(`/prediction-invites/${encodeURIComponent(token)}`),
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
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-64 rounded-3xl" />
          </>
        ) : closed ? (
          <Card className="p-6 text-center">
            <h1 className="display text-[34px] text-ink">{t.closed}</h1>
            <p className="mt-2 text-[15px] text-ink-3">{t.closedBody}</p>
            <ButtonLink href={fan ? '/predictions' : '/'} variant="secondary" className="mt-5">
              {fan ? t.allLeagues : words.common.continue}
            </ButtonLink>
          </Card>
        ) : q.data ? (
          <Invitation token={token} invite={q.data} signedIn={!!fan} />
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

function Invitation({ token, invite, signedIn }: { token: string; invite: LeagueInviteDto; signedIn: boolean }) {
  const t = useT().predictions;
  const { locale } = useLocale();
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const here = `/league/${token}`;
  const join = useMutation({
    mutationFn: () => api<{ leagueId: string }>(`/prediction-invites/${token}/join`, { method: 'POST' }),
    onSuccess: ({ leagueId }) => {
      void qc.invalidateQueries({ queryKey: ['predictions'] });
      router.push(`/predictions/${leagueId}`);
    },
    onError: (e) => {
      toast({ tone: 'error', title: t.notJoined, description: errorMessage(e) });
      // Full, or closed meanwhile: the page says so.
      if (e instanceof ApiError && [409, 410].includes(e.status)) void qc.invalidateQueries({ queryKey: ['league-invite', token] });
    },
  });
  return (
    <>
      <div>
        <div className="mb-3 flex items-center gap-3">
          <Avatar src={invite.from.avatarUrl} name={invite.from.displayName} size={52} ring={invite.from.favoriteClub?.primaryColor} />
          <p className="text-[14px] font-semibold text-ink-3">{t.inIt(invite.members)}</p>
        </div>
        <h1 className="display text-[36px] leading-[1.05] text-ink [overflow-wrap:anywhere] sm:text-[46px]">{t.dares(invite.from.displayName)}</h1>
        <p className="mt-2 text-[16px] text-ink-2 [overflow-wrap:anywhere]">{t.joinIntro(invite.name, leagueName(invite.competition.name, locale))}</p>
      </div>
      {invite.leagueId ? (
        <ButtonLink href={`/predictions/${invite.leagueId}`} variant="accent" size="lg" className="w-full">
          {t.open}
        </ButtonLink>
      ) : (
        <Card className="space-y-4 p-5">
          <h2 className="text-[16px] font-bold text-ink">{t.howTitle}</h2>
          <ul className="space-y-2.5">
            {[t.points, t.how.see, t.how.tease, t.forFun, t.how.leave].map((line) => (
              <li key={line} className="flex gap-2.5 text-[14px] text-ink-2">
                <Check className="mt-0.5 size-4 shrink-0 text-pitch" aria-hidden /> <span>{line}</span>
              </li>
            ))}
          </ul>
          {invite.full ? (
            <>
              <p className="text-[14.5px] font-semibold text-ink">{t.full}</p>
              <ButtonLink href={signedIn ? '/predictions' : withNext('/signup', '/predictions')} variant="accent" size="lg" className="w-full">
                {t.start}
              </ButtonLink>
            </>
          ) : signedIn ? (
            <Button variant="accent" size="lg" className="w-full" loading={join.isPending} onClick={() => join.mutate()}>
              {t.join}
            </Button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={withNext('/signup', here)} variant="accent" size="lg">
                {t.signUp}
              </ButtonLink>
              <ButtonLink href={withNext('/login', here)} variant="secondary" size="lg">
                {t.logIn}
              </ButtonLink>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
