'use client';

import {
  type ClubDto,
  CONTENT_TYPE_META,
  CONTENT_TYPES,
  type ContentType,
  DEFAULT_MEME_SPEC,
  type FixturesResponse,
  type GenerationResultDto,
  HUMOR_STYLES,
  type HumorStyle,
  type IdeaDto,
  type MemeSpec,
  type ProjectDto,
  type PostRefDto,
} from '@sceneai/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, Database, ImagePlus, Info, Pencil, RefreshCw, Save, Send, Sparkles, Wand2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, useRef } from 'react';
import { ClubCrest, ClubPicker } from '@/components/club';
import { FixtureCard } from '@/components/fixture-card';
import { MegaphoneArt } from '@/components/illustrations';
import { MemePreview } from '@/components/meme-preview';
import { PublishDialog } from '@/components/publish-dialog';
import { Button } from '@/components/ui/button';
import { Segmented, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, newKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { MEME_DRAFT_KEY } from '@/lib/drafts';
import { useClubs, useMe } from '@/lib/hooks';
import { useReply } from '@/lib/use-reply';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { ReplyingTo } from '@/components/replying-to';
import { useFormat, useT } from '@/i18n/provider';
import { clubName, serverText } from '@/i18n/data';


const TEMPLATE_FOR: Partial<Record<ContentType, MemeSpec['template']>> = { meme: 'split_derby', club_comparison: 'versus', matchday_poster: 'scoreboard', reaction: 'reaction', quote: 'quote_card' };

function ClubButton({ label, club, onClick }: { label: string; club: ClubDto | undefined; onClick: () => void }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl bg-white p-2.5 pr-3 text-left ring-1 ring-line-2 transition hover:ring-ink">
      {club ? <ClubCrest club={club} size={36} /> : <span className="size-9 rounded-full bg-chalk-2" />}
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-4">{label}</span>
        <span className="block truncate text-[14px] font-bold text-ink">{club ? clubName(club, club.name, fmt.locale) : t.studio.chooseClub}</span>
      </span>
      <ChevronDown className="size-4 text-ink-3" />
    </button>
  );
}

function memeFromIdea(idea: IdeaDto, contentType: ContentType, club?: ClubDto, rival?: ClubDto, language: 'en' | 'am' = 'en'): MemeSpec {
  return {
    ...DEFAULT_MEME_SPEC,
    template: TEMPLATE_FOR[contentType] ?? 'split_derby',
    topText: idea.memeTop,
    bottomText: idea.memeBottom,
    primaryColor: club?.primaryColor ?? DEFAULT_MEME_SPEC.primaryColor,
    secondaryColor: rival?.primaryColor ?? DEFAULT_MEME_SPEC.secondaryColor,
    homeLabel: club?.shortName ?? 'US',
    awayLabel: rival?.shortName ?? 'THEM',
    font: language === 'am' ? 'noto_ethiopic' : 'anton',
  };
}

