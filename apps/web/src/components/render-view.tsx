'use client';

import { editorPath, GUEST_KEEP_DAYS, type MashupDto, type RenderJobDto, type VideoProjectDto } from '@sceneai/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Clapperboard, Download, Loader2, Pencil, Send, Share2, X } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { PostKit, recordExport } from '@/components/posting/post-kit';
import { PublishDialog } from '@/components/publish-dialog';
import { ReplyingTo } from '@/components/replying-to';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { useGuest } from '@/components/guest';
import { api, ApiError, newKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';
import { useJob } from '@/lib/use-job';
import { creationFile, ShareFileButton, useCanShareFile } from '@/components/share-file-button';
import { useFormat, useT } from '@/i18n/provider';
import { serverText } from '@/i18n/data';

const STAGES = [{ key: 'queued' }, { key: 'assets' }, { key: 'compose' }, { key: 'publish' }] as const;

/** A render on its way, and the finished video. The same page for a video and for a mashup of the creator's own clips. */
export function RenderView({ mashup = false }: { mashup?: boolean }) {
  const { id, jobId } = useParams<{ id: string; jobId: string }>();
  const editor = editorPath({ id, mashup });
  const path = mashup ? `/mashups/${id}` : `/video/projects/${id}`;
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const me = useMe();
  const { guest, ask } = useGuest();
  const canShare = useCanShareFile('VIDEO');
  const [publishing, setPublishing] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const project = useQuery({ queryKey: [mashup ? 'mashup' : 'video', id], queryFn: () => api<VideoProjectDto | MashupDto>(path) });
  const initial = useQuery({ queryKey: ['job', jobId], queryFn: () => api<RenderJobDto>(`/jobs/${jobId}`) });
  const live = useJob<RenderJobDto>(jobId, () => me.refetch());
  const job = live ?? initial.data;

  const cancel = useMutation({
    mutationFn: () => api<RenderJobDto>(`/jobs/${jobId}/cancel`, { method: 'POST' }),
    onSuccess: () => toast({ tone: 'info', title: t.renderPage.stopping, description: t.renderPage.refundedAuto }),
    onError: (e) => toast({ tone: 'error', title: t.renderPage.couldNotCancel, description: errorMessage(e) }),
  });
  // For the export history. Taking the file never waits for it, or fails with it.
  const taken = useMutation({ mutationFn: () => recordExport(id, jobId, 'file') });
  const retry = useMutation({
    mutationFn: () => api<RenderJobDto>(`${path}/render`, { method: 'POST', idempotencyKey: newKey() }),
    onSuccess: (r) => router.replace(`${editor}/render/${r.id}`),
    onError: (e) => {
      if (guest && e instanceof ApiError && e.code === 'insufficient_credits') return ask('more');
      toast({ tone: 'error', title: t.renderPage.couldNotStart, description: errorMessage(e) });
    },
  });

  if (initial.error) return <ErrorState error={initial.error} onRetry={() => initial.refetch()} />;
  if (!job) return <Skeleton className="mx-auto h-96 max-w-3xl rounded-[28px]" />;

  const stageIdx = Math.max(0, STAGES.findIndex((s) => s.key === job.stage));
  const done = job.status === 'SUCCEEDED';
  const failed = job.status === 'FAILED' || job.status === 'CANCELLED';
  const output = job.output;
  // The video's own shape: the project may have another by now.
  const vertical = !!output?.width && !!output.height && output.height > output.width;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6">
        <div className="eyebrow text-pitch">{done ? t.renderPage.readyToPost : failed ? t.renderPage.stopped : t.renderPage.rendering}</div>
        <h1 className="display mt-1 text-[44px] text-ink sm:text-[56px]">{done ? t.renderPage.wrap : failed ? (job.status === 'CANCELLED' ? t.renderPage.cancelled : t.renderPage.failed) : t.renderPage.rolling}</h1>
        {project.data && <p className="mt-1 text-[15px] text-ink-3">{project.data.title}</p>}
        {project.data?.replyTo && <ReplyingTo post={project.data.replyTo} />}
      </div>

      {done && output ? (
        <div className="space-y-8">
          <div className={cn('grid gap-6', vertical && 'md:grid-cols-[340px_1fr]')}>
            <div className="overflow-hidden rounded-[24px] bg-ink">
              {/* Without an account it is there to watch: the player's own download button would lead past the sign-up. */}
              <video ref={video} src={output.url} controls {...(guest ? { controlsList: 'nodownload', onContextMenu: (e: React.MouseEvent) => e.preventDefault() } : {})} playsInline className={cn('w-full', vertical ? 'aspect-[9/16]' : '')} poster={project.data?.thumbnail?.url} />
            </div>
            <Card className="h-fit space-y-4 p-6">
              <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
                <Check className="size-5 text-pitch" strokeWidth={3} /> {output.width}×{output.height} · {Math.round((output.durationMs ?? 0) / 100) / 10}s · MP4
              </div>
              <p className="text-[14px] text-ink-3">{guest ? t.guest.watch : t.renderPage.postIt}</p>
              <div className="flex flex-col gap-2">
                <Button variant="accent" size="lg" icon={<Send className="size-5" />} onClick={() => (guest ? ask('publish') : setPublishing(true))}>
                  {t.renderPage.publish}
                </Button>
                {guest ? (
                  <>
                    {canShare && (
                      <Button size="lg" icon={<Share2 className="size-4" />} onClick={() => ask('share')}>
                        {t.common.shareVideo}
                      </Button>
                    )}
                    <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => ask('download')}>
                      {t.renderPage.download}
                    </Button>
                  </>
                ) : (
                  <>
                    <ShareFileButton load={creationFile(id)} name={id} kind="VIDEO" title={project.data?.title ?? 'SceneAi'} size="lg" variant="primary" onSent={() => taken.mutate()} />
                    <a href={output.url} download={`sceneai-${id}.mp4`} onClick={() => taken.mutate()} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-paper px-5 text-sm font-semibold text-ink ring-1 ring-line-2 hover:ring-ink-3">
                      <Download className="size-4" /> {t.renderPage.download}
                    </a>
                  </>
                )}
                <ButtonLink href={editor} variant="ghost" icon={<Pencil className="size-4" />}>
                  {t.renderPage.backToEditor}
                </ButtonLink>
              </div>
              <p className="text-[12px] text-ink-4">{guest ? t.guest.keepDays(GUEST_KEEP_DAYS) : (mashup ? t.mashup.finished : t.renderPage.creditsUsed)(job.creditsCharged)}</p>
            </Card>
          </div>
          {me.data && !guest && project.data && <PostKit projectId={id} renderId={jobId} editor={editor} project={project.data} video={video} />}
        </div>
      ) : failed ? (
        <Card className="p-8 text-center">
          <X className="mx-auto size-10 text-danger" />
          <p className="mt-3 text-[16px] font-semibold text-ink">{serverText(job.error ?? job.message, fmt.locale) ?? t.renderPage.stoppedGeneric}</p>
          <p className="mt-1 text-[14px] text-ink-3">{t.renderPage.refunded}</p>
          <div className="mt-6 flex justify-center gap-2">
            <ButtonLink href={editor} variant="secondary">
              {t.renderPage.backToEditor}
            </ButtonLink>
            <Button onClick={() => retry.mutate()} loading={retry.isPending} icon={<Clapperboard className="size-4" />}>
              {t.renderPage.again}
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="p-6 sm:p-8" aria-live="polite">
          <div className="flex items-center justify-between gap-4">
            <span className="display tabular text-[56px] text-ink">{job.progress}%</span>
            <Button variant="ghost" loading={cancel.isPending} disabled={job.status === 'CANCEL_REQUESTED'} onClick={() => cancel.mutate()}>
              {job.status === 'CANCEL_REQUESTED' ? t.renderPage.stoppingShort : t.renderPage.cancelRender}
            </Button>
          </div>
          <ProgressBar value={Math.max(3, job.progress)} label={t.renderPage.progress} className="mt-3 h-3" />
          <p className="mt-3 text-[15px] font-semibold text-ink-2">{serverText(job.message, fmt.locale) ?? t.renderPage.working}</p>
          <ol className="mt-6 space-y-3">
            {STAGES.map((s, i) => {
              const state = i < stageIdx ? 'done' : i === stageIdx ? 'active' : 'todo';
              return (
                <li key={s.key} className="flex items-center gap-3">
                  <span className={cn('grid size-7 place-items-center rounded-full', state === 'done' ? 'bg-pitch text-chalk' : state === 'active' ? 'bg-lime text-ink' : 'bg-chalk-2 text-ink-4')}>
                    {state === 'done' ? <Check className="size-4" strokeWidth={3} /> : state === 'active' ? <Loader2 className="size-4 animate-spin" /> : <span className="text-[12px] font-bold">{i + 1}</span>}
                  </span>
                  <span className={cn('text-[14.5px] font-semibold', state === 'todo' ? 'text-ink-4' : 'text-ink')}>{t.renderPage.stage[s.key]}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-6 rounded-2xl bg-chalk p-4 text-[13px] text-ink-3">{guest ? t.guest.stays(GUEST_KEEP_DAYS) : t.renderPage.canLeave}</p>
        </Card>
      )}
      {!guest && <PublishDialog open={publishing} onOpenChange={setPublishing} ensureProject={async () => id} defaultBody={(project.data && ('storyline' in project.data ? project.data.storyline : project.data.logline)) ?? ''} language={project.data?.language ?? 'en'} fixtureId={project.data?.fixtureId} replyTo={project.data?.replyTo} about={project.data?.about} />}
    </div>
  );
}
