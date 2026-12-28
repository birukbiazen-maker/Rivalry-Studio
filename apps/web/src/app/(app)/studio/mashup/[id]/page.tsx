'use client';

import {
  ARC_MODE,
  clipOfMoment,
  clipOfSource,
  clipsTotalMs,
  computeTimeline,
  FORMATS,
  hitAtMs,
  isFormatKey,
  type CopilotAction,
  type JobDto,
  markFromMs,
  type MashupDto,
  MAX_CLIPS,
  MIN_CLIPS,
  type MomentDto,
  moveTo,
  type RenderJobDto,
  replayOf,
  type SourceCreatedDto,
  suggested,
  swapMoment,
  type TimelineClip,
  type TimelineClipInput,
  type UpdateMashupInput,
} from '@sceneai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clapperboard, CloudOff, Film, Loader2, Pencil, Scissors, Sparkles } from 'lucide-react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonLink } from '@/components/ui/button';
import { Segmented } from '@/components/ui/form';
import { Card, ProgressBar, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api, ApiError, newKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useMe } from '@/lib/hooks';
import { sendVideo, stopVideo } from '@/lib/video-uploads';
import { useFormat, useT } from '@/i18n/provider';
import { serverText } from '@/i18n/data';
import { ClipInspector } from './clip-inspector';
import { CommentaryBar } from './commentary';
import { Copilot, type CopilotAsk } from './copilot';
import { LanguageField } from './language';
import { Direction } from './direction';
import { MomentDialog, MomentPicker, ReactionPicker, useReactions } from './moments';
import { MashupPlayer } from './player';
import { MashupSettingsPanel } from './settings';
import { spokenOver, unspoken } from './speech';
import { asClip, makeClock, mashupKey, takeMashup, useChoices, useTimeline } from './state';
import { TimelineTrack } from './timeline';
import { type VideoActions, Videos } from './videos';

const STEPS = ['videos', 'direction', 'edit'] as const;
type Step = (typeof STEPS)[number];
const ACTIVE = new Set(['QUEUED', 'RUNNING', 'CANCEL_REQUESTED']);
const working = (m: MashupDto | undefined) => !!m && (m.sources.some((s) => s.status === 'preparing') || (!!m.planJob && ACTIVE.has(m.planJob.status)) || (!!m.voiceJob && ACTIVE.has(m.voiceJob.status)) || (!!m.copilot.job && ACTIVE.has(m.copilot.job.status)));

export default function MashupPage() {
  const { id } = useParams<{ id: string }>();
  // One question for the whole page while something is being worked on: a stream for each
  // video would use up the browser's connections.
  const mashup = useQuery({ queryKey: mashupKey(id), queryFn: () => api<MashupDto>(`/mashups/${id}`), refetchInterval: (q) => (working(q.state.data) ? 2000 : false) });
  if (mashup.error && !mashup.data) return <ErrorState error={mashup.error} onRetry={() => mashup.refetch()} />;
  if (!mashup.data) return <Skeleton className="mx-auto h-[70vh] max-w-6xl rounded-[28px]" />;
  return (
    <Suspense>
      <Editor key={id} mashup={mashup.data} refetch={() => void mashup.refetch()} />
    </Suspense>
  );
}