function IdeaCard({
  idea,
  index,
  result,
  ctx,
}: {
  idea: IdeaDto;
  index: number;
  result: GenerationResultDto;
  ctx: { contentType: ContentType; language: 'en' | 'am'; humorStyle: HumorStyle; club?: ClubDto; rival?: ClubDto; fixtureId: string | null; replyTo: PostRefDto | null };
}) {
  const t = useT();
  const fmt = useFormat();
  const toast = useToast();
  const router = useRouter();
  const [text, setText] = useState(idea.text);
  const [editing, setEditing] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const visual = CONTENT_TYPE_META[ctx.contentType].visual;
  const spec = useMemo(() => memeFromIdea(idea, ctx.contentType, ctx.club, ctx.rival, ctx.language), [idea, ctx]);
  const facts = result.facts.filter((f) => idea.factRefs.includes(f.id));

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: idea.title,
        contentType: ctx.contentType,
        language: ctx.language,
        body: text,
        clubId: ctx.club?.id ?? null,
        rivalClubId: ctx.rival?.id ?? null,
        fixtureId: ctx.fixtureId,
        humorStyle: ctx.humorStyle,
        meme: visual ? spec : null,
        sourceGenerationId: result.generationId,
        replyToId: ctx.replyTo?.id ?? null,
      };
      const p = projectId ? await api<ProjectDto>(`/studio/projects/${projectId}`, { method: 'PUT', body }) : await api<ProjectDto>('/studio/projects', { method: 'POST', body });
      setProjectId(p.id);
      return p.id;
    },
    onError: (e) => toast({ tone: 'error', title: t.studio.notSaved, description: errorMessage(e) }),
  });

  const openInEditor = () => {
    sessionStorage.setItem(
      MEME_DRAFT_KEY,
      JSON.stringify({ spec, title: idea.title, body: text, clubId: ctx.club?.id ?? null, rivalClubId: ctx.rival?.id ?? null, fixtureId: ctx.fixtureId, language: ctx.language, humorStyle: ctx.humorStyle, contentType: ctx.contentType, sourceGenerationId: result.generationId, replyTo: ctx.replyTo }),
    );
    router.push('/studio/meme?from=idea');
  };

  return (
    <Card className="overflow-hidden animate-rise" style={{ animationDelay: `${index * 60}ms` }}>
      {visual && <MemePreview spec={spec} className="aspect-square w-full border-b border-line" />}
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className={cn('text-[16px] font-bold text-ink', ctx.language === 'am' && 'am')}>{idea.title}</h3>
          <Badge tone={facts.length ? 'sky' : 'neutral'}>{facts.length ? t.studio.usesFacts : t.studio.fiction}</Badge>
        </div>
        {editing ? (
          <Textarea autoFocus className={cn('mt-3', ctx.language === 'am' && 'am')} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label={t.studio.editText} />
        ) : (
          <p lang={ctx.language} className={cn('mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink-2', ctx.language === 'am' && 'am text-[16px]')}>
            {text}
          </p>
        )}
        {facts.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl bg-sky-50 p-3 text-[12px] text-ink-2">
            {facts.map((f) => (
              <li key={f.id} className="flex gap-1.5">
                <Info className="mt-0.5 size-3.5 shrink-0 text-sky" />
                <span>
                  {f.text} <span className="text-ink-4">— {f.source}{f.retrievedAt ? `, ${fmt.dateTime(f.retrievedAt)}` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={editing ? <Check className="size-4" /> : <Pencil className="size-4" />} onClick={() => setEditing((v) => !v)}>
            {editing ? t.studio.done : t.common.edit}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Copy className="size-4" />}
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              toast({ tone: 'success', title: t.studio.copied });
            }}
          >
            {t.studio.copy}
          </Button>
          {visual && (
            <Button size="sm" variant="secondary" icon={<ImagePlus className="size-4" />} onClick={openInEditor}>
              {t.studio.customise}
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => save.mutateAsync().then(() => toast({ tone: 'success', title: t.studio.savedToCreations }))}>
            {projectId ? t.studio.saved : t.common.save}
          </Button>
          <Button size="sm" variant="primary" icon={<Send className="size-4" />} onClick={() => setPublishing(true)}>
            {t.common.publish}
          </Button>
        </div>
      </div>
      <PublishDialog open={publishing} onOpenChange={setPublishing} ensureProject={() => save.mutateAsync()} defaultBody={visual ? '' : text} language={ctx.language} fixtureId={ctx.fixtureId} replyTo={ctx.replyTo} />
    </Card>
  );
}

function Studio() {
  const params = useSearchParams();
  const me = useMe();
  const clubs = useClubs();
  const t = useT();
  const fmt = useFormat();
  const toast = useToast();
  const [clubId, setClubId] = useState<string | null>(null);
  const [rivalId, setRivalId] = useState<string | null>(null);
  const [picking, setPicking] = useState<'club' | 'rival' | null>(null);
  const [contextKind, setContextKind] = useState<'none' | 'fixture' | 'custom'>(params.get('fixture') ? 'fixture' : 'none');
  const [fixtureId, setFixtureId] = useState<string | null>(params.get('fixture'));
  const [note, setNote] = useState('');
  const [contentType, setContentType] = useState<ContentType>((params.get('type') as ContentType) ?? 'meme');
  const [language, setLanguage] = useState<'en' | 'am'>('en');
  const [humorStyle, setHumorStyle] = useState<HumorStyle>('savage_friendly');
  const [intensity, setIntensity] = useState<1 | 2 | 3>(2);
  const [result, setResult] = useState<GenerationResultDto | null>(null);

  useEffect(() => {
    if (!me.data) return;
    setClubId((v) => v ?? me.data.favoriteClub?.id ?? null);
    setRivalId((v) => v ?? me.data.rivalClubs[0]?.id ?? null);
    setLanguage(me.data.language);
    if (me.data.humorStyles[0]) setHumorStyle(me.data.humorStyles[0]);
    setIntensity(me.data.defaultIntensity);
  }, [me.data]);

  // Answering a shared post: its rivalry from the other side, and what to answer.
  const reply = useReply(params.get('reply'), me.data);
  const answered = useRef(false);
  useEffect(() => {
    if (!reply || !me.data || answered.current) return;
    answered.current = true;
    if (reply.clubId) setClubId(reply.clubId);
    if (reply.rivalClubId) setRivalId(reply.rivalClubId);
    setContextKind('custom');
    setNote(pick(dict, me.data.language).common.replyIdea(reply.title));
  }, [reply, me.data]);

  const club = clubs.data?.find((c) => c.id === clubId);
  const rival = clubs.data?.find((c) => c.id === rivalId);
  const fixtures = useQuery({
    queryKey: ['fixtures', 'studio', clubId],
    queryFn: () => api<FixturesResponse>(`/football/fixtures?window=all&limit=8${clubId ? `&clubId=${clubId}` : ''}`),
    enabled: contextKind === 'fixture',
  });

  const generate = useMutation({
    mutationFn: () =>
      api<GenerationResultDto>('/studio/ideas', {
        method: 'POST',
        idempotencyKey: newKey(),
        body: {
          clubId,
          rivalClubId: rivalId,
          contentType,
          language,
          humorStyle,
          intensity,
          context: contextKind === 'fixture' && fixtureId ? { kind: 'fixture', fixtureId } : contextKind === 'custom' ? { kind: 'custom', note } : { kind: 'none' },
          count: 4,
        },
      }),
    onSuccess: (r) => {
      setResult(r);
      me.refetch();
    },
    onError: (e) => toast({ tone: 'error', title: t.studio.noIdeas, description: errorMessage(e) }),
  });

  const ready = clubId && rivalId && clubId !== rivalId && (contextKind !== 'custom' || note.trim().length >= 3) && (contextKind !== 'fixture' || fixtureId);
  const ctx = { contentType, language, humorStyle, club, rival, fixtureId: contextKind === 'fixture' ? fixtureId : null, replyTo: reply?.answers ?? null };

  return (
    <div className="grid gap-6 lg:grid-cols-[400px_minmax(0,1fr)] xl:gap-8">
      <section aria-label={t.studio.settings} className="lg:sticky lg:top-20 lg:self-start">
        <div className="mb-4">
          <div className="eyebrow text-pitch">{t.studio.eyebrow}</div>
          <h1 className="display mt-1 text-[44px] text-ink">{t.studio.title}</h1>
          {reply && <ReplyingTo post={reply.post} />}
        </div>
        <Card className="space-y-5 p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-2">
            <ClubButton label={t.studio.yourSide} club={club} onClick={() => setPicking('club')} />
            <ClubButton label={t.studio.target} club={rival} onClick={() => setPicking('rival')} />
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.studio.context}</div>
            <Segmented
              ariaLabel={t.studio.context}
              size="sm"
              value={contextKind}
              onChange={setContextKind}
              options={[
                { value: 'none', label: t.studio.justBanter },
                { value: 'fixture', label: t.studio.aMatch },
                { value: 'custom', label: t.studio.myAngle },
              ]}
            />
            {contextKind === 'fixture' && (
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                {fixtures.isLoading && <Skeleton className="h-20" />}
                {fixtures.data?.availability === 'unavailable' && <p className="text-[13px] text-ink-3">{serverText(fixtures.data.message, fmt.locale)}</p>}
                {fixtures.data?.fixtures.map((f) => (
                  <button key={f.id} type="button" onClick={() => setFixtureId(f.id)} aria-pressed={fixtureId === f.id} className={cn('block w-full rounded-2xl text-left transition', fixtureId === f.id ? 'ring-2 ring-ink' : 'ring-0')}>
                    <FixtureCard f={f} compact />
                  </button>
                ))}
                {fixtures.data?.fixtures.length === 0 && <p className="text-[13px] text-ink-3">{t.studio.noMatches}</p>}
              </div>
            )}
            {contextKind === 'custom' && (
              <Textarea className="mt-3" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder={t.studio.anglePlaceholder} aria-label={t.studio.angleLabel} />
            )}
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.studio.makeA}</div>
            <div className="flex flex-wrap gap-1.5">
              {CONTENT_TYPES.map((ct) => (
                <button key={ct} type="button" aria-pressed={contentType === ct} onClick={() => setContentType(ct)} className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition', contentType === ct ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}>
                  {t.meta.contentType[ct].label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              ariaLabel={t.studio.contentLanguage}
              size="sm"
              value={language}
              onChange={setLanguage}
              options={[
                { value: 'en', label: 'English' },
                { value: 'am', label: 'አማርኛ' },
              ]}
            />
            <Segmented ariaLabel={t.studio.intensity} size="sm" value={intensity} onChange={setIntensity} options={([1, 2, 3] as const).map((i) => ({ value: i, label: t.meta.intensity[i].label }))} />
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">{t.studio.style}</div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
              {HUMOR_STYLES.map((h) => (
                <button key={h} type="button" aria-pressed={humorStyle === h} onClick={() => setHumorStyle(h)} title={t.meta.humor[h].blurb} className={cn('rounded-xl px-3 py-2 text-left text-[13px] font-semibold ring-1 transition', humorStyle === h ? 'bg-pitch text-chalk ring-pitch' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}>
                  {t.meta.humor[h].label}
                </button>
              ))}
            </div>
          </div>

          <Button variant="accent" size="lg" className="w-full" icon={<Wand2 className="size-5" />} disabled={!ready} loading={generate.isPending} onClick={() => generate.mutate()}>
            {generate.isPending ? t.studio.writing : result ? t.studio.freshIdeas : t.studio.generate}
          </Button>
          {!ready && (
            <p className="text-center text-[12px] text-ink-3">
              {!clubId || !rivalId || clubId === rivalId ? t.studio.hintPickClubs : contextKind === 'fixture' && !fixtureId ? t.studio.hintPickMatch : t.studio.hintWriteAngle}
            </p>
          )}
          {result && (
            <p className="text-center text-[12px] text-ink-3">
              {t.studio.quotaLeft(Math.max(0, result.quota.limit - result.quota.used), result.quota.limit)}
            </p>
          )}
        </Card>
      </section>

      <section aria-label={t.studio.ideas} aria-live="polite" className="min-w-0">
        {generate.isPending ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Card key={i} className="p-5">
                <Skeleton className="aspect-square w-full" />
                <Skeleton className="mt-4 h-4 w-1/2" />
                <Skeleton className="mt-2 h-3 w-full" />
                <Skeleton className="mt-2 h-3 w-4/5" />
              </Card>
            ))}
          </div>
        ) : result ? (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[17px] font-bold text-ink">
                {t.studio.takesOn(result.ideas.length, rival ? clubName(rival, rival.name, fmt.locale) : t.studio.yourRival)}
              </h2>
              <div className="flex items-center gap-2">
                {result.provider.isDevelopment && (
                  <Badge tone="gold" icon={<Database className="size-3" />}>
                    {t.studio.devWriter}
                  </Badge>
                )}
                <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />} loading={generate.isPending} onClick={() => generate.mutate()}>
                  {t.studio.regenerate}
                </Button>
              </div>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {result.ideas.map((idea, i) => (
                <IdeaCard key={idea.id} idea={idea} index={i} result={result} ctx={ctx} />
              ))}
            </div>
          </>
        ) : (
          <EmptyState
            className="lg:mt-20"
            art={<MegaphoneArt />}
            title={t.studio.emptyTitle}
            body={t.studio.emptyBody}
            action={
              <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!ready} onClick={() => generate.mutate()}>
                {t.studio.generate}
              </Button>
            }
          />
        )}
      </section>

      <Dialog open={picking !== null} onOpenChange={(o) => !o && setPicking(null)} title={picking === 'club' ? t.studio.yourSide : t.studio.theTarget} size="lg">
        <div className="pb-4">
          {clubs.data && (
            <ClubPicker
              clubs={clubs.data}
              selected={picking === 'club' ? (clubId ? [clubId] : []) : rivalId ? [rivalId] : []}
              exclude={picking === 'club' ? (rivalId ? [rivalId] : []) : clubId ? [clubId] : []}
              language={language}
              onToggle={(id) => {
                if (picking === 'club') setClubId(id);
                else setRivalId(id);
                setFixtureId(null);
                setPicking(null);
              }}
            />
          )}
        </div>
      </Dialog>
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense>
      <Studio />
    </Suspense>
  );
}
