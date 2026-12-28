'use client';

import {
  appLanguage,
  CAPTION_FONTS,
  FONT_CHOICES,
  DEFAULT_MEME_SPEC,
  type JobDto,
  type MediaRef,
  MEME_TEMPLATES,
  type MemeSpec,
  type MemeTemplate,
  type ProjectDto,
  VISUAL_STYLE_KEYS,
  VISUAL_STYLES,
  type PostRefDto,
} from '@sceneai/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlignCenter, AlignLeft, AlignRight, Download, ImageUp, Save, Send, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { MemePreview } from '@/components/meme-preview';
import { PublishDialog } from '@/components/publish-dialog';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, Segmented, Select, Slider, Switch, Textarea } from '@/components/ui/form';
import { Badge, Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, download, newKey, upload, fetchBlob } from '@/lib/api';
import { ShareFileButton } from '@/components/share-file-button';
import { cn } from '@/lib/cn';
import { MEME_DRAFT_KEY } from '@/lib/drafts';
import { useClubs, useMe } from '@/lib/hooks';
import { useJob } from '@/lib/use-job';
import { useFormat, useT } from '@/i18n/provider';
import { clubName, serverText } from '@/i18n/data';

const SWATCHES = ['#FFFFFF', '#14161A', '#C6F432', '#F2B705', '#FF5A1F', '#2F6FED', '#0E5C3A', '#D7263D'];

interface Draft {
  spec: MemeSpec;
  title: string;
  body: string;
  clubId: string | null;
  rivalClubId: string | null;
  fixtureId: string | null;
  language: 'en' | 'am';
  humorStyle: string | null;
  contentType: string;
  sourceGenerationId: string | null;
  /** The post it answers. */
  replyTo?: PostRefDto | null;
}

function Swatches({ value, onChange, label }: { value: string; onChange: (c: string) => void; label: string }) {
  const t = useT();
  return (
    <div>
      <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{label}</div>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
        {SWATCHES.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={value.toUpperCase() === c} aria-label={c} onClick={() => onChange(c)} className={cn('size-10 rounded-full ring-1 ring-line-2 transition sm:size-8', value.toUpperCase() === c && 'ring-[3px] ring-ink ring-offset-2')} style={{ background: c }} />
        ))}
        <label className="relative grid size-10 cursor-pointer place-items-center overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] ring-1 ring-line-2 sm:size-8" title={t.meme.customColour}>
          <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" aria-label={t.meme.customColourFor(label)} />
        </label>
      </div>
    </div>
  );
}

