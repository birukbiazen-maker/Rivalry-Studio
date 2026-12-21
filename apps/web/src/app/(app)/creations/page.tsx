'use client';

import { type Paginated, type ProjectDto, timeAgo } from '@rivalry/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Clapperboard, Download, FileText, ImageIcon, MoreHorizontal, Pencil, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ClapperArt } from '@/components/illustrations';
import { MemePreview } from '@/components/meme-preview';
import { PublishDialog } from '@/components/publish-dialog';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Dialog, Menu } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, download } from '@/lib/api';
import { cn } from '@/lib/cn';

type Kind = 'ALL' | 'MEME' | 'VIDEO' | 'TEXT';
const STATUS: Record<ProjectDto['status'], { label: string; tone: 'neutral' | 'lime' | 'gold' | 'danger' | 'sky' }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  GENERATING: { label: 'Writing…', tone: 'gold' },
  READY: { label: 'Ready', tone: 'sky' },
  RENDERING: { label: 'Rendering…', tone: 'gold' },
  RENDERED: { label: 'Rendered', tone: 'lime' },
  FAILED: { label: 'Needs attention', tone: 'danger' },
};

function href(p: ProjectDto) {
  return p.kind === 'VIDEO' ? `/studio/video/${p.id}` : p.kind === 'MEME' ? `/studio/meme?project=${p.id}` : null;
}

function Thumb({ p }: { p: ProjectDto }) {
  if (p.thumbnail) {
    return (
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.thumbnail.url} alt="" className={cn('w-full object-cover', p.kind === 'VIDEO' ? 'aspect-[4/5]' : 'aspect-square')} loading="lazy" />
        {p.kind === 'VIDEO' && <Clapperboard className="absolute bottom-2 right-2 size-6 rounded-md bg-ink/70 p-1 text-chalk" />}
      </div>
    );
  }
  if (p.meme) return <MemePreview spec={p.meme} className="aspect-square w-full" />;
  if (p.kind === 'VIDEO')
    return (
      <div className="pitch-lines grid aspect-[4/5] place-items-center bg-pitch">
        <Clapperboard className="size-8 text-lime" />
      </div>
    );
  return (
    <div className="flex aspect-square flex-col justify-between bg-ink p-4 text-chalk">
      <FileText className="size-5 text-lime" />
      <p lang={p.language} className={cn('line-clamp-6 text-[14px] font-semibold leading-snug', p.language === 'am' && 'am')}>
        {p.body}
      </p>
    </div>
  );
}

export default function Creations() {
  const [kind, setKind] = useState<Kind>('ALL');
  const [viewing, setViewing] = useState<ProjectDto | null>(null);
  const [publishing, setPublishing] = useState<ProjectDto | null>(null);
  const [deleting, setDeleting] = useState<ProjectDto | null>(null);
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const q = useInfiniteQuery({
    queryKey: ['projects', kind],
    queryFn: ({ pageParam }) => api<Paginated<ProjectDto>>(`/studio/projects?${kind !== 'ALL' ? `kind=${kind}&` : ''}${pageParam ? `cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => l.nextCursor ?? undefined,
  });
  const del = useMutation({
    mutationFn: (id: string) => api(`/studio/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleting(null);
      qc.invalidateQueries({ queryKey: ['projects'] });
      toast({ tone: 'success', title: 'Deleted' });
    },
    onError: (e) => toast({ tone: 'error', title: 'Could not delete', description: errorMessage(e) }),
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  const exportProject = (p: ProjectDto) =>
    download(`/studio/projects/${p.id}/export`, `rivalry-${p.id}.${p.kind === 'VIDEO' ? 'mp4' : p.kind === 'TEXT' ? 'txt' : 'png'}`).catch((e) => toast({ tone: 'error', title: 'Download failed', description: errorMessage(e) }));

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow text-pitch">Library</div>
          <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">My creations</h1>
        </div>
        <Segmented
          ariaLabel="Filter"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'MEME', label: 'Memes' },
            { value: 'VIDEO', label: 'Videos' },
            { value: 'TEXT', label: 'Text' },
          ]}
        />
      </div>
      {q.isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/5] rounded-[var(--radius-card)]" />
          ))}
        </div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          art={<ClapperArt />}
          title={kind === 'VIDEO' ? 'No videos yet' : kind === 'MEME' ? 'No memes yet' : 'Nothing saved yet'}
          body="Everything you save in the Studio lands here — drafts, finished memes and rendered videos."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink href="/studio" variant="accent">
                Open the Studio
              </ButtonLink>
              <ButtonLink href="/studio/video/new" variant="secondary">
                Make a video
              </ButtonLink>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((p) => {
              const link = href(p);
              const st = STATUS[p.status];
              return (
                <Card key={p.id} className="group overflow-hidden">
                  <button type="button" className="block w-full text-left" onClick={() => (link ? router.push(link) : setViewing(p))} aria-label={`Open ${p.title}`}>
                    <Thumb p={p} />
                  </button>
                  <div className="flex items-start gap-2 p-3">
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate text-[14px] font-bold text-ink', p.language === 'am' && 'am')}>{p.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {p.publishedPostId && <Badge tone="pitch">Posted</Badge>}
                        <span className="text-[11.5px] text-ink-4">{timeAgo(p.updatedAt)}</span>
                      </div>
                    </div>
                    <Menu
                      trigger={
                        <IconButton label="Creation options" size="sm">
                          <MoreHorizontal className="size-4" />
                        </IconButton>
                      }
                      items={[
                        ...(link ? [{ label: 'Edit', icon: <Pencil className="size-4" />, onSelect: () => router.push(link) }] : [{ label: 'View', icon: <ImageIcon className="size-4" />, onSelect: () => setViewing(p) }]),
                        { label: 'Download', icon: <Download className="size-4" />, onSelect: () => exportProject(p), disabled: p.kind === 'VIDEO' && !p.output },
                        { label: p.publishedPostId ? 'View post' : 'Publish', icon: <Send className="size-4" />, onSelect: () => (p.publishedPostId ? router.push(`/p/${p.publishedPostId}`) : setPublishing(p)), disabled: p.kind === 'VIDEO' && p.status !== 'RENDERED' },
                        { label: 'Delete', icon: <Trash2 className="size-4" />, onSelect: () => setDeleting(p), danger: true },
                      ]}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
          {q.hasNextPage && (
            <Button variant="secondary" className="mx-auto mt-6 flex" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
              Load more
            </Button>
          )}
        </>
      )}

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)} title={viewing?.title ?? ''} footer={viewing && <Button onClick={() => navigator.clipboard.writeText(viewing.body ?? '').then(() => toast({ tone: 'success', title: 'Copied' }))}>Copy text</Button>}>
        <p lang={viewing?.language} className={cn('whitespace-pre-line pb-4 text-[16px] leading-relaxed text-ink', viewing?.language === 'am' && 'am')}>
          {viewing?.body}
        </p>
      </Dialog>
      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        size="sm"
        title="Delete this creation?"
        description="It’s removed from your library. Posts already published stay up until you delete them."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.id)}>
              Delete
            </Button>
          </>
        }
      />
      {publishing && <PublishDialog open onOpenChange={(o) => !o && setPublishing(null)} ensureProject={async () => publishing.id} defaultBody={publishing.kind === 'TEXT' ? (publishing.body ?? '') : ''} language={publishing.language} fixtureId={publishing.fixtureId} />}
    </div>
  );
}
