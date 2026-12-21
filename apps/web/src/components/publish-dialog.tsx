'use client';

import type { CommunityDto, PostDto } from '@rivalry/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from './ui/button';
import { Field, Select, Textarea } from './ui/form';
import { Dialog } from './ui/overlay';
import { errorMessage, useToast } from './ui/toast';

/**
 * Publishes a saved creation to the feed. `ensureProject` lets callers save
 * (or re-save) the project first and return its id.
 */
export function PublishDialog({
  open,
  onOpenChange,
  ensureProject,
  defaultBody,
  language,
  fixtureId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ensureProject: () => Promise<string>;
  defaultBody: string;
  language: 'en' | 'am';
  fixtureId?: string | null;
}) {
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const [body, setBody] = useState(defaultBody);
  const [communityId, setCommunityId] = useState('');
  useEffect(() => {
    if (open) setBody(defaultBody);
  }, [open, defaultBody]);
  const communities = useQuery({ queryKey: ['communities', 'mine'], queryFn: () => api<CommunityDto[]>('/communities?mine=true'), enabled: open });
  const m = useMutation({
    mutationFn: async () => {
      const projectId = await ensureProject();
      return api<PostDto>('/posts', { method: 'POST', body: { body, projectId, communityId: communityId || null, fixtureId: fixtureId ?? null, language } });
    },
    onSuccess: (post) => {
      qc.invalidateQueries({ queryKey: ['feed'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      onOpenChange(false);
      toast({ tone: 'success', title: 'Posted! +10 points', description: 'Your rivals have been notified (emotionally).', action: { label: 'View', onClick: () => router.push(`/p/${post.id}`) } });
    },
    onError: (e) => toast({ tone: 'error', title: 'Not published', description: errorMessage(e) }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Publish to Rivalry"
      description="Shows up in feeds of fans who follow you, your communities and your rivals."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="accent" loading={m.isPending} onClick={() => m.mutate()}>
            Publish
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-4">
        <Field label="Caption" htmlFor="publish-body" hint={`${body.length}/1000`}>
          <Textarea id="publish-body" lang={language} className={language === 'am' ? 'am' : ''} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} placeholder="Add a caption (optional)" />
        </Field>
        <Field label="Post in a community" htmlFor="publish-community" optional hint={communities.data && !communities.data.length ? 'Join a community to post there too.' : undefined}>
          <Select id="publish-community" value={communityId} onChange={(e) => setCommunityId(e.target.value)}>
            <option value="">Public feed only</option>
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
