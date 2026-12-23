'use client';

import type { ChallengeDto, ChallengePhase } from '@sceneai/shared';
import { Clock, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import type { AppMessages } from '@/i18n/dict';
import { useFormat, useT } from '@/i18n/provider';
import { ClubCrest } from './club';
import { Badge } from './ui/primitives';

/** Badge tone per phase; the label is t.meta.challengePhase[phase]. */
export const PHASE_TONE: Record<ChallengePhase, 'lime' | 'flare' | 'sky' | 'neutral' | 'gold' | 'danger'> = {
  UPCOMING: 'sky',
  SUBMISSIONS: 'lime',
  VOTING: 'flare',
  AWAITING_RESULT: 'gold',
  COMPLETED: 'neutral',
  CANCELLED: 'danger',
};

export function deadlineLabel(c: ChallengeDto, t: AppMessages, countdown: (iso: string) => string) {
  if (c.phase === 'UPCOMING') return t.challenge.opensIn(countdown(c.opensAt));
  if (c.phase === 'SUBMISSIONS') return t.challenge.entriesCloseIn(countdown(c.submissionClosesAt));
  if (c.phase === 'VOTING' && c.votingClosesAt) return t.challenge.votingEndsIn(countdown(c.votingClosesAt));
  if (c.phase === 'AWAITING_RESULT') return c.type === 'score_prediction' ? t.challenge.settlesAfterWhistle : t.challenge.countingVotes;
  return t.challenge.finished;
}

export function ChallengeCard({ c, className }: { c: ChallengeDto; className?: string }) {
  const home = c.homeClub ?? c.fixture?.homeClub ?? null;
  const away = c.awayClub ?? c.fixture?.awayClub ?? null;
  const t = useT();
  const fmt = useFormat();
  return (
    <Link href={`/battles/${c.slug}`} className={cn('group relative flex flex-col overflow-hidden rounded-[var(--radius-card)] bg-paper ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]', className)}>
      <div className="relative h-24 overflow-hidden" style={{ background: `linear-gradient(115deg, ${home?.primaryColor ?? '#0E5C3A'} 0 49.5%, #14161A 49.5% 50.5%, ${away?.primaryColor ?? '#FF5A1F'} 50.5% 100%)` }}>
        <div className="pitch-lines absolute inset-0 opacity-60" />
        <div className="absolute inset-x-4 bottom-3 flex items-end justify-between">
          {home ? <ClubCrest club={home} size={40} /> : <span />}
          <span className="display rounded-md bg-ink px-2 py-0.5 text-[16px] text-lime">VS</span>
          {away ? <ClubCrest club={away} size={40} /> : <span />}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Badge tone={PHASE_TONE[c.phase]}>{t.meta.challengePhase[c.phase]}</Badge>
          <Badge>{t.meta.challengeType[c.type]}</Badge>
          {c.community && <Badge tone="pitch">{c.community.name}</Badge>}
        </div>
        <h3 className="text-[16px] font-bold leading-snug text-ink group-hover:underline">{c.title}</h3>
        <div className="mt-auto flex items-center gap-4 pt-4 text-[12px] font-semibold text-ink-3">
          <span className="flex items-center gap-1">
            <Clock className="size-3.5" />
            {deadlineLabel(c, t, fmt.countdown)}
          </span>
          <span className="flex items-center gap-1">
            <Users className="size-3.5" />
            {c.entryCount}
          </span>
          {c.prizePoints > 0 && (
            <span className="flex items-center gap-1">
              <Trophy className="size-3.5 text-gold" />
              {t.common.points(c.prizePoints)}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
