'use client';

import type { UserSummaryDto } from '@sceneai/shared';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { Input } from './ui/form';
import { Avatar } from './ui/primitives';

/** Chooses the follower a post is for (or nobody). */
export function FriendPicker({ value, onChange }: { value: UserSummaryDto | null; onChange: (v: UserSummaryDto | null) => void }) {
  const t = useT();
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term]);
  const all = useQuery({ queryKey: ['my-followers', ''], queryFn: () => api<UserSummaryDto[]>('/me/followers') });
  const found = useQuery({ queryKey: ['my-followers', q], queryFn: () => api<UserSummaryDto[]>(`/me/followers?q=${encodeURIComponent(q)}`), placeholderData: (v) => v });
  if (!all.data) return null;
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-[13px] font-semibold text-ink-2">{t.banter.whoFor}</legend>
      {!all.data.length ? (
        <p className="text-[12.5px] text-ink-3">{t.banter.noFollowers}</p>
      ) : value ? (
        <div className="flex items-center gap-3 rounded-2xl bg-lime-50 py-2 pl-3 pr-2 ring-1 ring-lime">
          <Avatar src={value.avatarUrl} name={value.displayName} size={32} />
          <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-ink">{t.banter.chosen(value.displayName)}</span>
          <button type="button" aria-label={t.banter.clear(value.displayName)} onClick={() => onChange(null)} className="grid size-9 place-items-center rounded-full text-ink-3 hover:bg-ink/5 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <>
          {/* A handful can be picked from as they are. */}
          {all.data.length > 5 && <Input type="search" aria-label={t.banter.findFriend} placeholder={t.banter.findFriend} value={term} maxLength={40} onChange={(e) => setTerm(e.target.value)} />}
          <ul className="-mx-6 flex gap-2 overflow-x-auto px-6 py-1">
            {(found.data ?? all.data).map((u) => (
              <li key={u.id} className="shrink-0">
                <button type="button" onClick={() => onChange(u)} className="flex items-center gap-2 rounded-full bg-chalk py-1.5 pl-1.5 pr-3.5 text-[13.5px] font-semibold text-ink ring-1 ring-line hover:bg-chalk-2">
                  <Avatar src={u.avatarUrl} name={u.displayName} size={26} />
                  <span aria-hidden className="max-w-36 truncate">{u.displayName}</span>
                </button>
              </li>
            ))}
          </ul>
          {found.data && !found.data.length && <p className="text-[12.5px] text-ink-3">{t.banter.noneFound}</p>}
        </>
      )}
      {!!all.data.length && <p className="text-[12.5px] text-ink-3">{t.banter.whoForHint}</p>}
    </fieldset>
  );
}
