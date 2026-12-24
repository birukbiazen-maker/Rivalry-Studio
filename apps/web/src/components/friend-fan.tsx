'use client';

import { type FanInviteDto, type FanPartDto, lookBrand, type MyFan, simFrameSvg, simPartAt, simPlaylist, talkMs, talkTrack, type VideoFriendDto, type VideoProjectDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Send, Swords, UserRoundPlus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { clubColour, FanPortrait, Moving } from '@/components/my-fan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card } from '@/components/ui/primitives';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useFormat, useT } from '@/i18n/provider';
import { api } from '@/lib/api';

/** The creator's fan and the guest's (or a made-up rival) in the video's own first conversation, or on the sofa together when there is none. */
export function DuelPreview({ invite, friend, className }: { invite: Pick<FanInviteDto, 'token' | 'club' | 'rivalClub' | 'fan' | 'talk' | 'language'>; friend: MyFan | null; className?: string }) {
  const t = useT().friendFan;
  const { token, club, rivalClub, fan, talk, language } = invite;
  const brand = useMemo(() => lookBrand(club, rivalClub, language), [club, rivalClub, language]);
  const seconds = talk ? Math.max(5, talkMs(talk.lines) / 1000) : 7;
  const parts = useMemo(
    () => simPlaylist({ moment: talk?.place ?? 'sofa_scream', beat: 0 }, seconds * 1000, null, talk ? talkTrack({ lines: talk.lines, durationMs: seconds * 1000, bubbles: true }) : null),
    [talk, seconds],
  );
  const draw = useCallback(
    (time: number, W: number, H: number) => {
      const part = simPartAt(parts, time);
      return simFrameSvg(part.scene, part.t, W, H, brand, token, { badge: false, fan, friend });
    },
    [parts, brand, token, fan, friend],
  );
  return <Moving label={t.preview} draw={draw} seconds={seconds} still={1} testId="duel-preview" buttonAt="top-3" className={className} />;
}

/** The invitation's link, with the phone's share sheet where there is one, and a copy button. */
export function InviteLink({ token }: { token: string }) {
  const words = useT();
  const t = words.friendFan;
  const toast = useToast();
  const url = `${window.location.origin}/invite/${token}`;
  const [canSend, setCanSend] = useState(false);
  useEffect(() => setCanSend(typeof navigator.share === 'function'), []);
  const run = async (how: () => Promise<void>, done?: string) => {
    try {
      await how();
      if (done) toast({ tone: 'success', title: done, description: words.post.linkCopiedBody });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast({ tone: 'error', title: t.notSent, description: errorMessage(e) });
    }
  };
  return (
    <div className="space-y-2">
      <Input readOnly aria-label={t.link} value={url} onFocus={(e) => e.target.select()} className="text-[13px]" />
      <div className="flex flex-wrap gap-2">
        {canSend && (
          <Button size="sm" variant="accent" icon={<Send className="size-4" aria-hidden />} onClick={() => void run(() => navigator.share({ title: 'SceneAi', text: t.sendText, url }))}>
            {t.send}
          </Button>
        )}
        <Button size="sm" variant={canSend ? 'secondary' : 'accent'} icon={<Copy className="size-4" aria-hidden />} onClick={() => void run(() => navigator.clipboard.writeText(url), words.common.linkCopied)}>
          {words.common.copyLink}
        </Button>
      </div>
    </div>
  );
}

/** Asks before something that can't be undone by a tap. */
export function Confirm({ open, onClose, title, body, keep, yes, pending, onYes }: { open: boolean; onClose: () => void; title: string; body: string; keep: string; yes: string; pending: boolean; onYes: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      size="sm"
      title={title}
      description={body}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {keep}
          </Button>
          <Button variant="danger" loading={pending} onClick={onYes}>
            {yes}
          </Button>
        </>
      }
    />
  );
}

