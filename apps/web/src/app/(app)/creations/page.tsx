'use client';

import { editorPath, type Paginated, type ProjectDto } from '@sceneai/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChartColumn, Clapperboard, Download, FileText, ImageIcon, MoreHorizontal, Pencil, Send, Share2, Trash2 } from 'lucide-react';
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
import { inLanguage } from '@/lib/language';
import { cn } from '@/lib/cn';
import { creationFile, ShareFileButton, useCanShareFile } from '@/components/share-file-button';
import { useFormat, useT } from '@/i18n/provider';

type Kind = 'ALL' | 'MEME' | 'VIDEO' | 'TEXT';
const STATUS_TONE: Record<ProjectDto['status'], 'neutral' | 'lime' | 'gold' | 'danger' | 'sky'> = {
  DRAFT: 'neutral',
  GENERATING: 'gold',
  READY: 'sky',
  RENDERING: 'gold',
  RENDERED: 'lime',
  FAILED: 'danger',
};

function href(p: ProjectDto) {
  return p.kind === 'VIDEO' ? editorPath(p) : p.kind === 'MEME' ? `/studio/meme?project=${p.id}` : null;
}

function Thumb({ p }: { p: ProjectDto }) {
  if (p.thumbnail) {
    return (
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.thumbnail.url} alt="" className="aspect-square w-full object-cover" loading="lazy" />
        {p.kind === 'VIDEO' && <Clapperboard className="absolute bottom-2 right-2 size-6 rounded-md bg-ink/70 p-1 text-chalk" />}
      </div>
    );
  }
  if (p.meme) return <MemePreview spec={p.meme} className="aspect-square w-full" />;
  if (p.kind === 'VIDEO')
    return (
      <div className="pitch-lines grid aspect-square place-items-center bg-pitch">
        <Clapperboard className="size-8 text-lime" />
      </div>
    );
  return (
    <div className="flex aspect-square flex-col justify-between bg-ink p-4 text-chalk">
      <FileText className="size-5 text-lime" />
      <p {...inLanguage(p.language)} className="line-clamp-6 text-[14px] font-semibold leading-snug">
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
  const [sharing, setSharing] = useState<ProjectDto | null>(null);
  const canShareVideo = useCanShareFile('VIDEO');
  const canSharePicture = useCanShareFile('MEME');
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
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
      toast({ tone: 'success', title: t.creations.deleted });
    },
    onError: (e) => toast({ tone: 'error', title: t.creations.couldNotDelete, description: errorMessage(e) }),
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  const exportProject = (p: ProjectDto) =>
    download(`/studio/projects/${p.id}/export`, `sceneai-${p.id}.${p.kind === 'VIDEO' ? 'mp4' : p.kind === 'TEXT' ? 'txt' : 'png'}`).catch((e) => toast({ tone: 'error', title: t.creations.downloadFailed, description: errorMessage(e) }));

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow text-pitch">{t.creations.eyebrow}</div>
          <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{t.creations.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/dashboard" variant="secondary" size="sm" icon={<ChartColumn className="size-4" aria-hidden />}>
            {t.dashboard.open}
          </ButtonLink>
          <Segmented
            ariaLabel={t.creations.filter}
            value={kind}
            onChange={setKind}
            options={[
              { value: 'ALL', label: t.creations.all },
              { value: 'MEME', label: t.creations.memes },
              { value: 'VIDEO', label: t.creations.videos },
              { value: 'TEXT', label: t.creations.text },
            ]}
          />
        </div>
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
          title={kind === 'VIDEO' ? t.creations.noVideos : kind === 'MEME' ? t.creations.noMemes : t.creations.nothing}
          body={t.creations.emptyBody}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink href="/studio" variant="accent">
                {t.creations.openStudio}
              </ButtonLink>
              <ButtonLink href="/studio/video/new" variant="secondary">
                {t.creations.makeVideo}
              </ButtonLink>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((p) => {
              const link = href(p);
              return (
                <Card key={p.id} className="group overflow-hidden">
                  <button type="button" className="block w-full text-left" onClick={() => (link ? router.push(link) : setViewing(p))} aria-label={t.creations.open(p.title)}>
                    <Thumb p={p} />
                  </button>
                  <div className="flex items-start gap-2 p-3">
                    <div className="min-w-0 flex-1">
                      <div {...inLanguage(p.language)} className="truncate text-[14px] font-bold text-ink">{p.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={STATUS_TONE[p.status]}>{t.creations.status[p.status]}</Badge>
                        {p.publishedPostId && <Badge tone="pitch">{t.creations.posted}</Badge>}
                        <span className="text-[11.5px] text-ink-4">{fmt.timeAgo(p.updatedAt)}</span>
                      </div>
                    </div>
                    <Menu
                      trigger={
                        <IconButton label={t.creations.options} size="sm">
                          <MoreHorizontal className="size-4" />
                        </IconButton>
                      }
                      items={[
                        ...(link ? [{ label: t.common.edit, icon: <Pencil className="size-4" />, onSelect: () => router.push(link) }] : [{ label: t.creations.view, icon: <ImageIcon className="size-4" />, onSelect: () => setViewing(p) }]),
                        ...((p.kind === 'VIDEO' ? canShareVideo && p.output : p.kind === 'MEME' && canSharePicture) ? [{ label: t.common.share, icon: <Share2 className="size-4" />, onSelect: () => setSharing(p) }] : []),
                        { label: t.common.download, icon: <Download className="size-4" />, onSelect: () => exportProject(p), disabled: p.kind === 'VIDEO' && !p.output },
                        { label: p.publishedPostId ? t.creations.viewPost : t.common.publish, icon: <Send className="size-4" />, onSelect: () => (p.publishedPostId ? router.push(`/p/${p.publishedPostId}`) : setPublishing(p)), disabled: p.kind === 'VIDEO' && p.status !== 'RENDERED' },
                        { label: t.common.delete, icon: <Trash2 className="size-4" />, onSelect: () => setDeleting(p), danger: true },
                      ]}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
          {q.hasNextPage && (
            <Button variant="secondary" className="mx-auto mt-6 flex" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
              {t.common.loadMore}
            </Button>
          )}
        </>
      )}

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)} title={viewing?.title ?? ''} footer={viewing && <Button onClick={() => navigator.clipboard.writeText(viewing.body ?? '').then(() => toast({ tone: 'success', title: t.creations.copied }))}>{t.creations.copyText}</Button>}>
        <p {...inLanguage(viewing?.language)} className="whitespace-pre-line pb-4 text-[16px] leading-relaxed text-ink">
          {viewing?.body}
        </p>
      </Dialog>
      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        size="sm"
        title={t.creations.deleteTitle}
        description={t.creations.deleteBody}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              {t.creations.keep}
            </Button>
            <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.id)}>
              {t.common.delete}
            </Button>
          </>
        }
      />
      {publishing && <PublishDialog open onOpenChange={(o) => !o && setPublishing(null)} ensureProject={async () => publishing.id} defaultBody={publishing.kind === 'TEXT' ? (publishing.body ?? '') : ''} language={publishing.language} fixtureId={publishing.fixtureId} replyTo={publishing.replyTo} about={publishing.about} />}
      <Dialog open={!!sharing} onOpenChange={(o) => !o && setSharing(null)} size="sm" title={t.common.share} description={sharing?.title}>
        {sharing && <ShareFileButton load={creationFile(sharing.id)} name={sharing.id} kind={sharing.kind} title={sharing.title} size="lg" variant="primary" className="mb-4 w-full" />}
      </Dialog>
    </div>
  );
}
