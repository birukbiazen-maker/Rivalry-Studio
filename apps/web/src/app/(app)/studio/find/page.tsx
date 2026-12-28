'use client';

import { type FixturesResponse, type MashupDto, MAX_SEARCH, type OwnFindsDto, type Paginated, type ProjectDto, VIDEO_LENGTHS, type VideoLength, type YoutubeFindsDto } from '@sceneai/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, FileVideo, Link2, Plus, Search, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useRef, useState } from 'react';
import { Button, ButtonLink, IconButton } from '@/components/ui/button';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { Card, Skeleton } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { errorMessage, useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useClubs, useDebounced, useMe } from '@/lib/hooks';
import { clubName, fixtureSides } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { mashupKey } from '../mashup/[id]/state';
import { IDEAS } from './ideas';
import { OwnMoment, YoutubeVideo } from './results';

/** What is being added: a video of one's own from another mashup, or a link. */
type Adding = { key: string; path: 'copy'; body: { sourceId: string } } | { key: string; path: 'youtube'; body: { url: string } };
interface Asked {
  q: string;
  length: VideoLength;
  reusable: boolean;
}

const Chip = ({ children, on, onClick }: { children: ReactNode; on: boolean; onClick: () => void }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={`shrink-0 rounded-full px-3.5 py-2 text-[13px] font-semibold ring-1 transition ${on ? 'bg-ink text-chalk ring-ink' : 'bg-paper text-ink-2 ring-line-2 hover:ring-ink-3'}`}>
    {children}
  </button>
);
const Chips = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <div className="mb-2 text-[13px] font-semibold text-ink-2">{label}</div>
    <div role="group" aria-label={label} className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-px sm:mx-0 sm:flex-wrap sm:px-0">
      {children}
    </div>
  </div>
);