/** Video settings: invite a friend to play the rival, see who said yes, or take them out. */
export function FriendSettings({ project }: { project: VideoProjectDto }) {
  const t = useT().friendFan;
  const fmt = useFormat();
  const toast = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const path = `/video/projects/${project.id}/friend`;
  const { friend } = project;
  const refresh = () => qc.invalidateQueries({ queryKey: ['video', project.id] });
  const invite = useMutation({
    mutationFn: () => api<VideoFriendDto>(path, { method: 'POST' }),
    onSuccess: (d) => {
      qc.setQueryData<VideoProjectDto>(['video', project.id], (p) => p && { ...p, friend: d });
    },
    onError: (e) => {
      toast({ tone: 'error', title: t.inviteFailed, description: errorMessage(e) });
      void refresh();
    },
  });
  const end = useMutation({
    mutationFn: () => api(path, { method: 'DELETE' }),
    onSuccess: async () => {
      toast({ tone: 'success', title: friend?.status === 'accepted' ? t.takenOut : t.withdrawn });
      setAsking(false);
      await refresh();
    },
    onError: (e) => toast({ tone: 'error', title: t.failed, description: errorMessage(e) }),
  });
  const name = friend?.friend?.displayName ?? '';
  return (
    <section className="space-y-3 border-t border-line pt-4" aria-labelledby="friend-title">
      <h3 id="friend-title" className="flex items-center gap-2 text-[14px] font-bold text-ink">
        <Swords className="size-4" aria-hidden /> {t.title}
      </h3>
      {friend?.status === 'accepted' ? (
        <div className="flex items-start gap-3">
          {friend.fan && <FanPortrait fan={friend.fan} club={clubColour(project.rivalClub)} className="size-14 rounded-xl" />}
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-ink">
              <Link href={`/u/${friend.friend?.username}`} className="hover:underline">
                {t.playing(name)}
              </Link>
            </p>
            <p className="text-[12.5px] text-ink-3">{t.playingHint}</p>
            <Button size="sm" variant="ghost" className="-ml-3 mt-1 text-danger" onClick={() => setAsking(true)}>
              {t.takeOut}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[12.5px] text-ink-3">{t.hint}</p>
          {friend ? (
            <>
              <InviteLink token={friend.token} />
              <p className="text-[12.5px] text-ink-3">{t.linkHint(fmt.dayLabel(friend.expiresAt))}</p>
              <Button size="sm" variant="ghost" className="-ml-3 text-danger" loading={end.isPending} onClick={() => end.mutate()}>
                {t.withdraw}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="secondary" icon={<UserRoundPlus className="size-4" aria-hidden />} loading={invite.isPending} onClick={() => invite.mutate()}>
              {t.invite}
            </Button>
          )}
        </>
      )}
      <Confirm open={asking} onClose={() => setAsking(false)} title={t.takeOutTitle(name)} body={t.takeOutBody} keep={t.keep} yes={t.takeOut} pending={end.isPending} onYes={() => end.mutate()} />
    </section>
  );
}

/** Takes the signed-in person's fan out of a friend's video, after asking. */
export function useLeave(onLeft?: () => void) {
  const t = useT().friendFan;
  const toast = useToast();
  const qc = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const leave = useMutation({
    mutationFn: (which: string) => api(`/fan-invites/${which}/leave`, { method: 'POST' }),
    onSuccess: () => {
      setToken(null);
      toast({ tone: 'success', title: t.left });
      void qc.invalidateQueries({ queryKey: ['fan-parts'] });
      onLeft?.();
    },
    onError: (e) => toast({ tone: 'error', title: t.failed, description: errorMessage(e) }),
  });
  const dialog = <Confirm open={token !== null} onClose={() => setToken(null)} title={t.leaveTitle} body={t.leaveBody} keep={t.stay} yes={t.leave} pending={leave.isPending} onYes={() => token && leave.mutate(token)} />;
  return { ask: setToken, dialog };
}

/** My fan: the friends' videos it is in, each with the way out. Nothing when there are none. */
export function FanParts() {
  const t = useT().friendFan;
  const q = useQuery({ queryKey: ['fan-parts'], queryFn: () => api<FanPartDto[]>('/me/fan/parts') });
  const { ask, dialog } = useLeave();
  return (
    <>
      {!!q.data?.length && (
        <Card className="mt-6 p-5">
          <h2 className="text-[16px] font-bold text-ink">{t.parts}</h2>
          <p className="text-[13px] text-ink-3">{t.partsHint}</p>
          <ul className="mt-3 divide-y divide-line">
            {q.data.map((p) => (
              <li key={p.token} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <Link href={`/invite/${p.token}`} className="block truncate text-[14px] font-bold text-ink hover:underline">
                    {p.title}
                  </Link>
                  <p className="text-[12.5px] text-ink-3">
                    {t.partBy(p.from.displayName)}
                    {p.postId && (
                      <>
                        {' · '}
                        <Link href={`/p/${p.postId}`} className="font-semibold text-ink underline">
                          {t.seePost}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <Button size="sm" variant="ghost" className="text-danger" aria-label={t.leaveNamed(p.title)} onClick={() => ask(p.token)}>
                  {t.leave}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {dialog}
    </>
  );
}