function MemeEditor() {
  const params = useSearchParams();
  const toast = useToast();
  const t = useT();
  const fmt = useFormat();
  const me = useMe();
  const clubs = useClubs();
  const projectParam = params.get('project');
  const [projectId, setProjectId] = useState<string | null>(projectParam);
  const [spec, setSpec] = useState<MemeSpec>(DEFAULT_MEME_SPEC);
  const [meta, setMeta] = useState<Omit<Draft, 'spec'>>({ title: t.meme.untitled, body: '', clubId: null, rivalClubId: null, fixtureId: null, language: 'en', humorStyle: null, contentType: 'meme', sourceGenerationId: null });
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  const [panel, setPanel] = useState<'text' | 'template' | 'background' | 'format'>('text');
  const [publishing, setPublishing] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiStyle, setAiStyle] = useState<string>('poster');
  const [jobId, setJobId] = useState<string | null>(null);
  const initialised = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const existing = useQuery({ queryKey: ['project', projectParam], queryFn: () => api<ProjectDto>(`/studio/projects/${projectParam}`), enabled: !!projectParam });

  useEffect(() => {
    if (initialised.current) return;
    if (projectParam) {
      if (!existing.data) return;
      const p = existing.data;
      if (p.meme) setSpec(p.meme);
      if (p.memeBackground) setBgUrl(p.memeBackground.url);
      setMeta({ title: p.title, body: p.body ?? '', clubId: p.club?.id ?? null, rivalClubId: p.rivalClub?.id ?? null, fixtureId: p.fixtureId, language: appLanguage(p.language), humorStyle: p.humorStyle, contentType: p.contentType ?? 'meme', sourceGenerationId: null, replyTo: p.replyTo });
      initialised.current = true;
      return;
    }
    if (params.get('from') === 'idea') {
      const raw = sessionStorage.getItem(MEME_DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw) as Draft;
        setSpec(d.spec);
        const { spec: _s, ...rest } = d;
        setMeta(rest);
        initialised.current = true;
        return;
      }
    }
    if (!me.data || !clubs.data) return;
    const club = me.data.favoriteClub;
    const rival = me.data.rivalClubs[0];
    setSpec({
      ...DEFAULT_MEME_SPEC,
      primaryColor: club?.primaryColor ?? DEFAULT_MEME_SPEC.primaryColor,
      secondaryColor: rival?.primaryColor ?? DEFAULT_MEME_SPEC.secondaryColor,
      homeLabel: club?.shortName ?? 'US',
      awayLabel: rival?.shortName ?? 'THEM',
      topText: me.data.language === 'am' ? 'የኛ ደጋፊዎች በደርቢ ቀን' : 'Us on derby day',
      bottomText: me.data.language === 'am' ? 'ተረጋግተናል (አይደለንም)' : 'Calm. Totally calm.',
      font: me.data.language === 'am' ? 'noto_ethiopic' : 'anton',
    });
    setMeta((m) => ({ ...m, clubId: club?.id ?? null, rivalClubId: rival?.id ?? null, language: me.data!.language }));
    initialised.current = true;
  }, [projectParam, existing.data, params, me.data, clubs.data]);

  const set = <K extends keyof MemeSpec>(k: K, v: MemeSpec[K]) => setSpec((s) => ({ ...s, [k]: v }));
  const canRemoveWatermark = me.data?.plan.code !== 'free';

  const saveBody = () => ({
    title: meta.title.trim() || t.meme.untitled,
    contentType: meta.contentType,
    language: meta.language,
    body: meta.body || `${spec.topText} / ${spec.bottomText}`,
    clubId: meta.clubId,
    rivalClubId: meta.rivalClubId,
    fixtureId: meta.fixtureId,
    humorStyle: meta.humorStyle,
    meme: spec,
    sourceGenerationId: meta.sourceGenerationId,
    // Saved with it the first time; it stays with the creation after that.
    ...(projectId ? {} : { replyToId: meta.replyTo?.id ?? null }),
  });
  const save = useMutation({
    mutationFn: async () => {
      const p = projectId ? await api<ProjectDto>(`/studio/projects/${projectId}`, { method: 'PUT', body: saveBody() }) : await api<ProjectDto>('/studio/projects', { method: 'POST', body: saveBody() });
      setProjectId(p.id);
      window.history.replaceState(null, '', `/studio/meme?project=${p.id}`);
      return p.id;
    },
    onError: (e) => toast({ tone: 'error', title: t.meme.notSaved, description: errorMessage(e) }),
  });

  const dl = useMutation({
    mutationFn: () => download('/studio/memes/render', `sceneai-${Date.now()}.png`, { method: 'POST', body: spec }),
    onError: (e) => toast({ tone: 'error', title: t.meme.downloadFailed, description: errorMessage(e) }),
  });

  const uploadBg = useMutation({
    mutationFn: (f: File) => upload<MediaRef>('/media/upload?purpose=background', f),
    onSuccess: (ref) => {
      set('backgroundAssetId', ref.id);
      setBgUrl(ref.url);
      if (spec.template === 'split_derby' || spec.template === 'versus') set('template', 'reaction');
      toast({ tone: 'success', title: t.meme.backgroundAdded });
    },
    onError: (e) => toast({ tone: 'error', title: t.meme.uploadFailed, description: errorMessage(e) }),
  });

  const aiImage = useMutation({
    mutationFn: () =>
      api<JobDto>('/studio/images', {
        method: 'POST',
        idempotencyKey: newKey(),
        body: { prompt: aiPrompt, visualStyle: aiStyle, format: spec.format, clubId: meta.clubId, rivalClubId: meta.rivalClubId },
      }),
    onSuccess: (j) => {
      setJobId(j.id);
      me.refetch();
    },
    onError: (e) => toast({ tone: 'error', title: t.meme.couldNotStart, description: errorMessage(e) }),
  });
  const job = useJob(jobId);
  // When the illustration job finishes, fetch the generated asset via the job output.
  useEffect(() => {
    if (job?.status !== 'SUCCEEDED' || !jobId) return;
    (async () => {
      const details = await api<{ output?: { assetId: string; url: string } } & JobDto>(`/studio/images/${jobId}`).catch(() => null);
      if (details?.output) {
        set('backgroundAssetId', details.output.assetId);
        setBgUrl(details.output.url);
        if (spec.template === 'split_derby' || spec.template === 'versus' || spec.template === 'scoreboard') set('template', 'reaction');
        toast({ tone: 'success', title: t.meme.illustrationReady, description: t.meme.addedAsBackground });
      }
      setJobId(null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);
  useEffect(() => {
    if (job?.status === 'FAILED') {
      toast({ tone: 'error', title: t.meme.illustrationFailed, description: serverText(job.error, fmt.locale) ?? t.meme.creditsRefunded });
      setJobId(null);
      me.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  const club = useMemo(() => clubs.data?.find((c) => c.id === meta.clubId), [clubs.data, meta.clubId]);
  const rival = useMemo(() => clubs.data?.find((c) => c.id === meta.rivalClubId), [clubs.data, meta.rivalClubId]);

  if (projectParam && existing.error) return <ErrorState error={existing.error} onRetry={() => existing.refetch()} />;
  if (!initialised.current && (existing.isLoading || me.isLoading)) return <Skeleton className="h-[70vh] rounded-[28px]" />;

  const aspect = spec.format === 'square' ? 'aspect-square' : spec.format === 'portrait' ? 'aspect-[4/5]' : 'aspect-[9/16]';

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <section aria-label={t.meme.canvas} className="min-w-0">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
            <div className="eyebrow text-pitch">{t.meme.eyebrow}</div>
            <input value={meta.title} onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))} aria-label={t.meme.title} maxLength={120} className="display display-normal mt-1 w-full rounded-xl bg-transparent px-1 text-[32px] text-ink transition hover:bg-ink/[0.04] focus:bg-paper focus:underline decoration-lime decoration-4" />
          </div>
          <div className="flex flex-wrap gap-2">
            {/* Remade for every edit: the picture shared is always the one on screen. */}
            <ShareFileButton key={JSON.stringify(spec)} load={() => fetchBlob('/studio/memes/render', { method: 'POST', body: spec })} name={projectId ?? 'meme'} kind="MEME" title={meta.title} variant="secondary" />
            <Button variant="secondary" icon={<Download className="size-4" />} loading={dl.isPending} onClick={() => dl.mutate()}>
              PNG
            </Button>
            <Button variant="secondary" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => save.mutateAsync().then(() => toast({ tone: 'success', title: t.studio.savedToCreations }))}>
              {t.common.save}
            </Button>
            <Button variant="accent" icon={<Send className="size-4" />} onClick={() => setPublishing(true)}>
              {t.common.publish}
            </Button>
          </div>
        </div>
        <div className="grid place-items-center rounded-[28px] bg-ink p-4 sm:p-8">
          <div className={cn('w-full max-w-[560px] overflow-hidden rounded-2xl shadow-2xl', spec.format === 'story' && 'max-w-[340px]')}>
            <MemePreview spec={spec} backgroundHref={bgUrl} className={cn('w-full', aspect)} />
          </div>
        </div>
      </section>

      <aside aria-label={t.meme.edit} className="space-y-4">
        <Segmented
          ariaLabel={t.meme.panel}
          className="w-full justify-between"
          value={panel}
          onChange={setPanel}
          options={[
            { value: 'text', label: t.meme.text },
            { value: 'template', label: t.meme.layout },
            { value: 'background', label: t.meme.background },
            { value: 'format', label: t.meme.format },
          ]}
        />
        <Card className="space-y-5 p-4 sm:p-5">
          {panel === 'text' && (
            <>
              <Field label={t.meme.topLine} htmlFor="top">
                <Textarea id="top" lang={meta.language} rows={2} className="min-h-0" value={spec.topText} maxLength={140} onChange={(e) => set('topText', e.target.value)} />
              </Field>
              <Field label={t.meme.bottomLine} htmlFor="bottom">
                <Textarea id="bottom" lang={meta.language} rows={2} className="min-h-0" value={spec.bottomText} maxLength={140} onChange={(e) => set('bottomText', e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t.meme.font} htmlFor="font">
                  <Select id="font" value={spec.font} onChange={(e) => set('font', e.target.value)}>
                    {FONT_CHOICES.map((f) => (
                      <option key={f} value={f}>
                        {CAPTION_FONTS[f].label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div>
                  <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{t.meme.align}</div>
                  <div className="flex gap-1">
                    {(
                      [
                        ['left', AlignLeft],
                        ['center', AlignCenter],
                        ['right', AlignRight],
                      ] as const
                    ).map(([a, I]) => (
                      <IconButton key={a} label={t.meme.alignTo[a]} variant={spec.align === a ? 'primary' : 'secondary'} size="sm" onClick={() => set('align', a)} aria-pressed={spec.align === a}>
                        <I className="size-4" />
                      </IconButton>
                    ))}
                  </div>
                </div>
              </div>
              <Slider label={t.meme.textSize} value={spec.fontScale} min={0.5} max={1.8} step={0.05} onChange={(v) => set('fontScale', v)} format={(v) => `${Math.round(v * 100)}%`} />
              <Slider label={t.meme.topPosition} value={spec.topY} min={0} max={0.6} step={0.01} onChange={(v) => set('topY', v)} format={(v) => `${Math.round(v * 100)}%`} />
              <Slider label={t.meme.bottomPosition} value={spec.bottomY} min={0.4} max={1} step={0.01} onChange={(v) => set('bottomY', v)} format={(v) => `${Math.round(v * 100)}%`} />
              <Swatches label={t.meme.textColour} value={spec.textColor} onChange={(c) => set('textColor', c)} />
              <Swatches label={t.meme.outline} value={spec.strokeColor} onChange={(c) => set('strokeColor', c)} />
              <Switch label={t.meme.allCaps} description={t.meme.allCapsHint} checked={spec.uppercase} onCheckedChange={(v) => set('uppercase', v)} />
            </>
          )}

          {panel === 'template' && (
            <div className="grid grid-cols-2 gap-3">
              {MEME_TEMPLATES.map((tpl) => (
                <button key={tpl} type="button" aria-pressed={spec.template === tpl} onClick={() => set('template', tpl)} className={cn('overflow-hidden rounded-2xl text-left ring-1 transition', spec.template === tpl ? 'ring-[3px] ring-ink' : 'ring-line hover:ring-ink-3')}>
                  <MemePreview spec={{ ...spec, template: tpl, format: 'square', watermark: false }} backgroundHref={bgUrl} className="aspect-square w-full" />
                  <span className="block bg-paper px-3 py-2 text-[13px] font-bold text-ink">{t.meme.template[tpl]}</span>
                </button>
              ))}
            </div>
          )}

          {panel === 'background' && (
            <>
              <div>
                <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.meme.clubColours}</div>
                <div className="grid grid-cols-2 gap-2">
                  <Swatches label={t.meme.primary} value={spec.primaryColor} onChange={(c) => set('primaryColor', c)} />
                  <Swatches label={t.meme.secondary} value={spec.secondaryColor} onChange={(c) => set('secondaryColor', c)} />
                </div>
                {club && rival && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-2"
                    onClick={() => setSpec((s) => ({ ...s, primaryColor: club.primaryColor, secondaryColor: rival.primaryColor, homeLabel: club.shortName, awayLabel: rival.shortName }))}
                  >
                    Reset to {club.shortName} v {rival.shortName}
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t.meme.homeLabel} htmlFor="home">
                  <Input id="home" value={spec.homeLabel} maxLength={24} onChange={(e) => set('homeLabel', e.target.value)} />
                </Field>
                <Field label={t.meme.awayLabel} htmlFor="away">
                  <Input id="away" value={spec.awayLabel} maxLength={24} onChange={(e) => set('awayLabel', e.target.value)} />
                </Field>
              </div>
              <Field label={t.meme.visualStyleLabel} htmlFor="vstyle">
                <Select id="vstyle" value={spec.visualStyle} onChange={(e) => set('visualStyle', e.target.value)}>
                  {VISUAL_STYLE_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {t.meme.visualStyle[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="space-y-3 rounded-2xl bg-chalk p-3.5">
                <div className="text-[13px] font-bold text-ink">{t.meme.imageBackground}</div>
                <div className="flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && uploadBg.mutate(e.target.files[0])} />
                  <Button size="sm" variant="secondary" icon={<ImageUp className="size-4" />} loading={uploadBg.isPending} onClick={() => fileRef.current?.click()}>
                    {t.meme.upload}
                  </Button>
                  {spec.backgroundAssetId && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 className="size-4" />}
                      onClick={() => {
                        set('backgroundAssetId', null);
                        setBgUrl(null);
                      }}
                    >
                      {t.meme.remove}
                    </Button>
                  )}
                </div>
                <p className="text-[11.5px] text-ink-3">{t.meme.rightsNote}</p>
                <div className="border-t border-line pt-3">
                  <Field label={t.meme.aiLabel} htmlFor="ai-prompt" hint={t.meme.aiHint}>
                    <Textarea id="ai-prompt" rows={2} className="min-h-0" value={aiPrompt} maxLength={600} onChange={(e) => setAiPrompt(e.target.value)} placeholder={t.meme.aiPlaceholder} />
                  </Field>
                  <div className="mt-2 flex items-center gap-2">
                    <Select aria-label={t.meme.illustrationStyle} value={aiStyle} onChange={(e) => setAiStyle(e.target.value)} className="h-10">
                      {VISUAL_STYLE_KEYS.map((k) => (
                        <option key={k} value={k}>
                          {t.meme.visualStyle[k]}
                        </option>
                      ))}
                    </Select>
                    <Button size="sm" variant="primary" icon={<Wand2 className="size-4" />} disabled={aiPrompt.trim().length < 3 || !!jobId} loading={aiImage.isPending} onClick={() => aiImage.mutate()}>
                      {t.meme.generate}
                    </Button>
                  </div>
                  {job && job.status !== 'SUCCEEDED' && job.status !== 'FAILED' && (
                    <div className="mt-3 space-y-1.5" aria-live="polite">
                      <ProgressBar value={Math.max(8, job.progress)} label={t.meme.progress} />
                      <p className="flex items-center gap-1.5 text-[12px] text-ink-3">
                        <Sparkles className="size-3.5 text-pitch" />
                        {serverText(job.message, fmt.locale) ?? t.meme.illustrating}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {panel === 'format' && (
            <>
              <div>
                <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.meme.size}</div>
                <Segmented
                  ariaLabel={t.meme.size}
                  value={spec.format}
                  onChange={(v) => set('format', v)}
                  options={[
                    { value: 'square', label: t.meme.square },
                    { value: 'portrait', label: t.meme.portrait },
                    { value: 'story', label: t.meme.story },
                  ]}
                />
              </div>
              <Switch
                label={t.meme.watermark}
                description={canRemoveWatermark ? t.meme.canRemove : t.meme.needsCreator}
                checked={spec.watermark || !canRemoveWatermark}
                disabled={!canRemoveWatermark}
                onCheckedChange={(v) => set('watermark', v)}
              />
              <div className="flex flex-wrap gap-2">
                <Badge>{meta.language === 'am' ? t.meme.amharic : t.meme.english}</Badge>
                {club && <Badge tone="pitch">{clubName(club, club.name, fmt.locale)}</Badge>}
                {rival && <Badge tone="flare">{t.meme.versus(clubName(rival, rival.name, fmt.locale))}</Badge>}
              </div>
            </>
          )}
        </Card>
      </aside>
      <PublishDialog open={publishing} onOpenChange={setPublishing} ensureProject={() => save.mutateAsync()} defaultBody={meta.body && meta.body !== `${spec.topText} / ${spec.bottomText}` ? meta.body : ''} language={meta.language} fixtureId={meta.fixtureId} replyTo={meta.replyTo} />
    </div>
  );
}

export default function MemeEditorPage() {
  return (
    <Suspense>
      <MemeEditor />
    </Suspense>
  );
}