function Editor({ mashup, refetch }: { mashup: MashupDto; refetch: () => void }) {
  const id = mashup.id;
  const all = useT();
  const t = all.mashup;
  const fmt = useFormat();
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const me = useMe();

  const asked = params.get('step') as Step | null;
  const step: Step = asked && STEPS.includes(asked) ? asked : mashup.clips.length ? 'edit' : 'videos';
  const go = useCallback((to: Step) => router.replace(`${pathname}?step=${to}`, { scroll: false }), [router, pathname]);

  const onError = useCallback(
    (e: unknown) => {
      const upgrade = e instanceof ApiError && ['insufficient_credits', 'plan_limit', 'source_too_long', 'source_too_big', 'storage_full'].includes(e.code);
      toast({ tone: 'error', title: t.didntWork, description: errorMessage(e), action: upgrade ? { label: all.videoEditor.getCredits, onClick: () => router.push('/billing') } : undefined });
    },
    [all, router, t, toast],
  );
  const take = useCallback((m: MashupDto) => takeMashup(qc, m), [qc]);
  const timeline = useTimeline(mashup);
  const { clips, change } = timeline;
  const { settings, choices, change: choose, send: sendChoices } = useChoices(mashup, onError);

  const sources = useMemo(() => new Map(mashup.sources.map((s) => [s.id, s])), [mashup.sources]);
  const moments = useMemo(() => new Map(mashup.sources.flatMap((s) => s.moments.map((m) => [m.id, m] as const))), [mashup.sources]);
  const planning = !!mashup.planJob && ACTIVE.has(mashup.planJob.status);
  const thinking = mashup.copilot.job && ACTIVE.has(mashup.copilot.job.status) ? mashup.copilot.job : null;
  /** The clips are being changed by somebody else: hands off until they are done. */
  const locked = planning || !!thinking;
  const speaking = !!mashup.voiceJob && ACTIVE.has(mashup.voiceJob.status);
  const spoken = useMemo(() => spokenOver(clips, mashup.voices, settings.voiceEnabled), [clips, mashup.voices, settings.voiceEnabled]);
  const missing = settings.voiceEnabled ? unspoken(clips, mashup.voices) : 0;
  const reactions = useReactions(clips, mashup.sources);

  /* ------------------------------------------------- watching and picking */

  const [clock] = useState(makeClock);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'clip' | 'video'>('clip');
  const [openMoment, setOpenMoment] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ index: number; replacing: boolean } | null>(null);
  const [reacting, setReacting] = useState(false);
  /** The clip whose spot to look at is being picked on the preview. */
  const [aiming, setAiming] = useState<string | null>(null);
  const layout = useMemo(() => computeTimeline(clips), [clips]);
  const index = clips.findIndex((c) => c.id === selected);
  const clip = clips[index];
  const latest = useRef({ clips, layout });
  latest.current = { clips, layout };

  // The clips changed under it: the preview can't be past the end, and the one picked may be gone.
  useEffect(() => {
    if (clock.get() > layout.totalMs) clock.jump(Math.max(0, layout.totalMs - 100));
  }, [layout, clock]);
  useEffect(() => {
    if (step === 'edit') return;
    setPlaying(false);
    setAiming(null);
  }, [step]);
  useEffect(() => {
    if (playing || aiming !== selected) setAiming(null);
  }, [playing, selected, aiming]);
  // The clip being changed is the one to see, wherever it went.
  useEffect(() => {
    const e = layout.entries[index];
    if (!playing && e && (clock.get() < e.startMs || clock.get() >= e.endMs)) clock.jump(e.startMs + e.overlapMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, selected]);

  const select = useCallback(
    (clipId: string, at?: 'start' | 'end') => {
      setSelected(clipId);
      setTab('clip');
      setPlaying(false);
      const { clips, layout } = latest.current;
      const i = clips.findIndex((c) => c.id === clipId);
      const e = layout.entries[i];
      if (!e) return;
      // Past the transition into it, so the clip itself is what shows.
      const from = e.startMs + e.overlapMs;
      if (at === 'end') clock.jump(Math.max(from, e.endMs - 40));
      else if (at === 'start' || clock.get() < from || clock.get() >= e.endMs) clock.jump(from);
    },
    [clock],
  );
  const insert = (made: TimelineClipInput, at: number) => {
    if (clips.length >= MAX_CLIPS) return toast({ tone: 'info', title: t.clipLimit(MAX_CLIPS) });
    const next = asClip(made);
    change([...clips.slice(0, at), next, ...clips.slice(at)]);
    setSelected(next.id);
    setTab('clip');
  };
  const addMoment = (m: MomentDto) => {
    const long = sources.get(m.sourceId)?.durationMs;
    if (!long) return;
    insert(clipOfMoment(m, long), clips.length);
    toast({ tone: 'success', title: t.added, action: step === 'edit' ? undefined : { label: t.steps.edit, onClick: () => go('edit') } });
  };
  const edit = (next: TimelineClip, gesture?: string) => {
    change((now) => now.map((c) => (c.id === next.id ? next : c)), gesture);
    // A change of length or place shows where it starts.
    setPlaying(false);
  };

  /** Shows a clip at the moment its effect or mark is on, `at` ms into it. */
  const show = (clipId: string, at: number) => {
    const { clips, layout } = latest.current;
    const i = clips.findIndex((c) => c.id === clipId);
    const e = layout.entries[i];
    if (e) clock.jump(Math.max(e.startMs + e.overlapMs, Math.min(e.endMs - 40, e.startMs + at)));
  };
  const react = (stretch: MomentDto, after: number) => {
    const long = sources.get(stretch.sourceId)?.durationMs;
    if (!long) return;
    insert({ ...clipOfMoment(stretch, long), role: 'reaction' }, after + 1);
    toast({ tone: 'success', title: t.reacted });
  };

  /* ------------------------------------------------------ the server's part */

  /** Anything that also touches the clips: what was changed by hand goes first. */
  const act = async (work: () => Promise<MashupDto>) => {
    try {
      if (!(await timeline.save())) return false;
      take(await work());
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };
  const quick = async (work: () => Promise<MashupDto>) => {
    try {
      take(await work());
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };
  const send = (made: SourceCreatedDto, file: File) => {
    take(made.mashup);
    const source = made.mashup.sources.find((s) => s.id === made.sourceId);
    if (source) sendVideo(id, source, file, take);
  };
  // Several files are announced one after another: each answer is the whole list.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const videoActions: VideoActions = {
    addYoutube: (url) => quick(() => api<MashupDto>(`/mashups/${id}/sources/youtube`, { method: 'POST', body: { url } })),
    addFile: (file, as) => {
      queue.current = queue.current.then(async () => {
        try {
          send(await api<SourceCreatedDto>(`/mashups/${id}/sources`, { method: 'POST', body: { ...as, name: file.name, bytes: file.size, rights: true } }), file);
        } catch (e) {
          onError(e);
        }
      });
    },
    attach: (s, file) =>
      void (async () => {
        try {
          if (!(await timeline.save())) return;
          stopVideo(s.id);
          send(await api<SourceCreatedDto>(`/mashups/${id}/sources/${s.id}/file`, { method: 'POST', body: { name: file.name, bytes: file.size, rights: true } }), file);
        } catch (e) {
          onError(e);
        }
      })(),
    goOn: (s, file) => sendVideo(id, s, file, take),
    retry: (sid) => void quick(() => api<MashupDto>(`/mashups/${id}/sources/${sid}/retry`, { method: 'POST' })),
    rename: (sid, title) => void quick(() => api<MashupDto>(`/mashups/${id}/sources/${sid}`, { method: 'PATCH', body: { title } })),
    setRole: (sid, role) => void quick(() => api<MashupDto>(`/mashups/${id}/sources/${sid}`, { method: 'PATCH', body: { role } })),
    move: (sid, by) => {
      const ids = mashup.sources.map((s) => s.id);
      const at = ids.indexOf(sid);
      void quick(() => api<MashupDto>(`/mashups/${id}/sources/order`, { method: 'PUT', body: { sourceIds: moveTo(ids, at, at + by) } }));
    },
    remove: (sid) => {
      stopVideo(sid);
      void act(() => api<MashupDto>(`/mashups/${id}/sources/${sid}`, { method: 'DELETE' }));
    },
    say: (message) => toast({ tone: 'info', title: message }),
  };
  const saveMoment = async (m: MomentDto, patch: object) => {
    const put = (next: Partial<MomentDto>) =>
      qc.setQueryData<MashupDto>(mashupKey(id), (now) => now && { ...now, sources: now.sources.map((s) => (s.id === m.sourceId ? { ...s, moments: s.moments.map((x) => (x.id === m.id ? { ...x, ...next } : x)) } : s)) });
    put(patch);
    try {
      const { thumbnail: _kept, ...next } = await api<MomentDto>(`/mashups/${id}/moments/${m.id}`, { method: 'PATCH', body: patch });
      put(next);
    } catch (e) {
      put(m);
      onError(e);
    }
  };

  const plan = useMutation({
    mutationFn: async () => {
      await sendChoices();
      if (!(await timeline.save())) return null;
      return api<JobDto>(`/mashups/${id}/plan`, { method: 'POST', idempotencyKey: newKey() });
    },
    onSuccess: (job) => job && qc.setQueryData<MashupDto>(mashupKey(id), (now) => now && { ...now, planJob: job }),
    onError,
  });
  // The plan came in, or didn't: whoever is still here is taken to it.
  const wasPlanning = useRef(planning);
  useEffect(() => {
    if (wasPlanning.current && !planning) {
      void me.refetch();
      if (mashup.planJob?.status !== 'FAILED' && mashup.clips.length) {
        clock.jump(0);
        setSelected(null);
        go('edit');
        toast({ tone: 'success', title: t.planReady });
      }
    }
    wasPlanning.current = planning;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planning]);

  /** Asks the copilot. An AI's answer comes later (`thinking`), the app's own is there at once. */
  const ask = useMutation({
    mutationFn: async ({ what, clipId }: { what: CopilotAsk; clipId: string | null }) => {
      setPlaying(false);
      await sendChoices();
      if (!(await timeline.save())) return false;
      const next = await api<MashupDto>(`/mashups/${id}/copilot`, { method: 'POST', body: { ...what, clipId: clipId && timeline.serverId(clipId) }, idempotencyKey: newKey() });
      take(next);
      if (!next.copilot.job) arrived(next);
      return true;
    },
  });
  /** What the copilot changed is there to be seen. */
  const arrived = (m: MashupDto) => {
    const answer = m.copilot.messages.at(-1);
    if (!answer?.canUndo) return;
    if (answer.notes.some((n) => n.what === 'planned')) {
      void me.refetch();
      clock.jump(0);
      setSelected(null);
      if (m.clips.length) go('edit');
    }
  };
  const wasThinking = useRef(!!thinking);
  useEffect(() => {
    if (wasThinking.current && !thinking) {
      void me.refetch();
      arrived(mashup);
    }
    wasThinking.current = !!thinking;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thinking]);
  // A clip that was picked before it was saved has another name in the copilot's timeline.
  useEffect(() => {
    if (!selected || clips.some((c) => c.id === selected)) return;
    const saved = timeline.serverId(selected);
    if (saved !== selected && clips.some((c) => c.id === saved)) setSelected(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips]);

  const speak = useMutation({
    mutationFn: async (clipIds?: string[]) => {
      await sendChoices();
      if (!(await timeline.save())) return null;
      return api<JobDto>(`/mashups/${id}/voices`, { method: 'POST', body: { clipIds: clipIds?.map(timeline.serverId) }, idempotencyKey: newKey() });
    },
    onSuccess: (job) => job && qc.setQueryData<MashupDto>(mashupKey(id), (now) => now && { ...now, voiceJob: job }),
    onError,
  });
  const wasSpeaking = useRef(speaking);
  useEffect(() => {
    if (wasSpeaking.current && !speaking) void me.refetch();
    wasSpeaking.current = speaking;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speaking]);

  const render = useMutation({
    mutationFn: async () => {
      setPlaying(false);
      await sendChoices();
      if (!(await timeline.save())) return null;
      return api<RenderJobDto>(`/mashups/${id}/render`, { method: 'POST', idempotencyKey: newKey() });
    },
    onSuccess: (r) => r && router.push(`/studio/mashup/${id}/render/${r.id}`),
    onError,
  });
  const rendering = mashup.latestRender && ACTIVE.has(mashup.latestRender.status) ? mashup.latestRender : null;

  // A ready-made format has its own idea of what goes well together.
  const mode = isFormatKey(choices.format) ? ARC_MODE[FORMATS[choices.format].arc] : choices.mode;
  const totalMs = clipsTotalMs(clips);
  const cost = Math.max(1, Math.ceil(totalMs / 15_000)) * mashup.costs.renderPer15s + missing * mashup.costs.voice;
  const tooLong = totalMs > mashup.limits.videoSeconds * 1000;
  const tooFew = clips.length < MIN_CLIPS;
  const wish = async (what: CopilotAsk, clipId: string | null) => {
    try {
      return await ask.mutateAsync({ what, clipId });
    } catch (e) {
      onError(e);
      return false;
    }
  };
  const languageField = <LanguageField mashup={mashup} clips={clips} disabled={locked || ask.isPending} onChange={(language) => void wish({ action: 'language', language }, null)} />;
  const copilot = (
    <Copilot
      mashup={mashup}
      job={thinking}
      clip={step === 'edit' && clip ? { id: clip.id, number: index + 1 } : null}
      starting={ask.isPending}
      locked={planning}
      renderCost={tooFew || tooLong || rendering ? null : cost}
      onAsk={wish}
      onUndo={(messageId) => void act(() => api<MashupDto>(`/mashups/${id}/copilot/${messageId}/undo`, { method: 'POST' }))}
      onStop={() => thinking && void api(`/jobs/${thinking.id}/cancel`, { method: 'POST' }).then(refetch, onError)}
      onClip={(n) => clips[n - 1] && select(clips[n - 1]!.id, 'start')}
      onRender={() => render.mutate()}
      onRecord={() => go('videos')}
    />
  );
  const opened = openMoment ? (moments.get(openMoment) ?? null) : null;
  const canRemoveWatermark = !!me.data && me.data.plan.code !== 'free';
  const premiumVoices = !!me.data && ['creator_pro', 'community'].includes(me.data.plan.code);
  const long = clip ? (sources.get(clip.sourceId)?.durationMs ?? 0) : 0;
  const moment = clip?.momentId ? moments.get(clip.momentId) : undefined;
  const reaction = reactions.find((r) => r.index === index);

  return (
    <div className="mx-auto max-w-6xl pb-24">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <div className="eyebrow text-pitch">{t.title}</div>
          <Title value={mashup.title} label={t.nameOf} onSave={(title) => void quick(() => api<MashupDto>(`/mashups/${id}`, { method: 'PATCH', body: { title } satisfies UpdateMashupInput }))} />
        </div>
        <div className="flex items-center gap-3">
          {step === 'edit' && clips.length > 0 && (
            <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-3" role="status" data-testid="save-state" data-state={timeline.saveState}>
              {timeline.saveState === 'failed' ? <CloudOff className="size-4 text-danger" aria-hidden /> : timeline.saveState === 'saved' ? <Check className="size-4 text-pitch" aria-hidden /> : <Loader2 className="size-4 animate-spin" aria-hidden />}
              {timeline.saveState === 'failed' ? (
                <button type="button" className="underline" onClick={() => void timeline.save()}>
                  {t.saveAgain}
                </button>
              ) : timeline.saveState === 'saved' ? (
                t.saved
              ) : (
                t.saving
              )}
            </span>
          )}
          {rendering ? (
            <ButtonLink href={`/studio/mashup/${id}/render/${rendering.id}`} variant="secondary" icon={<Loader2 className="size-4 animate-spin" />}>
              {t.watchProgress}
            </ButtonLink>
          ) : clips.length === 0 ? null : (
            <Button
              variant="accent"
              icon={<Clapperboard className="size-4" />}
              disabled={tooFew || tooLong || locked}
              title={tooLong ? t.tooLong(mashup.limits.videoSeconds) : tooFew ? t.tooFew : locked ? t.planning : undefined}
              loading={render.isPending}
              onClick={() => render.mutate()}
            >
              {t.render(cost)}
            </Button>
          )}
        </div>
      </header>

      <Segmented<Step> ariaLabel={t.stepsLabel} value={step} onChange={go} options={STEPS.map((s, i) => ({ value: s, label: `${i + 1}. ${t.steps[s]}` }))} className="mb-6 w-full sm:w-auto" />

      {mashup.planJob && (planning || mashup.planJob.status === 'FAILED') && (
        <Card className={cn('mb-6 p-5', !planning && 'bg-danger-50')} aria-live="polite" data-testid="plan-job">
          <div className="flex items-center gap-2 text-[15px] font-bold text-ink">
            {planning ? <Sparkles className="size-5 text-pitch" aria-hidden /> : <CloudOff className="size-5 text-danger" aria-hidden />}
            {planning ? t.planning : t.planFailed}
          </div>
          {planning && <ProgressBar value={Math.max(4, mashup.planJob.progress)} label={t.planning} className="mt-3" />}
          <p className="mt-2 text-[13.5px] text-ink-3">{serverText(planning ? mashup.planJob.message : mashup.planJob.error, fmt.locale)}</p>
        </Card>
      )}

      {step === 'videos' && (
        <>
          <Videos mashup={mashup} act={videoActions} onMoment={(m) => setOpenMoment(m.id)} />
          {mashup.sources.length > 0 && (
            <div className="mt-6 flex justify-end">
              <Button size="lg" onClick={() => go('direction')}>
                {t.next}: {t.steps.direction}
              </Button>
            </div>
          )}
        </>
      )}
      {step === 'direction' && mashup.sources.some((s) => s.status === 'ready') && <div className="mx-auto mb-7 max-w-3xl">{copilot}</div>}
      {step === 'direction' && <Direction mashup={mashup} choices={choices} hasClips={clips.length > 0} busy={locked} starting={plan.isPending} languageField={languageField} onChange={(c, s) => choose({ choices: c, ...(s ? { settings: s } : {}) })} onMake={() => plan.mutate()} onByHand={() => go('edit')} />}

      {step === 'edit' &&
        (clips.length === 0 ? (
          <EmptyState
            art={<Scissors className="size-9 text-ink-4" aria-hidden />}
            title={t.noClips}
            body={t.noClipsBody}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="accent" onClick={() => go('direction')}>
                  {t.pickDirection}
                </Button>
                <Button variant="secondary" disabled={locked || !mashup.sources.some((s) => s.status === 'ready')} onClick={() => setPicking({ index: 0, replacing: false })}>
                  {t.addClip}
                </Button>
              </div>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 space-y-5">
              {mashup.storyline && (
                <p className="rounded-2xl bg-lime-50 px-4 py-3 text-[14px] text-ink ring-1 ring-lime/60">
                  <span className="font-bold">{t.theJoke}: </span>
                  <bdi lang={mashup.language}>{mashup.storyline}</bdi>
                </p>
              )}
              <MashupPlayer
                clips={clips}
                sources={sources}
                settings={settings}
                voices={mashup.voices}
                language={mashup.language}
                clock={clock}
                playing={playing}
                aim={
                  clip && aiming === clip.id
                    ? {
                        clip,
                        onSpot: (spot) => change((now) => now.map((c) => (c.id === clip.id ? { ...c, spot } : c)), `spot-${clip.id}`),
                        onDone: () => {
                          setAiming(null);
                          show(clip.id, (clip.mark === 'none' ? hitAtMs(clip) : markFromMs(clip)) + 200);
                          document.getElementById('clip-aim')?.focus({ preventScroll: true });
                        },
                      }
                    : null
                }
                onPlaying={setPlaying}
                onStale={refetch}
              />
              <TimelineTrack
                clips={clips}
                sources={sources}
                moments={moments}
                spoken={spoken}
                selected={selected}
                onSelect={select}
                onChange={change}
                onAdd={() => setPicking({ index: index >= 0 ? index + 1 : clips.length, replacing: false })}
                onReact={mashup.sources.some((s) => s.type === 'recording' && s.status === 'ready') ? () => setReacting(true) : null}
                clock={clock}
                playing={playing}
                undo={timeline}
                disabled={locked}
              />
              {copilot}
              <CommentaryBar mashup={mashup} spoken={spoken} missing={missing} busy={speaking} starting={speak.isPending} disabled={locked} onSpeak={() => speak.mutate(undefined)} />
              {(tooLong || tooFew) && (
                <p role="alert" className="text-[13px] font-semibold text-danger">
                  {tooLong ? t.tooLong(mashup.limits.videoSeconds) : t.tooFew}
                </p>
              )}
              {mashup.latestRender?.output && (
                <ButtonLink href={`/studio/mashup/${id}/render/${mashup.latestRender.id}`} variant="secondary" icon={<Film className="size-4" />}>
                  {t.lastVideo}
                </ButtonLink>
              )}
            </div>
            <Card className="h-fit p-5">
              <Segmented ariaLabel={t.steps.edit} size="sm" value={tab} onChange={setTab} options={[{ value: 'clip', label: t.clipTab }, { value: 'video', label: t.videoTab }]} className="mb-5" />
              {tab === 'video' ? (
                <MashupSettingsPanel settings={settings} style={choices.style} onChange={(s) => choose({ settings: s })} onStyle={(style) => choose({ choices: { style } })} canRemoveWatermark={canRemoveWatermark} premiumVoices={premiumVoices} natural={mashup.ai.speaks} language={mashup.language} languageField={languageField} />
              ) : clip ? (
                <ClipInspector
                  key={clip.id}
                  clip={clip}
                  index={index}
                  count={clips.length}
                  source={sources.get(clip.sourceId)}
                  moment={moment}
                  comedy={choices.comedy}
                  style={choices.style}
                  two={choices.voices === 'two'}
                  language={mashup.language}
                  disabled={locked}
                  onChange={edit}
                  speech={{
                    on: settings.voiceEnabled,
                    line: spoken.find((l) => l.clipId === clip.id),
                    cost: mashup.costs.voice,
                    busy: speaking || speak.isPending,
                    onSpeak: () => speak.mutate([clip.id]),
                    onSwitchOn: () => choose({ settings: { voiceEnabled: true } }),
                  }}
                  act={{
                    move: (by) => change(moveTo(clips, index, index + by)),
                    duplicate: () => insert(clip, index + 1),
                    remove: () => {
                      change(clips.filter((c) => c.id !== clip.id));
                      setSelected(clips[index + 1]?.id ?? clips[index - 1]?.id ?? null);
                    },
                    swap: () => setPicking({ index, replacing: true }),
                    suggest:
                      moment && long
                        ? () => {
                            const next = suggested(clip, moment, long);
                            edit(next);
                            show(clip.id, hitAtMs(next) + 200);
                            toast({ tone: 'info', title: t.suggested });
                          }
                        : null,
                    replay: long && !clip.replay ? () => insert(replayOf(clip, moment ?? null, long), index + 1) : null,
                    react: reaction ? () => react(reaction.stretch, index) : null,
                    aim: () => {
                      if (aiming) return setAiming(null);
                      setPlaying(false);
                      show(clip.id, hitAtMs(clip));
                      setAiming(clip.id);
                    },
                    aiming: aiming === clip.id,
                  }}
                />
              ) : (
                <p className="py-6 text-center text-[14px] text-ink-3">{t.pickClip}</p>
              )}
            </Card>
          </div>
        ))}

      <MomentDialog
        moment={opened}
        source={opened ? sources.get(opened.sourceId) : undefined}
        onClose={() => setOpenMoment(null)}
        onSave={(patch) => opened && void saveMoment(opened, patch)}
        onAdd={
          locked
            ? null
            : () => {
                if (opened) addMoment(opened);
                setOpenMoment(null);
              }
        }
      />
      <ReactionPicker
        open={reacting}
        onClose={() => setReacting(false)}
        places={reactions}
        clips={clips}
        sources={sources}
        moments={moments}
        onPut={(m, after) => {
          setReacting(false);
          react(m, after);
        }}
      />
      <MomentPicker
        open={!!picking}
        onClose={() => setPicking(null)}
        clips={clips}
        index={picking?.index ?? 0}
        replacing={!!picking?.replacing}
        sources={mashup.sources}
        mode={mode}
        onPick={(m) => {
          const long = sources.get(m.sourceId)?.durationMs;
          const at = picking!;
          setPicking(null);
          if (!long) return;
          if (at.replacing) change(clips.map((c, i) => (i === at.index ? swapMoment(c, m, long) : c)));
          else insert(clipOfMoment(m, long), at.index);
        }}
        onPart={(s) => {
          const at = picking!;
          setPicking(null);
          if (s.durationMs) insert(clipOfSource(s.id, s.durationMs), at.index);
        }}
      />
    </div>
  );
}

/** The mashup's name, changed in place. */
function Title({ value, label, onSave }: { value: string; label: string; onSave: (title: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => {
    const next = text.trim();
    if (!next) setText(value);
    else if (next !== value) onSave(next);
  };
  return (
    <div className="group/title relative -ml-2 flex max-w-full items-center">
      <input
        aria-label={label}
        value={text}
        maxLength={80}
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="w-full truncate rounded-xl bg-transparent py-1 pl-2 pr-8 text-[24px] font-black tracking-tight text-ink transition hover:bg-ink/[0.05] focus:bg-paper sm:text-[30px]"
      />
      <Pencil className="pointer-events-none absolute right-2.5 size-4 text-ink-4 transition group-hover/title:text-ink-2 group-focus-within/title:opacity-0" aria-hidden />
    </div>
  );
}
