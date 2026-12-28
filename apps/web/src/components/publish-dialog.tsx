'use client';

import type { CommunityDto, PostDto, PostRefDto, UserSummaryDto, VideoLanguage } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { inLanguage } from '@/lib/language';
import { FriendPicker } from './friend-picker';
import { Button } from './ui/button';
import { Checkbox, Field, Select, Textarea } from './ui/form';
import { Dialog } from './ui/overlay';
import { errorMessage, useToast } from './ui/toast';
import { useT } from '@/i18n/provider';

/**
 * Publishes a saved creation to the feed. `ensureProject` lets callers save
 * (or re-save) the project first and return its id. A creation made to answer a post
 * (`replyTo`) is posted as its answer, one about a friend (`about`) goes to them; any other can be
 * for a friend.
 */
export function PublishDialog({
  open,
  onOpenChange,
  ensureProject,
  defaultBody,
  language,
  fixtureId,
  replyTo,
  about,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ensureProject: () => Promise<string>;
  defaultBody: string;
  language: VideoLanguage;
  fixtureId?: string | null;
  replyTo?: PostRefDto | null;
  /** The friend it is about, who came last in a prediction league: it goes to them. */
  about?: UserSummaryDto | null;
}) {
  const toast = useToast();
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const [body, setBody] = useState(defaultBody);
  const [communityId, setCommunityId] = useState('');
  const [asReply, setAsReply] = useState(true);
  const [friend, setFriend] = useState<UserSummaryDto | null>(null);
  const answered = asReply ? (replyTo ?? null) : null;
  useEffect(() => {
    if (open) setBody(defaultBody);
  }, [open, defaultBody]);
  const communities = useQuery({ queryKey: ['communities', 'mine'], queryFn: () => api<CommunityDto[]>('/communities?mine=true'), enabled: open });
  const m = useMutation({
    mutationFn: async () => {
      const projectId = await ensureProject();
      return api<PostDto>('/posts', { method: 'POST', body: { body, projectId, communityId: communityId || null, fixtureId: fixtureId ?? null, language, asReply, sendToId: answered || about ? null : (friend?.id ?? null) } });
    },
    onSuccess: (post) => {
      qc.invalidateQueries({ queryKey: ['feed'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['turns'] });
      if (post.replyTo) qc.invalidateQueries({ queryKey: ['banter'] });
      onOpenChange(false);
      toast({ tone: 'success', title: t.publish.posted, description: post.replyTo ? t.banter.postedAnswer(post.replyTo.author.displayName) : post.sentTo ? t.banter.postedFor(post.sentTo.displayName) : t.publish.postedBody, action: { label: t.publish.view, onClick: () => router.push(`/p/${post.id}`) } });
    },
    onError: (e) => toast({ tone: 'error', title: t.publish.notPublished, description: errorMessage(e) }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.publish.title}
      description={t.publish.description}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="accent" loading={m.isPending} onClick={() => m.mutate()}>
            {t.common.publish}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-4 pt-2">
        {replyTo && (
          <div className="rounded-2xl bg-lime-50 p-3.5 ring-1 ring-lime">
            <Checkbox checked={asReply} onChange={setAsReply} label={<span className="text-[14px] font-semibold text-ink">{t.banter.postAsAnswer(replyTo.author.displayName, replyTo.title)}</span>} />
            <p className="mt-1 pl-8 text-[12.5px] text-ink-3">{t.banter.postAsAnswerHint}</p>
          </div>
        )}
        <Field label={t.publish.caption} htmlFor="publish-body" hint={`${body.length}/1000`}>
          <Textarea id="publish-body" {...inLanguage(language)} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} placeholder={t.publish.captionPlaceholder} />
        </Field>
        {about && (
          <div className="rounded-2xl bg-lime-50 p-3.5 ring-1 ring-lime">
            <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{t.predictions.goesTo(about.displayName)}</p>
            <p className="mt-1 text-[12.5px] text-ink-3">{t.predictions.goesToBody}</p>
          </div>
        )}
        {!answered && !about && <FriendPicker value={friend} onChange={setFriend} />}
        <Field label={t.publish.inCommunity} htmlFor="publish-community" optional hint={communities.data && !communities.data.length ? t.publish.joinToPost : undefined}>
          <Select id="publish-community" value={communityId} onChange={(e) => setCommunityId(e.target.value)}>
            <option value="">{t.publish.publicOnly}</option>
            {(communities.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}