function FindVideos() {
  const all = useT();
  const t = all.find;
  const fmt = useFormat();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const me = useMe();
  const clubs = useClubs();

  const target = params.get('for') || null;
  // A search on YouTube lives in the address, so that coming back from a video shows it again.
  const lengthParam = params.get('length') as VideoLength;
  const asked: Asked | null = (params.get('q') ?? '').trim().length >= 2 ? { q: params.get('q')!.trim().slice(0, MAX_SEARCH), length: VIDEO_LENGTHS.includes(lengthParam) ? lengthParam : 'any', reusable: params.get('reusable') === '1' } : null;
  const [q, setQ] = useState(asked?.q ?? '');
  const [length, setLength] = useState<VideoLength>(asked?.length ?? 'any');
  const [reusable, setReusable] = useState(asked?.reusable ?? false);
  const [link, setLink] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  /** Waiting for a mashup to be chosen. */
  const [waiting, setWaiting] = useState<Adding | null>(null);
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const typed = q.trim();
  const term = useDebounced(typed);

  const go = (next: { target?: string | null; asked?: Asked | null }) => {
    const [to, a] = [next.target === undefined ? target : next.target, next.asked === undefined ? asked : next.asked];
    const search = new URLSearchParams({ ...(to ? { for: to } : {}), ...(a ? { q: a.q, ...(a.length !== 'any' ? { length: a.length } : {}), ...(a.reusable ? { reusable: '1' } : {}) } : {}) });
    router.replace(`${pathname}${search.size ? `?${search}` : ''}`, { scroll: false });
  };

  const mashup = useQuery({ queryKey: mashupKey(target ?? ''), queryFn: () => api<MashupDto>(`/mashups/${target}`), enabled: !!target, retry: false });
  const own = useQuery({
    queryKey: ['find-own', target, term],
    queryFn: () => api<OwnFindsDto>(`/discovery/mine?${new URLSearchParams({ q: term, ...(target ? { for: target } : {}) })}`),
    placeholderData: keepPreviousData,
  });
  const here = own.data?.youtube.here;
  const youtube = useQuery({
    queryKey: ['find-youtube', target, asked],
    queryFn: () => api<YoutubeFindsDto>('/discovery/youtube', { method: 'POST', body: { ...asked!, ...(target ? { for: target } : {}) } }),
    enabled: !!here && !!asked,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const matches = useQuery({ queryKey: ['fixtures', 'find'], queryFn: () => api<FixturesResponse>('/football/fixtures?window=recent&limit=12'), staleTime: 300_000 });

  const full = !!mashup.data && mashup.data.sources.length >= mashup.data.limits.sources;
  const add = useMutation({
    mutationFn: ({ to, what }: { to: string; what: Adding }) => api<MashupDto>(`/mashups/${to}/sources/${what.path}`, { method: 'POST', body: what.body }),
    onSuccess: (m, { what }) => {
      qc.setQueryData(mashupKey(m.id), m);
      toast({ tone: 'success', title: what.path === 'copy' ? t.added : t.addedLink });
      if (what.key === 'paste') setLink('');
    },
    onError: (e) => toast({ tone: 'error', title: t.notAdded, description: errorMessage(e) }),
    // Also after a refusal: it may be there already. YouTube isn't asked again for this, the server remembers.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['find-own'] });
      void qc.invalidateQueries({ queryKey: ['find-youtube'] });
    },
  });
  const addTo = (to: string, what: Adding) => add.mutate({ to, what });
  const start = (what: Adding) => {
    if (target && mashup.data) return addTo(target, what);
    setWaiting(what);
    setChoosing(true);
  };
  const chosen = (id: string) => {
    setChoosing(false);
    go({ target: id });
    if (waiting) addTo(id, waiting);
    setWaiting(null);
  };
  const busy = (key: string) => add.isPending && add.variables.what.key === key;
  const blocked = add.isPending || (!!target && (full || mashup.isPending));

  const look = (words: string) => {
    setQ(words);
    setPlaying(null);
  };
  const searchYoutube = () => (typed.length >= 2 ? go({ asked: { q: typed, length, reusable } }) : box.current?.focus());
  const filter = (next: Partial<Asked>) => {
    if (next.length !== undefined) setLength(next.length);
    if (next.reusable !== undefined) setReusable(next.reusable);
  };

  const mine = [me.data?.favoriteClub, ...(me.data?.rivalClubs ?? [])].flatMap((c) => (c ? [clubName(clubs.data?.find((x) => x.id === c.id) ?? { ...c, nameAm: null }, c.name, fmt.locale)] : []));
  // Sample fixtures are for trying the app out: nobody played them.
  const played = matches.data && !matches.data.source?.isSample ? matches.data.fixtures.filter((f) => f.status === 'FINISHED' && !f.source.isSample).slice(0, 6) : [];
  const games = played.map((f) => fixtureSides(f, fmt.locale)).map((s) => t.match(s.home, s.away));

  const yt = own.data?.youtube;
  const used = Math.max(yt?.used ?? 0, youtube.data?.used ?? 0);
  const left = Math.max(0, (yt?.limit ?? 0) - used);
  // What is on the page answers another search than the one in the box.
  const other = !asked || asked.q !== typed || asked.length !== length || asked.reusable !== reusable;
  const found = own.data;

  return (
    <div className="space-y-8">
      <div>
        <div className="eyebrow text-pitch">{t.eyebrow}</div>
        <h1 className="display mt-1 text-[44px] text-ink sm:text-[56px]">{t.title}</h1>
        <p className="mt-2 max-w-2xl text-[15px] text-ink-3">{t.intro}</p>
      </div>

      {target && (
        <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4" data-testid="find-target">
          {mashup.error ? (
            <p className="min-w-0 flex-1 text-[14px] font-semibold text-danger">{errorMessage(mashup.error)}</p>
          ) : !mashup.data ? (
            <Skeleton className="h-10 flex-1" />
          ) : (
            <div className="min-w-0 flex-1 basis-60">
              <p className="break-words text-[15px] font-bold text-ink">{t.addingTo(mashup.data.title)}</p>
              <p className="text-[13px] text-ink-3">{full ? t.full : t.room(mashup.data.sources.length, mashup.data.limits.sources)}</p>
            </div>
          )}
          <Button size="sm" variant="ghost" onClick={() => setChoosing(true)}>
            {t.another}
          </Button>
          {mashup.data && (
            <ButtonLink size="sm" href={`/studio/mashup/${target}?step=videos`} iconRight={<ArrowRight className="size-4" aria-hidden />}>
              {t.openMashup}
            </ButtonLink>
          )}
        </Card>
      )}

      <div className="space-y-5">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (here && left > 0 && typed.length >= 2) {
              searchYoutube();
              // With nothing of one's own to see first, straight to where the answer comes.
              if (!found?.moments.length) document.getElementById('find-youtube')?.scrollIntoView({ block: 'start' });
            }
            box.current?.blur();
          }}
          className="relative max-w-3xl"
        >
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-4" aria-hidden />
          <input
            ref={box}
            value={q}
            maxLength={MAX_SEARCH}
            onChange={(e) => look(e.target.value)}
            placeholder={t.placeholder}
            aria-label={t.label}
            enterKeyHint="search"
            autoComplete="off"
            className="h-14 w-full rounded-2xl bg-paper pl-12 pr-14 text-[16px] text-ink ring-1 ring-line-2 placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-ink"
          />
          {q && (
            <IconButton label={t.clear} size="sm" className="absolute right-3 top-1/2 -translate-y-1/2" onClick={() => (look(''), box.current?.focus())}>
              <X className="size-4" />
            </IconButton>
          )}
        </form>
        <Chips label={t.ideasLabel}>
          {IDEAS.map((k) => (
            <Chip key={k} on={typed === t.ideas[k]} onClick={() => look(t.ideas[k])}>
              {t.ideas[k]}
            </Chip>
          ))}
        </Chips>
        {mine.length + games.length > 0 && (
          <Chips label={t.matchesLabel}>
            {[...new Set([...mine, ...games])].map((x) => (
              <Chip key={x} on={typed === x} onClick={() => look(x)}>
                {x}
              </Chip>
            ))}
          </Chips>
        )}
      </div>

      <section aria-labelledby="find-own" data-testid="find-own" aria-busy={own.isPlaceholderData}>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="find-own" className="display display-normal text-[26px] text-ink">
            {t.own}
          </h2>
          {!!found?.total && <span className="text-[13px] font-semibold text-ink-3">{t.ownCount(found.total)}</span>}
        </div>
        {own.error ? (
          <ErrorState error={own.error} onRetry={() => void own.refetch()} className="mt-4" />
        ) : !found ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-64 rounded-[var(--radius-card)]" />
            ))}
          </div>
        ) : found.videos === 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] border border-dashed border-line-2 p-5">
            <FileVideo className="size-8 shrink-0 text-ink-4" aria-hidden />
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-[15px] font-bold text-ink">{t.ownEmpty}</p>
              <p className="mt-0.5 text-[13.5px] text-ink-3">{t.ownEmptyBody}</p>
            </div>
            <ButtonLink size="sm" variant="secondary" href={target ? `/studio/mashup/${target}?step=videos` : '/studio/mashup/new'}>
              {t.addFiles}
            </ButtonLink>
          </div>
        ) : found.moments.length === 0 ? (
          <p className="mt-3 text-[14.5px] text-ink-3">{t.ownNothing(found.videos)}</p>
        ) : (
          <>
            <p className="mt-1 max-w-2xl text-[14px] text-ink-3">{t.ownBody}</p>
            <div className={`mt-4 grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${own.isPlaceholderData ? 'opacity-60' : ''}`}>
              {found.moments.map((f) => (
                <OwnMoment
                  key={f.moment.id}
                  found={f}
                  playing={playing === f.moment.id}
                  onPlaying={(p) => setPlaying(p ? f.moment.id : null)}
                  busy={busy(f.source.id)}
                  disabled={blocked}
                  onUse={() => start({ key: f.source.id, path: 'copy', body: { sourceId: f.source.id } })}
                />
              ))}
            </div>
            {found.total > found.moments.length && <p className="mt-3 text-[13px] text-ink-3">{t.ownShown(found.moments.length, found.total)}</p>}
          </>
        )}
      </section>

      <section aria-labelledby="find-youtube" data-testid="find-youtube">
        <h2 id="find-youtube" className="display scroll-mt-20 display-normal text-[26px] text-ink">
          {t.youtube}
        </h2>
        <p className="mt-1 max-w-2xl text-[14px] text-ink-3">
          {t.youtubeBody}{' '}
          <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer noopener" className="font-semibold text-ink underline underline-offset-2">
            {t.terms}
          </a>
        </p>
        {yt && (
          <Card className="mt-4 space-y-4 p-4 sm:p-5">
            {yt.here ? (
              <>
                <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
                  <Field label={t.length} htmlFor="find-length">
                    <Select id="find-length" className="w-48" value={length} onChange={(e) => filter({ length: e.target.value as VideoLength })}>
                      {VIDEO_LENGTHS.map((l) => (
                        <option key={l} value={l}>
                          {t.lengths[l]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="min-w-0 flex-1 basis-72">
                    <Checkbox checked={reusable} onChange={(v) => filter({ reusable: v })} label={<span className="text-[14px] font-semibold text-ink">{t.onlyReusable}</span>} />
                    <p className="ml-8 mt-0.5 text-[12.5px] text-ink-3">{t.reusableHint}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Button icon={<Search className="size-4" aria-hidden />} loading={youtube.isFetching} disabled={typed.length < 2 || !other || left === 0} onClick={searchYoutube}>
                    {t.searchYoutube}
                  </Button>
                  <span className="text-[13px] text-ink-3">{left ? t.left(left, yt.limit) : t.noneLeft(yt.limit)}</span>
                </div>
                {left > 0 && (typed.length < 2 || !other) && (
                  <p className="text-[12.5px] text-ink-3">{typed.length < 2 ? t.searchYoutubeHintType : t.searchYoutubeHintDone}</p>
                )}
              </>
            ) : (
              <p className="text-[14px] text-ink-2">{t.offBody}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {typed.length >= 2 && (
                <a href={yt.url} target="_blank" rel="noreferrer noopener" className={yt.here ? 'inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink underline underline-offset-2' : 'inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-chalk hover:bg-ink-2'}>
                  {t.openSearch} <ExternalLink className="size-4" aria-hidden />
                </a>
              )}
              {typed.length >= 2 && <span className="min-w-0 break-words text-[13px] text-ink-3">{t.askedAs(yt.words)}</span>}
            </div>
            <form
              className="border-t border-line pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (link.trim()) start({ key: 'paste', path: 'youtube', body: { url: link.trim() } });
              }}
            >
              <Field label={t.paste} htmlFor="find-link">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input id="find-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtu.be/…" inputMode="url" autoComplete="off" />
                  <Button type="submit" variant="secondary" className="h-12 shrink-0" icon={<Link2 className="size-4" aria-hidden />} loading={busy('paste')} disabled={!link.trim() || blocked}>
                    {t.addLink}
                  </Button>
                </div>
              </Field>
            </form>
          </Card>
        )}
        <div aria-live="polite" className="mt-5">
          {here && asked && (
            <>
              {youtube.error ? (
                <ErrorState error={youtube.error} onRetry={() => void youtube.refetch()} />
              ) : !youtube.data ? (
                <div className="space-y-4">
                  {[0, 1].map((i) => (
                    <Skeleton key={i} className="h-40 rounded-[var(--radius-card)]" />
                  ))}
                </div>
              ) : (
                <>
                  <h3 className="mb-3 break-words text-[15px] font-bold text-ink">{youtube.data.videos.length ? t.results(youtube.data.words) : t.noResults}</h3>
                  <ul className="space-y-4">
                    {youtube.data.videos.map((v) => (
                      <YoutubeVideo
                        key={v.id}
                        video={v}
                        busy={busy(v.id)}
                        disabled={blocked}
                        onAdd={() => start(v.mine ? { key: v.id, path: 'copy', body: { sourceId: v.mine } } : { key: v.id, path: 'youtube', body: { url: v.url } })}
                      />
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </section>

      <ChooseMashup open={choosing} onClose={() => (setChoosing(false), setWaiting(null))} current={target} onChoose={chosen} />
    </div>
  );
}

/** The creator's mashups, the latest first, or a new one. */
function ChooseMashup({ open, onClose, current, onChoose }: { open: boolean; onClose: () => void; current: string | null; onChoose: (id: string) => void }) {
  const t = useT().find;
  const fmt = useFormat();
  const toast = useToast();
  const list = useQuery({ queryKey: ['mashups-to-fill'], queryFn: () => api<Paginated<ProjectDto>>('/studio/projects?kind=VIDEO'), enabled: open, staleTime: 0 });
  const fresh = useMutation({
    mutationFn: () => api<MashupDto>('/mashups', { method: 'POST', body: { language: fmt.locale, aspectRatio: '9:16' } }),
    onSuccess: (m) => onChoose(m.id),
    onError: (e) => toast({ tone: 'error', title: t.notAdded, description: errorMessage(e) }),
  });
  const mashups = (list.data?.items ?? []).filter((p) => p.mashup && p.id !== current);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} size="sm" title={t.whichTitle} description={t.whichBody}>
      <div className="space-y-2 pb-5 pt-2">
        <Button className="w-full" icon={<Plus className="size-4" aria-hidden />} loading={fresh.isPending} onClick={() => fresh.mutate()}>
          {t.startNew}
        </Button>
        {list.isPending && open && <Skeleton className="h-14 rounded-2xl" />}
        {mashups.map((p) => (
          <button key={p.id} type="button" disabled={fresh.isPending} onClick={() => onChoose(p.id)} className="flex w-full items-center gap-3 rounded-2xl bg-chalk px-4 py-3 text-left ring-1 ring-line hover:ring-ink-3">
            <span className="min-w-0 flex-1 break-words text-[14.5px] font-bold text-ink">{p.title}</span>
            <span className="shrink-0 text-[12.5px] text-ink-3">{fmt.timeAgo(p.updatedAt)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** Looks for something to cut: among the creator's own videos, and on YouTube. */
export default function FindVideosPage() {
  return (
    <Suspense>
      <FindVideos />
    </Suspense>
  );
}
