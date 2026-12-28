'use client';

import type { ShootoutListItemDto } from '@sceneai/shared';
import { ChevronRight, Goal } from 'lucide-react';
import Link from 'next/link';
import { Avatar } from '@/components/ui/primitives';
import { useFormat, useT } from '@/i18n/provider';
import { cn } from '@/lib/cn';

/** Whether it is waiting for this fan rather than for the other one. */
export const isMyMove = (s: ShootoutListItemDto) => !!s.move && s.move !== 'wait';

/** One of the fan's shootouts: against whom, and whose turn it is or how it ended (never before they have watched it). */
export function ShootoutRow({ s }: { s: ShootoutListItemDto }) {
  const t = useT().shootout;
  const fmt = useFormat();
  const name = s.other ? (s.other.user?.displayName ?? s.other.name ?? t.someone) : null;
  const mine = isMyMove(s);
  const status = s.score ? t.status[s.score.result](s.score.mine, s.score.theirs) : s.move ? (s.status === 'open' && s.me === 'challenger' && !s.other ? t.notSentYet : t.status[s.move]) : '';
  return (
    <Link href={`/shootout/${s.token}`} className={cn('flex h-full items-center gap-3 rounded-2xl bg-paper p-4 ring-1 transition hover:ring-ink', mine ? 'ring-2 ring-lime-600' : 'ring-line')}>
      {s.other?.user ? (
        <Avatar src={s.other.user.avatarUrl} name={s.other.user.displayName} size={44} ring={s.other.user.favoriteClub?.primaryColor} />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-pitch text-chalk">
          <Goal className="size-5" aria-hidden />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-bold text-ink">{name ? t.against(name) : t.title}</span>
        <span className={cn('block text-[13.5px]', mine ? 'font-bold text-ink' : 'text-ink-3')}>{status}</span>
        <span className="block text-[12px] text-ink-3">{fmt.timeAgo(s.updatedAt)}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-4" aria-hidden />
    </Link>
  );
}
