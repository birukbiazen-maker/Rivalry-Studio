'use client';

import type { ShootoutDto, ShootoutListItemDto, UserSummaryDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Goal, Lock } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { FriendPicker } from '@/components/friend-picker';
import { castOf, SealPicks } from '@/components/shootout';
import { ShootoutRow } from '@/components/shootout-list';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/provider';
import { api } from '@/lib/api';
import { useMe } from '@/lib/hooks';

export default function ShootoutsPage() {
  return (
    <Suspense>
      <Shootouts />
    </Suspense>
  );
}

function Shootouts() {
  const t = useT().shootout;
  const params = useSearchParams();
  const rematchOf = params.get('rematch');
  const picking = !!rematchOf || params.has('new');
  const q = useQuery({ queryKey: ['shootouts'], queryFn: () => api<ShootoutListItemDto[]>('/shootouts'), enabled: !picking });
  if (picking) return <Start rematchOf={rematchOf} />;
  return (
    <div className="space-y-8">
      <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-chalk sm:p-8">
        <div className="pitch-lines absolute inset-0 opacity-50" aria-hidden />
        <div className="relative max-w-xl">
          <div className="eyebrow text-lime">{t.eyebrow}</div>
          <h1 className="display mt-1 text-[40px] sm:text-[56px]">{t.title}</h1>
          <p className="mt-2 text-[15px] text-chalk/75">{t.intro}</p>
          <ButtonLink href="/shootout?new=1" variant="accent" size="lg" className="mt-5" icon={<Goal className="size-5" aria-hidden />}>
            {t.start}
          </ButtonLink>
        </div>
      </div>
      {q.isPending ? (
        <Skeleton className="h-48 rounded-3xl" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.length ? (
        <section>
          <h2 className="mb-3 text-[18px] font-bold text-ink">{t.yours}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {q.data.map((s) => (
              <li key={s.token}>
                <ShootoutRow s={s} />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <ol className="grid gap-3 sm:grid-cols-3">
          {(['hide', 'send', 'watch'] as const).map((s, i) => (
            <li key={s} className="rounded-2xl bg-paper p-5 ring-1 ring-line">
              <span className="display text-[34px] leading-none text-pitch">{i + 1}</span>
              <h2 className="mt-2 text-[16px] font-bold text-ink">{t.steps[s].title}</h2>
              <p className="mt-1 text-[14px] text-ink-3">{t.steps[s].body}</p>
            </li>
          ))}
        </ol>
      )}
      <p className="text-[12.5px] text-ink-3">
        {t.rule} {t.videoNote} {t.forFun}
      </p>
    </div>
  );
}

/** Hides the ten picks, then sends them: a link for anyone, a follower, or the other fan of a finished one. */
function Start({ rematchOf }: { rematchOf: string | null }) {
  const words = useT();
  const t = words.shootout;
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const me = useMe();
  const [friend, setFriend] = useState<UserSummaryDto | null>(null);
  const before = useQuery({ queryKey: ['shootout', rematchOf], queryFn: () => api<ShootoutDto>(`/shootouts/${encodeURIComponent(rematchOf!)}`), enabled: !!rematchOf });
  const was = before.data?.me ? castOf(before.data, before.data.me) : null;
  const club = me.data?.favoriteClub ?? null;
  const myFan = me.data?.fan ?? null;
  const mine = useMemo(() => ({ fan: myFan, club, name: null }), [myFan, club]);
  const create = useMutation({
    mutationFn: (picks: object) => api<ShootoutDto>('/shootouts', { method: 'POST', body: { picks, ...(rematchOf ? { rematchOf } : { friendId: friend?.id ?? null }) } }),
    onSuccess: (v) => {
      qc.setQueryData(['shootout', v.token], v);
      void qc.invalidateQueries({ queryKey: ['shootouts'] });
      router.push(`/shootout/${v.token}`);
    },
    onError: (e) => toast({ tone: 'error', title: t.notStarted, description: errorMessage(e) }),
  });
  const to = rematchOf ? (was?.other.name ?? null) : (friend?.displayName ?? null);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center gap-1.5">
        <Link href="/shootout" aria-label={t.all} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-ink/5 hover:text-ink">
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="display text-[28px] leading-[1.05] text-ink [overflow-wrap:anywhere] sm:text-[34px]">{rematchOf ? (to ? t.rematchWith(to) : t.rematch) : t.start}</h1>
      </div>
      <SealPicks
        me={mine}
        other={was?.other}
        seed="shootout:new"
        finish={(picks) => (
          <div className="space-y-5">
            {!rematchOf && (
              <Card className="overflow-hidden px-6 py-4">
                <FriendPicker value={friend} onChange={setFriend} />
              </Card>
            )}
            <Button variant="accent" size="lg" className="h-auto min-h-13 w-full whitespace-normal py-3" icon={<Lock className="size-4 shrink-0" aria-hidden />} loading={create.isPending} onClick={() => create.mutate(picks)}>
              {to ? t.sendTo(to) : t.getLink}
            </Button>
            <p className="text-[13px] text-ink-3">{t.videoNote}</p>
          </div>
        )}
      />
    </div>
  );
}
