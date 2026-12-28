'use client';

import { MAX_LEAGUE_NAME, type PredictionLeagueDto, type UserSummaryDto } from '@sceneai/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useT } from '@/i18n/provider';
import { api } from '@/lib/api';
import { useMe } from '@/lib/hooks';
import { Confirm } from './friend-fan';
import { Button, IconButton } from './ui/button';
import { Field, Input, Switch } from './ui/form';
import { Dialog } from './ui/overlay';
import { Avatar } from './ui/primitives';
import { errorMessage, useToast } from './ui/toast';

type Ask = { what: 'leave' } | { what: 'delete' } | { what: 'member'; user: UserSummaryDto };

/** What a member can decide for themselves, and what whoever runs the league looks after. */
export function LeagueSettings({ league, open, onOpenChange }: { league: PredictionLeagueDto; open: boolean; onOpenChange: (o: boolean) => void }) {
  const words = useT();
  const t = words.predictions;
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe().data?.id;
  const path = `/predictions/leagues/${league.id}`;
  const [name, setName] = useState(league.name);
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    if (open) setName(league.name);
  }, [open, league.name]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['predictions'] });
  const failed = (e: unknown) => toast({ tone: 'error', title: t.failed, description: errorMessage(e) });
  const rename = useMutation({
    mutationFn: () => api(path, { method: 'PATCH', body: { name: name.trim() } }),
    onSuccess: () => {
      toast({ tone: 'success', title: t.renamed });
      void refresh();
    },
    onError: failed,
  });
  const relink = useMutation({
    mutationFn: () => api(`${path}/link`, { method: 'POST' }),
    onSuccess: () => {
      toast({ tone: 'success', title: t.newLinkMade });
      void refresh();
    },
    onError: failed,
  });
  const teasing = useMutation({ mutationFn: (on: boolean) => api(`${path}/teasing`, { method: 'PUT', body: { teasing: on } }), onSuccess: refresh, onError: failed });
  const act = useMutation({
    mutationFn: (a: Ask) => (a.what === 'leave' ? api(`${path}/leave`, { method: 'POST' }) : a.what === 'delete' ? api(path, { method: 'DELETE' }) : api(`${path}/members/${a.user.id}`, { method: 'DELETE' })),
    onSuccess: async (_r, a) => {
      setAsk(null);
      if (a.what === 'member') return refresh();
      onOpenChange(false);
      toast({ tone: 'success', title: a.what === 'leave' ? t.left : t.deleted });
      router.push('/predictions');
      await refresh();
    },
    onError: (e) => {
      setAsk(null);
      failed(e);
    },
  });
  const others = league.table.filter((r) => r.user.id !== me);
  const [title, body, yes] = !ask ? ['', '', ''] : ask.what === 'leave' ? [t.leaveTitle, league.owner && others.length ? t.leaveOwner : t.leaveBody, t.leave] : ask.what === 'delete' ? [t.deleteTitle, t.deleteBody, t.remove] : [t.removeTitle(ask.user.displayName), t.removeBody, t.removeMember(ask.user.displayName)];
  return (
    <>
      <Dialog open={open && !ask} onOpenChange={onOpenChange} title={t.manage}>
        <div className="space-y-5 pb-5 pt-1">
          <Switch label={t.teasing} description={t.teasingBody} checked={teasing.isPending ? teasing.variables : league.teasing} disabled={teasing.isPending} onCheckedChange={(on) => teasing.mutate(on)} />
          {league.owner && (
            <>
              <form
                className="border-t border-line pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  rename.mutate();
                }}
              >
                <Field label={t.name} htmlFor="league-rename">
                  <div className="flex gap-2">
                    <Input id="league-rename" value={name} maxLength={MAX_LEAGUE_NAME} onChange={(e) => setName(e.target.value)} autoComplete="off" />
                    <Button type="submit" variant="secondary" loading={rename.isPending} disabled={name.trim().length < 2 || name.trim() === league.name}>
                      {words.common.save}
                    </Button>
                  </div>
                </Field>
              </form>
              <div className="border-t border-line pt-4">
                <Button variant="secondary" size="sm" icon={<Link2 className="size-4" aria-hidden />} loading={relink.isPending} onClick={() => relink.mutate()}>
                  {t.newLink}
                </Button>
                <p className="mt-1.5 text-[12.5px] text-ink-3">{t.newLinkBody}</p>
              </div>
              {others.length > 0 && (
                <div className="border-t border-line pt-4">
                  <h3 className="mb-2 text-[13px] font-semibold text-ink-2">{t.membersTitle}</h3>
                  <ul className="space-y-1">
                    {others.map((r) => (
                      <li key={r.user.id} className="flex items-center gap-2.5">
                        <Avatar src={r.user.avatarUrl} name={r.user.displayName} size={30} />
                        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{r.user.displayName}</span>
                        <IconButton label={t.removeMember(r.user.displayName)} size="sm" onClick={() => setAsk({ what: 'member', user: r.user })}>
                          <X className="size-4" />
                        </IconButton>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button variant="ghost" size="sm" className="text-danger" onClick={() => setAsk({ what: 'leave' })}>
              {t.leave}
            </Button>
            {league.owner && (
              <Button variant="ghost" size="sm" className="text-danger" onClick={() => setAsk({ what: 'delete' })}>
                {t.remove}
              </Button>
            )}
          </div>
        </div>
      </Dialog>
      <Confirm open={!!ask} onClose={() => setAsk(null)} title={title!} body={body!} keep={ask?.what === 'delete' ? t.stay : words.common.cancel} yes={yes!} pending={act.isPending} onYes={() => ask && act.mutate(ask)} />
    </>
  );
}
