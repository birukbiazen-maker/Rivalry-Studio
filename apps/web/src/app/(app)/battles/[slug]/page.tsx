'use client';

import { type ChallengeDto, type ChallengeEntryDto, type MeDto, type Paginated, type PostDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Crown, Minus, Plus, Trophy, Vote } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { deadlineLabel, PHASE_TONE } from '@/components/challenge-card';
import { useFormat, useT } from '@/i18n/provider';
import { ClubCrest } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { PostCard } from '@/components/post-card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Dialog } from '@/components/ui/overlay';
import { Avatar, Badge, Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-2">
      <span className="text-[12px] font-bold uppercase tracking-wider text-ink-3">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" className="grid size-10 place-items-center rounded-full bg-chalk ring-1 ring-line hover:ring-ink" aria-label={t.battle.decrease(label)} onClick={() => onChange(Math.max(0, value - 1))}>
          <Minus className="size-4" />
        </button>
        <span className="display w-14 text-center text-[48px] tabular text-ink" aria-live="polite">
          {value}
        </span>
        <button type="button" className="grid size-10 place-items-center rounded-full bg-chalk ring-1 ring-line hover:ring-ink" aria-label={t.battle.increase(label)} onClick={() => onChange(Math.min(20, value + 1))}>
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function PickPost({ open, onOpenChange, c, me, onPicked }: { open: boolean; onOpenChange: (o: boolean) => void; c: ChallengeDto; me: MeDto; onPicked: (postId: string) => void }) {
  const t = useT();
  const posts = useQuery({ queryKey: ['my-posts', me.username], queryFn: () => api<Paginated<PostDto>>(`/users/${me.username}/posts`), enabled: open });
  const eligible = (posts.data?.items ?? []).filter((p) => (c.type === 'funniest_video' ? p.project?.kind === 'VIDEO' : c.type === 'funniest_meme' ? p.project?.kind === 'MEME' || p.project?.kind === 'IMAGE' : true));
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t.battle.chooseEntry} description={t.battle.chooseEntryBody} size="lg">
      <div className="space-y-3 pb-4">
        {posts.isLoading && <Skeleton className="h-40" />}
        {!posts.isLoading && eligible.length === 0 && (
          <EmptyState
            title={t.battle.nothingEligible}
            body={c.type === 'funniest_video' ? t.battle.needVideo : c.type === 'funniest_meme' ? t.battle.needMeme : t.battle.needPost}
            action={
              <ButtonLink href={c.type === 'funniest_video' ? '/studio/video/new' : '/studio'} variant="accent">
                {t.battle.createNow}
              </ButtonLink>
            }
          />
        )}
        {eligible.map((p) => (
          <button key={p.id} type="button" onClick={() => onPicked(p.id)} className="flex w-full items-center gap-3 rounded-2xl bg-chalk p-3 text-left ring-1 ring-line hover:ring-ink">
            {p.project?.thumbnail || p.project?.output ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={(p.project.thumbnail ?? p.project.output)!.url} alt="" className="size-16 rounded-xl object-cover" />
            ) : (
              <span className="grid size-16 place-items-center rounded-xl bg-ink text-[11px] font-bold text-lime">{t.battle.text}</span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-bold text-ink">{p.project?.title ?? t.battle.post}</span>
              <span className="line-clamp-2 text-[13px] text-ink-3">{p.body}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export default function BattlePage() {
  const { slug } = useParams<{ slug: string }>();
  const me = useMe();
  const toast = useToast();
  const qc = useQueryClient();
  const [home, setHome] = useState(1);
  const [away, setAway] = useState(1);
  const [picking, setPicking] = useState(false);
  const c = useQuery({ queryKey: ['challenge', slug], queryFn: () => api<ChallengeDto>(`/challenges/${slug}`) });
  const entries = useQuery({ queryKey: ['entries', slug], queryFn: () => api<ChallengeEntryDto[]>(`/challenges/${slug}/entries`) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['challenge', slug] });
    qc.invalidateQueries({ queryKey: ['entries', slug] });
    me.refetch();
  };
  const submit = useMutation({
    mutationFn: (body: object) => api(`/challenges/${slug}/entries`, { method: 'POST', body }),
    onSuccess: () => {
      setPicking(false);
      refresh();
      toast({ tone: 'success', title: t.battle.youreIn, description: t.battle.youreInBody });
    },
    onError: (e) => toast({ tone: 'error', title: t.battle.entryRejected, description: errorMessage(e) }),
  });
  const t = useT();
  const fmt = useFormat();
  const vote = useMutation({
    mutationFn: (entryId: string) => api(`/challenges/${slug}/votes`, { method: 'POST', body: { entryId } }),
    onSuccess: () => {
      refresh();
      toast({ tone: 'success', title: t.battle.voteCounted, description: t.battle.voteCountedBody });
    },
    onError: (e) => toast({ tone: 'error', title: t.battle.voteRejected, description: errorMessage(e) }),
  });

  if (c.isLoading) return <Skeleton className="h-96 rounded-[28px]" />;
  if (c.error) return <ErrorState error={c.error} onRetry={() => c.refetch()} />;
  const b = c.data!;
  const homeClub = b.homeClub ?? b.fixture?.homeClub ?? null;
  const awayClub = b.awayClub ?? b.fixture?.awayClub ?? null;
  const prediction = b.type === 'score_prediction';
  const list = entries.data ?? [];

  return (
    <div className="space-y-8">
      <div className="relative overflow-hidden rounded-[28px] text-chalk" style={{ background: `linear-gradient(115deg, ${homeClub?.primaryColor ?? '#0E5C3A'} 0 49.6%, #14161A 49.6% 50.4%, ${awayClub?.primaryColor ?? '#FF5A1F'} 50.4%)` }}>
        <div className="absolute inset-0 bg-ink/55" aria-hidden />
        <div className="pitch-lines absolute inset-0 opacity-40" aria-hidden />
        <div className="relative p-6 sm:p-8">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={PHASE_TONE[b.phase]}>{t.meta.challengePhase[b.phase]}</Badge>
            <Badge tone="ink">{t.meta.challengeType[b.type]}</Badge>
            {b.community && (
              <Link href={`/c/${b.community.slug}`}>
                <Badge tone="pitch">{b.community.name}</Badge>
              </Link>
            )}
          </div>
          <h1 className="display mt-3 max-w-3xl text-[40px] sm:text-[56px]">{b.title}</h1>
          {b.description && <p className="mt-2 max-w-2xl text-[15px] text-chalk/80">{b.description}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <div className="flex items-center gap-3">
              {homeClub && <ClubCrest club={homeClub} size={52} />}
              {homeClub && awayClub && <span className="display text-[22px] text-lime">VS</span>}
              {awayClub && <ClubCrest club={awayClub} size={52} />}
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] font-semibold">
              <span className="flex items-center gap-1.5">
                <Clock className="size-4 text-lime" />
                {deadlineLabel(b, t, fmt.countdown)}
              </span>
              <span>{t.battle.entries(b.entryCount)}</span>
              {!prediction && <span>{t.battle.votes(b.voteCount)}</span>}
              {b.prizePoints > 0 && (
                <span className="flex items-center gap-1.5">
                  <Trophy className="size-4 text-gold" />
                  {t.battle.prize(b.prizePoints)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {/* Action panel */}
          {b.phase === 'SUBMISSIONS' && !b.myEntryId && (
            <Card className="p-6">
              {prediction ? (
                <>
                  <h2 className="text-[17px] font-bold text-ink">{t.battle.callScore}</h2>
                  <p className="mt-1 text-[13.5px] text-ink-3">{t.battle.callScoreBody}</p>
                  <div className="mt-5 flex items-center justify-center gap-6 sm:gap-10">
                    <Stepper label={homeClub?.shortName ?? b.fixture?.homeName ?? t.battle.home} value={home} onChange={setHome} />
                    <span className="display mt-6 text-[32px] text-ink-4">–</span>
                    <Stepper label={awayClub?.shortName ?? b.fixture?.awayName ?? t.battle.away} value={away} onChange={setAway} />
                  </div>
                  <Button variant="accent" size="lg" className="mt-6 w-full" loading={submit.isPending} onClick={() => submit.mutate({ kind: 'prediction', homeScore: home, awayScore: away })}>
                    {t.battle.lockIn(`${home}–${away}`)}
                  </Button>
                </>
              ) : (
                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                  <div className="flex-1">
                    <h2 className="text-[17px] font-bold text-ink">{t.battle.enter}</h2>
                    <p className="mt-1 text-[13.5px] text-ink-3">{t.battle.enterBody}</p>
                  </div>
                  <Button variant="accent" icon={<Plus className="size-4" />} onClick={() => setPicking(true)}>
                    {t.battle.chooseEntryButton}
                  </Button>
                </div>
              )}
            </Card>
          )}
          {b.myEntryId && b.phase !== 'COMPLETED' && (
            <Card className="flex items-center gap-3 bg-lime-50 p-4 ring-lime/60">
              <Check className="size-5 text-pitch" strokeWidth={3} />
              <p className="text-[14px] font-semibold text-ink">{t.battle.entered} {b.phase === 'VOTING' ? t.battle.enteredVoting : t.battle.enteredWait}</p>
            </Card>
          )}
          {b.phase === 'VOTING' && (
            <p className="flex items-center gap-2 rounded-2xl bg-flare-50 px-4 py-3 text-[14px] font-semibold text-ink">
              <Vote className="size-4 text-flare" />
              {b.myVoteEntryId ? t.battle.thanksVote : t.battle.voteHint}
            </p>
          )}

          {/* Entries */}
          <section>
            <h2 className="mb-3 text-[17px] font-bold text-ink">{b.phase === 'COMPLETED' ? t.battle.finalStandings : t.battle.entriesTitle}</h2>
            {entries.isLoading ? (
              <Skeleton className="h-60" />
            ) : list.length === 0 ? (
              <EmptyState title={t.battle.noEntries} body={b.phase === 'SUBMISSIONS' ? t.battle.beFirst : t.battle.hadNoEntries} />
            ) : prediction ? (
              <Card className="divide-y divide-line">
                {list.map((e) => (
                  <div key={e.id} className={cn('flex items-center gap-3 px-4 py-3', e.isMine && 'bg-lime-50')}>
                    {e.rank && <span className="display w-6 text-[20px] text-ink-4">{e.rank}</span>}
                    <Avatar src={e.user.avatarUrl} name={e.user.displayName} size={34} ring={e.user.favoriteClub?.primaryColor} />
                    <Link href={`/u/${e.user.username}`} className="min-w-0 flex-1 truncate text-[14px] font-bold text-ink hover:underline">
                      {e.user.displayName}
                    </Link>
                    <span className="display text-[22px] tabular text-ink">{e.prediction ? `${e.prediction.homeScore}–${e.prediction.awayScore}` : t.battle.hidden}</span>
                    {e.pointsAwarded != null && <Badge tone={e.pointsAwarded ? 'lime' : 'neutral'}>+{e.pointsAwarded}</Badge>}
                  </div>
                ))}
                {b.phase === 'SUBMISSIONS' && <p className="px-4 py-3 text-[12.5px] text-ink-4">{t.battle.revealedAtKickoff}</p>}
              </Card>
            ) : (
              <div className="space-y-5">
                {list.map((e) => (
                  <div key={e.id} className="relative">
                    {e.rank && b.phase === 'COMPLETED' && (
                      <div className={cn('mb-2 flex items-center gap-2 text-[14px] font-bold', e.rank === 1 ? 'text-gold' : 'text-ink-2')}>
                        {e.rank === 1 ? <Crown className="size-5" /> : <span className="display text-[20px]">#{e.rank}</span>}
                        {e.rank === 1 ? t.battle.winner : t.battle.place(e.rank!)} · {t.battle.votes(e.voteCount ?? 0)}{e.pointsAwarded ? ` · +${t.common.points(e.pointsAwarded)}` : ''}
                      </div>
                    )}
                    {e.post ? <PostCard post={e.post} /> : null}
                    {b.phase === 'VOTING' && !e.isMine && (
                      <Button
                        variant={b.myVoteEntryId === e.id ? 'accent' : 'primary'}
                        className="mt-2 w-full"
                        icon={b.myVoteEntryId === e.id ? <Check className="size-4" /> : <Vote className="size-4" />}
                        disabled={!!b.myVoteEntryId}
                        loading={vote.isPending && vote.variables === e.id}
                        onClick={() => vote.mutate(e.id)}
                      >
                        {b.myVoteEntryId === e.id ? t.battle.yourVote : b.myVoteEntryId ? t.battle.voted : t.battle.voteFor(e.user.displayName)}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          {b.fixture && <FixtureCard f={b.fixture} />}
          <Card className="p-5">
            <h2 className="text-[15px] font-bold text-ink">{t.battle.rules}</h2>
            <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2">{b.rules || t.battle.defaultRules}</p>
            <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-[12.5px]">
              <div className="flex justify-between gap-2">
                <dt className="text-ink-3">{t.battle.opens}</dt>
                <dd className="font-semibold text-ink">{fmt.dateTime(b.opensAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-ink-3">{prediction ? t.battle.locks : t.battle.entriesClose}</dt>
                <dd className="font-semibold text-ink">{fmt.dateTime(b.submissionClosesAt)}</dd>
              </div>
              {b.votingClosesAt && (
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-3">{t.battle.votingCloses}</dt>
                  <dd className="font-semibold text-ink">{fmt.dateTime(b.votingClosesAt)}</dd>
                </div>
              )}
            </dl>
            <p className="mt-4 text-[11.5px] text-ink-4">{t.battle.noBetting}</p>
          </Card>
        </aside>
      </div>
      {me.data && <PickPost open={picking} onOpenChange={setPicking} c={b} me={me.data} onPicked={(postId) => submit.mutate({ kind: 'post', postId })} />}
    </div>
  );
}
