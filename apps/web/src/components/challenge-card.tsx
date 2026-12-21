import { CHALLENGE_TYPE_META, type ChallengeDto, type ChallengePhase } from '@rivalry/shared';
import { Clock, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { countdown } from '@/lib/format';
import { ClubCrest } from './club';
import { Badge } from './ui/primitives';

export const PHASE_META: Record<ChallengePhase, { label: string; tone: 'lime' | 'flare' | 'sky' | 'neutral' | 'gold' | 'danger' }> = {
  UPCOMING: { label: 'Opens soon', tone: 'sky' },
  SUBMISSIONS: { label: 'Entries open', tone: 'lime' },
  VOTING: { label: 'Voting live', tone: 'flare' },
  AWAITING_RESULT: { label: 'Results pending', tone: 'gold' },
  COMPLETED: { label: 'Final results', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};

export function deadlineLabel(c: ChallengeDto) {
  if (c.phase === 'UPCOMING') return `Opens in ${countdown(c.opensAt)}`;
  if (c.phase === 'SUBMISSIONS') return `Entries close in ${countdown(c.submissionClosesAt)}`;
  if (c.phase === 'VOTING' && c.votingClosesAt) return `Voting ends in ${countdown(c.votingClosesAt)}`;
  if (c.phase === 'AWAITING_RESULT') return c.type === 'score_prediction' ? 'Settles after the final whistle' : 'Counting votes';
  return 'Finished';
}

export function ChallengeCard({ c, className }: { c: ChallengeDto; className?: string }) {
  const home = c.homeClub ?? c.fixture?.homeClub ?? null;
  const away = c.awayClub ?? c.fixture?.awayClub ?? null;
  const phase = PHASE_META[c.phase];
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
          <Badge tone={phase.tone}>{phase.label}</Badge>
          <Badge>{CHALLENGE_TYPE_META[c.type].label}</Badge>
          {c.community && <Badge tone="pitch">{c.community.name}</Badge>}
        </div>
        <h3 className="text-[16px] font-bold leading-snug text-ink group-hover:underline">{c.title}</h3>
        <div className="mt-auto flex items-center gap-4 pt-4 text-[12px] font-semibold text-ink-3">
          <span className="flex items-center gap-1">
            <Clock className="size-3.5" />
            {deadlineLabel(c)}
          </span>
          <span className="flex items-center gap-1">
            <Users className="size-3.5" />
            {c.entryCount}
          </span>
          {c.prizePoints > 0 && (
            <span className="flex items-center gap-1">
              <Trophy className="size-3.5 text-gold" />
              {c.prizePoints} pts
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
