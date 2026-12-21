'use client';

import type { CommunityDto } from '@rivalry/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lock, Users } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { ClubCrest } from './club';
import { Button } from './ui/button';
import { errorMessage, useToast } from './ui/toast';

export function JoinButton({ c, size = 'sm' }: { c: CommunityDto; size?: 'sm' | 'md' }) {
  const toast = useToast();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => api<CommunityDto>(`/communities/${c.slug}/${c.isMember ? 'leave' : 'join'}`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['communities'] });
      qc.invalidateQueries({ queryKey: ['community', c.slug] });
      toast({ tone: 'success', title: c.isMember ? `Left ${c.name}` : `Welcome to ${c.name}` });
    },
    onError: (e) => toast({ tone: 'error', title: 'That didn’t work', description: errorMessage(e) }),
  });
  if (c.myRole === 'OWNER') return <span className="rounded-full bg-chalk px-3 py-1.5 text-[12px] font-bold text-ink-2">Owner</span>;
  return (
    <Button size={size} variant={c.isMember ? 'secondary' : 'primary'} loading={m.isPending} onClick={(e) => { e.preventDefault(); m.mutate(); }}>
      {c.isMember ? 'Joined' : 'Join'}
    </Button>
  );
}

export function CommunityCard({ c }: { c: CommunityDto }) {
  return (
    <Link href={`/c/${c.slug}`} className="group flex flex-col overflow-hidden rounded-[var(--radius-card)] bg-paper ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]">
      <div className="relative h-20" style={{ background: c.club ? `linear-gradient(120deg, ${c.club.primaryColor}, ${c.club.secondaryColor})` : c.coverColor }}>
        <div className="pitch-lines absolute inset-0 opacity-50" />
        <div className="absolute -bottom-6 left-4">{c.club ? <ClubCrest club={c.club} size={48} /> : <span className="grid size-12 place-items-center rounded-full bg-ink text-lime ring-4 ring-paper"><Users className="size-5" /></span>}</div>
      </div>
      <div className="flex flex-1 flex-col p-4 pt-8">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[16px] font-bold leading-snug text-ink group-hover:underline">{c.name}</h3>
          {c.visibility === 'private' && <Lock className="size-4 shrink-0 text-ink-3" aria-label="Private" />}
        </div>
        <p className="mt-1 line-clamp-2 text-[13px] text-ink-3">{c.description}</p>
        <div className="mt-auto flex items-center justify-between pt-4">
          <span className="text-[12.5px] font-semibold text-ink-3">
            {c.memberCount.toLocaleString()} members · {c.postCount} posts
          </span>
          <JoinButton c={c} />
        </div>
      </div>
    </Link>
  );
}
