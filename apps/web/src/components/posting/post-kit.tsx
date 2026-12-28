'use client';

import { type FinishedVideoDto, fitProblems, hashtagsOf, type MashupDto, mashupCaptionSize, MAX_POST_DESCRIPTION, MAX_POST_TITLE, type Platform, PLATFORM_RULES, PLATFORMS, type PostingDto, postTexts, type RenderJobDto, type VideoProjectDto } from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Copy, Download, ExternalLink, Link2, Smartphone, Sparkles, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type RefObject, useEffect, useState } from 'react';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Field, Input, Segmented, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, newKey } from '@/lib/api';
import { inLanguage } from '@/lib/language';
import { useMe } from '@/lib/hooks';
import { useT } from '@/i18n/provider';
import { CoverMaker } from './cover-maker';
import { PostCounts } from './post-counts';

/** Remembers that the file was taken, for the export history. The download itself doesn't wait for it. */
export const recordExport = (projectId: string, renderId: string, to: Platform | 'file') => api<FinishedVideoDto>(`/posting/${projectId}/exports`, { method: 'POST', body: { renderId, to } });

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-4 border-t border-line pt-6">
    <h3 className="text-[17px] font-bold text-ink">{title}</h3>
    {children}
  </section>
);

/** Everything a finished video needs to be posted elsewhere: whether it fits, its words, its thumbnail, the file, and the link of the post it became. */
export function PostKit({ projectId, renderId, editor, project, video }: { projectId: string; renderId: string; editor: string; project: VideoProjectDto | MashupDto; video: RefObject<HTMLVideoElement | null> }) {
  const t = useT();
  const p = t.posting;
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const me = useMe();
  const [platform, setPlatform] = useState<Platform>('youtube');
  const [words, setWords] = useState<{ title: string; description: string; hashtags: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [link, setLink] = useState('');
  // Per finished video: after making it again, the page of the new one must not show what was known of the old one.
  const key = ['posting', projectId, renderId];
  const q = useQuery({ queryKey: key, queryFn: () => api<PostingDto>(`/posting/${projectId}`) });
  const data = q.data;
  const put = (d: PostingDto) => qc.setQueryData(key, d);
  const putVideo = (v: FinishedVideoDto) => {
    qc.setQueryData<PostingDto>(key, (d) => d && { ...d, video: v });
    void qc.invalidateQueries({ queryKey: ['export-history'] });
  };
  // Other words, or saved ones, fill the form anew.
  const pack = data?.pack;
  const packKey = pack && JSON.stringify([pack.title, pack.description, pack.hashtags]);
  useEffect(() => {
    if (pack) setWords({ title: pack.title, description: pack.description, hashtags: pack.hashtags.join(' ') });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packKey]);

  const write = useMutation({
    mutationFn: () => api<PostingDto>(`/posting/${projectId}/write`, { method: 'POST', idempotencyKey: newKey() }),
    onSuccess: put,
    onError: (e) => toast({ tone: 'error', title: p.couldNotWrite, description: errorMessage(e) }),
    onSettled: () => setAsking(false),
  });
  const save = useMutation({
    mutationFn: () => api<PostingDto>(`/posting/${projectId}`, { method: 'PUT', body: { title: words!.title, description: words!.description, hashtags: tags } }),
    onSuccess: (d) => {
      put(d);
      toast({ tone: 'success', title: p.saved });
    },
    onError: (e) => toast({ tone: 'error', title: p.couldNotSave, description: errorMessage(e) }),
  });
  const upright = useMutation({
    mutationFn: async () => {
      const mashup = 'sources' in project;
      const path = mashup ? `/mashups/${projectId}` : `/video/projects/${projectId}`;
      const s = project.settings;
      const untouched = mashup && s.captionSize === mashupCaptionSize(s.aspectRatio, project.language);
      await api(path, { method: 'PATCH', body: { settings: { aspectRatio: '9:16', ...(untouched ? { captionSize: mashupCaptionSize('9:16', project.language) } : {}) } } });
      return api<RenderJobDto>(`${path}/render`, { method: 'POST', idempotencyKey: newKey() });
    },
    onSuccess: (r) => {
      void me.refetch();
      void qc.invalidateQueries({ queryKey: ['sources' in project ? 'mashup' : 'video', projectId] });
      router.push(`${editor}/render/${r.id}`);
    },
    onError: (e) => toast({ tone: 'error', title: p.couldNotUpright, description: errorMessage(e) }),
  });
  const record = useMutation({ mutationFn: () => recordExport(projectId, renderId, platform), onSuccess: putVideo });
  const addLink = useMutation({
    mutationFn: () => api<FinishedVideoDto>(`/posting/${projectId}/link`, { method: 'PUT', body: { renderId, url: link } }),
    onSuccess: (v) => {
      putVideo(v);
      setLink('');
      toast({ tone: 'success', title: p.linked });
    },
    onError: (e) => toast({ tone: 'error', title: p.couldNotLink, description: errorMessage(e) }),
  });
  const removeLink = useMutation({
    mutationFn: (to: Platform) => api<FinishedVideoDto>(`/posting/${projectId}/unlink`, { method: 'POST', body: { renderId, to } }),
    onSuccess: putVideo,
    onError: (e) => toast({ tone: 'error', title: p.couldNotLink, description: errorMessage(e) }),
  });

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!data || !words) return <Skeleton className="h-96 rounded-[var(--radius-card)]" />;
  if (data.video.renderId !== renderId)
    return (
      <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
        <p className="text-[15px] font-semibold text-ink">{p.newer}</p>
        <ButtonLink href={`${editor}/render/${data.video.renderId}`} variant="secondary">
          {p.openNewest}
        </ButtonLink>
      </Card>
    );

  const file = data.video.file;
  const rules = PLATFORM_RULES[platform];
  const problems = file ? fitProblems({ width: file.width ?? 1, height: file.height ?? 1, durationMs: file.durationMs ?? 0 }, platform) : [];
  const tags = hashtagsOf(words.hashtags.split(/[\s,]+/));
  const mine = { title: words.title.trim(), description: words.description.trim(), hashtags: tags };
  const dirty = JSON.stringify([mine.title, mine.description, mine.hashtags]) !== packKey;
  const usable = !!mine.title && mine.title.length <= MAX_POST_TITLE && mine.description.length <= MAX_POST_DESCRIPTION;
  const texts = postTexts(mine, platform, data.credit);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: 'success', title: p.copied });
    } catch {
      toast({ tone: 'error', title: p.couldNotCopy });
    }
  };
  const posts = data.video.exports.filter((e) => e.url);
  const inVideo = inLanguage(data.pack.language);

  return (
    <Card className="space-y-6 p-5 sm:p-7" id="post-kit">
      <div>
        <h2 className="display text-[30px] text-ink sm:text-[36px]">{p.title}</h2>
        <p className="mt-1 max-w-[68ch] text-[14.5px] text-ink-3">{p.body}</p>
      </div>
      <Segmented ariaLabel={p.platform} value={platform} onChange={setPlatform} options={PLATFORMS.map((x) => ({ value: x, label: PLATFORM_RULES[x].site }))} />

      <div className="space-y-3" aria-live="polite">
        {problems.length === 0 ? (
          <p className="flex items-start gap-2 text-[14.5px] font-semibold text-ink">
            <Check className="mt-0.5 size-4 shrink-0 text-pitch" strokeWidth={3} aria-hidden /> {p.fits(rules.name)}
          </p>
        ) : (
          problems.map((x) => (
            <p key={x} className="flex items-start gap-2 text-[14.5px] font-semibold text-ink">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-flare" aria-hidden /> {p.problem[x]}
            </p>
          ))
        )}
        {data.uprightCredits !== null && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button size="sm" variant="secondary" icon={<Smartphone className="size-4" aria-hidden />} loading={upright.isPending} onClick={() => upright.mutate()}>
              {p.upright(t.common.credits(data.uprightCredits))}
            </Button>
            <span className="text-[13px] text-ink-3">{p.uprightHint}</span>
          </div>
        )}
      </div>

      <Section title={p.words}>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <Field label={p.postTitle} htmlFor="post-title" hint={p.count(mine.title.length, MAX_POST_TITLE)}>
              <Input id="post-title" {...inVideo} value={words.title} maxLength={MAX_POST_TITLE} onChange={(e) => setWords({ ...words, title: e.target.value })} />
            </Field>
            {data.pack.titles.some((x) => x !== words.title) && (
              <div className="flex flex-wrap gap-2" role="group" aria-label={p.titleIdeas}>
                {data.pack.titles
                  .filter((x) => x !== words.title)
                  .map((x) => (
                    <button key={x} type="button" {...inVideo} onClick={() => setWords({ ...words, title: x })} className="rounded-full bg-chalk px-3 py-1.5 text-left text-[13px] font-semibold text-ink-2 ring-1 ring-line hover:ring-ink-3">
                      {x}
                    </button>
                  ))}
              </div>
            )}
            <Field label={p.description} htmlFor="post-description" hint={p.count(mine.description.length, MAX_POST_DESCRIPTION)}>
              <Textarea id="post-description" {...inVideo} rows={4} value={words.description} maxLength={MAX_POST_DESCRIPTION} onChange={(e) => setWords({ ...words, description: e.target.value })} />
            </Field>
            <Field label={p.hashtags} htmlFor="post-hashtags" hint={p.hashtagsHint}>
              <Input id="post-hashtags" {...inVideo} value={words.hashtags} onChange={(e) => setWords({ ...words, hashtags: e.target.value })} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" icon={<Sparkles className="size-4" aria-hidden />} loading={write.isPending} onClick={() => (dirty || data.pack.by === 'you' ? setAsking(true) : write.mutate())}>
                {p.others}
              </Button>
              {dirty && (
                <Button size="sm" disabled={!usable} loading={save.isPending} onClick={() => save.mutate()}>
                  {p.save}
                </Button>
              )}
            </div>
            <p className="text-[12.5px] text-ink-3">{data.ai.writes ? p.othersAi(Math.max(0, data.ai.limit - data.ai.used)) : p.othersFree}</p>
          </div>
          <div className="h-fit space-y-3 rounded-2xl bg-chalk p-4">
            <div className="eyebrow text-ink-3">{p.preview}</div>
            {texts.title !== null && (
              <p {...inVideo} className="break-words text-[16px] font-bold text-ink" data-testid="post-title-out">
                {texts.title}
              </p>
            )}
            <p {...inVideo} className="whitespace-pre-wrap break-words text-[14px] text-ink-2" data-testid="post-text-out">
              {texts.text}
            </p>
            {data.credit && <p className="text-[12.5px] text-ink-3">{p.credit}</p>}
            {texts.text.length > rules.text && <p className="text-[13px] font-semibold text-danger">{p.tooLong}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              {texts.title !== null && (
                <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden />} onClick={() => void copy(texts.title!)}>
                  {p.copyTitle}
                </Button>
              )}
              <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden />} onClick={() => void copy(texts.text)}>
                {texts.title !== null ? p.copyDescription : p.copyCaption}
              </Button>
            </div>
          </div>
        </div>
      </Section>

      <Section title={p.cover}>
        <CoverMaker data={data} video={video} onChange={put} />
      </Section>

      <Section title={p.post}>
        <p className="max-w-[68ch] text-[14px] text-ink-3">{p.steps}</p>
        <div className="flex flex-wrap gap-2">
          {file && (
            <a href={file.url} download={`sceneai-${projectId}.mp4`} onClick={() => record.mutate()} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-chalk hover:bg-ink-2">
              <Download className="size-4" aria-hidden /> {p.downloadFor(rules.site)}
            </a>
          )}
          <a href={rules.upload} target="_blank" rel="noopener noreferrer" title={p.opensNew} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-paper px-5 text-sm font-semibold text-ink ring-1 ring-line-2 hover:ring-ink-3">
            <ExternalLink className="size-4" aria-hidden /> {p.openUpload(rules.site)}
          </a>
        </div>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (link.trim()) addLink.mutate();
          }}
        >
          <Field label={p.posted} htmlFor="post-link" hint={data.readsViews ? p.linkHintCounts : p.linkHint}>
            <div className="flex flex-wrap gap-2">
              <Input id="post-link" value={link} inputMode="url" placeholder="https://" onChange={(e) => setLink(e.target.value)} className="min-w-0 flex-1 basis-60" />
              <Button type="submit" variant="secondary" icon={<Link2 className="size-4" aria-hidden />} disabled={!link.trim()} loading={addLink.isPending}>
                {p.addLink}
              </Button>
            </div>
          </Field>
        </form>
        {posts.length > 0 && (
          <ul className="space-y-2">
            {posts.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-chalk px-4 py-2.5 text-[14px]">
                <a href={e.url!} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-2">
                  {p.seePost(PLATFORM_RULES[e.to as Platform].site)}
                </a>
                <PostCounts counts={e.counts} />
                <IconButton label={p.removeLink(PLATFORM_RULES[e.to as Platform].site)} size="sm" className="ml-auto" disabled={removeLink.isPending} onClick={() => removeLink.mutate(e.to as Platform)}>
                  <X className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Dialog
        open={asking}
        onOpenChange={setAsking}
        size="sm"
        title={p.replaceTitle}
        description={p.replaceBody}
        footer={
          <Button loading={write.isPending} onClick={() => write.mutate()}>
            {p.replace}
          </Button>
        }
      />
    </Card>
  );
}
