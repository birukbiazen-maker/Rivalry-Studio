'use client';

import {
  type ClubDto,
  CONTENT_TYPE_META,
  CONTENT_TYPES,
  type ContentType,
  DEFAULT_MEME_SPEC,
  type FixturesResponse,
  type GenerationResultDto,
  HUMOR_STYLE_META,
  HUMOR_STYLES,
  type HumorStyle,
  type IdeaDto,
  INTENSITY_META,
  type MemeSpec,
  type ProjectDto,
} from '@rivalry/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, Database, ImagePlus, Info, Pencil, RefreshCw, Save, Send, Sparkles, Wand2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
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


const TEMPLATE_FOR: Partial<Record<ContentType, MemeSpec['template']>> = { meme: 'split_derby', club_comparison: 'versus', matchday_poster: 'scoreboard', reaction: 'reaction', quote: 'quote_card' };

function ClubButton({ label, club, onClick }: { label: string; club: ClubDto | undefined; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl bg-white p-2.5 pr-3 text-left ring-1 ring-line-2 transition hover:ring-ink">
      {club ? <ClubCrest club={club} size={36} /> : <span className="size-9 rounded-full bg-chalk-2" />}
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-4">{label}</span>
        <span className="block truncate text-[14px] font-bold text-ink">{club?.name ?? 'Choose a club'}</span>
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
  ctx: { contentType: ContentType; language: 'en' | 'am'; humorStyle: HumorStyle; club?: ClubDto; rival?: ClubDto; fixtureId: string | null };
}) {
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
      };
      const p = projectId ? await api<ProjectDto>(`/studio/projects/${projectId}`, { method: 'PUT', body }) : await api<ProjectDto>('/studio/projects', { method: 'POST', body });
      setProjectId(p.id);
      return p.id;
    },
    onError: (e) => toast({ tone: 'error', title: 'Not saved', description: errorMessage(e) }),
  });

  const openInEditor = () => {
    sessionStorage.setItem(
      MEME_DRAFT_KEY,
      JSON.stringify({ spec, title: idea.title, body: text, clubId: ctx.club?.id ?? null, rivalClubId: ctx.rival?.id ?? null, fixtureId: ctx.fixtureId, language: ctx.language, humorStyle: ctx.humorStyle, contentType: ctx.contentType, sourceGenerationId: result.generationId }),
    );
    router.push('/studio/meme?from=idea');
  };

  return (
    <Card className="overflow-hidden animate-rise" style={{ animationDelay: `${index * 60}ms` }}>
      {visual && <MemePreview spec={spec} className="aspect-square w-full border-b border-line" />}
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className={cn('text-[16px] font-bold text-ink', ctx.language === 'am' && 'am')}>{idea.title}</h3>
          <Badge tone={facts.length ? 'sky' : 'neutral'}>{facts.length ? 'Uses match facts' : 'Fiction'}</Badge>
        </div>
        {editing ? (
          <Textarea autoFocus className={cn('mt-3', ctx.language === 'am' && 'am')} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Edit text" />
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
                  {f.text} <span className="text-ink-4">— {f.source}{f.retrievedAt ? `, ${new Date(f.retrievedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={editing ? <Check className="size-4" /> : <Pencil className="size-4" />} onClick={() => setEditing((v) => !v)}>
            {editing ? 'Done' : 'Edit'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Copy className="size-4" />}
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              toast({ tone: 'success', title: 'Copied to clipboard' });
            }}
          >
            Copy
          </Button>
          {visual && (
            <Button size="sm" variant="secondary" icon={<ImagePlus className="size-4" />} onClick={openInEditor}>
              Customise
            </Button>
          )}
          <Button size="sm" variant="secondary" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => save.mutateAsync().then(() => toast({ tone: 'success', title: 'Saved to My creations' }))}>
            {projectId ? 'Saved' : 'Save'}
          </Button>
          <Button size="sm" variant="primary" icon={<Send className="size-4" />} onClick={() => setPublishing(true)}>
            Publish
          </Button>
        </div>
      </div>
      <PublishDialog open={publishing} onOpenChange={setPublishing} ensureProject={() => save.mutateAsync()} defaultBody={visual ? '' : text} language={ctx.language} fixtureId={ctx.fixtureId} />
    </Card>
  );
}

function Studio() {
  const params = useSearchParams();
  const me = useMe();
  const clubs = useClubs();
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
    onError: (e) => toast({ tone: 'error', title: 'No ideas this time', description: errorMessage(e) }),
  });

  const ready = clubId && rivalId && clubId !== rivalId && (contextKind !== 'custom' || note.trim().length >= 3) && (contextKind !== 'fixture' || fixtureId);
  const ctx = { contentType, language, humorStyle, club, rival, fixtureId: contextKind === 'fixture' ? fixtureId : null };

  return (
    <div className="grid gap-6 lg:grid-cols-[400px_minmax(0,1fr)] xl:gap-8">
      <section aria-label="Studio settings" className="lg:sticky lg:top-20 lg:self-start">
        <div className="mb-4">
          <div className="eyebrow text-pitch">Rivalry Studio</div>
          <h1 className="display mt-1 text-[44px] text-ink">Write the banter.</h1>
        </div>
        <Card className="space-y-5 p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-2">
            <ClubButton label="Your side" club={club} onClick={() => setPicking('club')} />
            <ClubButton label="Target" club={rival} onClick={() => setPicking('rival')} />
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">Context</div>
            <Segmented
              ariaLabel="Context"
              size="sm"
              value={contextKind}
              onChange={setContextKind}
              options={[
                { value: 'none', label: 'Just banter' },
                { value: 'fixture', label: 'A match' },
                { value: 'custom', label: 'My angle' },
              ]}
            />
            {contextKind === 'fixture' && (
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                {fixtures.isLoading && <Skeleton className="h-20" />}
                {fixtures.data?.availability === 'unavailable' && <p className="text-[13px] text-ink-3">{fixtures.data.message}</p>}
                {fixtures.data?.fixtures.map((f) => (
                  <button key={f.id} type="button" onClick={() => setFixtureId(f.id)} aria-pressed={fixtureId === f.id} className={cn('block w-full rounded-2xl text-left transition', fixtureId === f.id ? 'ring-2 ring-ink' : 'ring-0')}>
                    <FixtureCard f={f} compact />
                  </button>
                ))}
                {fixtures.data?.fixtures.length === 0 && <p className="text-[13px] text-ink-3">No matches for this club in the current window.</p>}
              </div>
            )}
            {contextKind === 'custom' && (
              <Textarea className="mt-3" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="e.g. They bought a striker who hasn’t scored since October" aria-label="Your angle" />
            )}
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">Make a…</div>
            <div className="flex flex-wrap gap-1.5">
              {CONTENT_TYPES.map((t) => (
                <button key={t} type="button" aria-pressed={contentType === t} onClick={() => setContentType(t)} className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition', contentType === t ? 'bg-ink text-chalk ring-ink' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}>
                  {CONTENT_TYPE_META[t].label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              ariaLabel="Language"
              size="sm"
              value={language}
              onChange={setLanguage}
              options={[
                { value: 'en', label: 'English' },
                { value: 'am', label: 'አማርኛ' },
              ]}
            />
            <Segmented ariaLabel="Intensity" size="sm" value={intensity} onChange={setIntensity} options={([1, 2, 3] as const).map((i) => ({ value: i, label: INTENSITY_META[i].label }))} />
          </div>

          <div>
            <div className="mb-2 text-[13px] font-semibold text-ink-2">Style</div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
              {HUMOR_STYLES.map((h) => (
                <button key={h} type="button" aria-pressed={humorStyle === h} onClick={() => setHumorStyle(h)} title={HUMOR_STYLE_META[h].blurb} className={cn('rounded-xl px-3 py-2 text-left text-[13px] font-semibold ring-1 transition', humorStyle === h ? 'bg-pitch text-chalk ring-pitch' : 'bg-white text-ink-2 ring-line hover:ring-ink-3')}>
                  {HUMOR_STYLE_META[h].label}
                </button>
              ))}
            </div>
          </div>

          <Button variant="accent" size="lg" className="w-full" icon={<Wand2 className="size-5" />} disabled={!ready} loading={generate.isPending} onClick={() => generate.mutate()}>
            {generate.isPending ? 'Writing…' : result ? 'Generate fresh ideas' : 'Generate ideas'}
          </Button>
          {result && (
            <p className="text-center text-[12px] text-ink-3">
              {Math.max(0, result.quota.limit - result.quota.used)} of {result.quota.limit} text generations left today
            </p>
          )}
        </Card>
      </section>

      <section aria-label="Ideas" aria-live="polite" className="min-w-0">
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
                {result.ideas.length} takes on {rival?.name ?? 'your rival'}
              </h2>
              <div className="flex items-center gap-2">
                {result.provider.isDevelopment && (
                  <Badge tone="gold" icon={<Database className="size-3" />}>
                    Development writer — connect an AI provider for fresh comedy
                  </Badge>
                )}
                <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />} loading={generate.isPending} onClick={() => generate.mutate()}>
                  Regenerate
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
            title="Your next viral roast starts here"
            body="Pick your side and your target, choose a format and a style, then hit Generate. You’ll get four different takes to edit, save or publish."
            action={
              <Button variant="primary" icon={<Sparkles className="size-4" />} disabled={!ready} onClick={() => generate.mutate()}>
                Generate ideas
              </Button>
            }
          />
        )}
      </section>

      <Dialog open={picking !== null} onOpenChange={(o) => !o && setPicking(null)} title={picking === 'club' ? 'Your side' : 'The target'} size="lg">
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
