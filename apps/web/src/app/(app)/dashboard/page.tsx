'use client';

import { type DashboardDto, editorPath, type ExportTarget, type FinishedVideoDto, isFormatKey, type MashupMode, MEME_TEMPLATES, PLATFORM_RULES, type TemplateUseDto, VIDEO_FORMATS } from '@sceneai/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Clapperboard, Lock } from 'lucide-react';
import Link from 'next/link';
import { ClapperArt } from '@/components/illustrations';
import { MonthChart } from '@/components/posting/month-chart';
import { PostCounts } from '@/components/posting/post-counts';
import { Button, ButtonLink } from '@/components/ui/button';
import { Badge, Card, ProgressBar, SectionTitle, Skeleton, Stat } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { inLanguage } from '@/lib/language';
import { count } from '@/i18n/format';
import { useFormat, useT } from '@/i18n/provider';

/** What a template is called, wherever its name is written. */
function useTemplateName() {
  const t = useT();
  return (x: Pick<TemplateUseDto, 'kind' | 'key' | 'name'>) => {
    if (x.name) return x.name;
    if (x.kind === 'format' && isFormatKey(x.key)) return t.mashup.formats[x.key].label;
    if (x.kind === 'mode') return t.mashup.mode[x.key as MashupMode]?.label ?? x.key;
    if (x.kind === 'video') return VIDEO_FORMATS.includes(x.key as never) ? t.videoNew.format[x.key as (typeof VIDEO_FORMATS)[number]].label : x.key;
    return MEME_TEMPLATES.includes(x.key as never) ? t.meme.template[x.key as (typeof MEME_TEMPLATES)[number]] : x.key;
  };
}

/** Names with a bar each, and the number at its end. */
function Bars({ rows }: { rows: { key: string; label: string; note?: string; value: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-[14px]">
            <span className="min-w-0 truncate font-semibold text-ink">
              {r.label}
              {r.note && <span className="ml-2 text-[12.5px] font-normal text-ink-3">{r.note}</span>}
            </span>
            <span className="font-bold text-ink tabular">{count(r.value)}</span>
          </div>
          <div className="mt-1 h-2" aria-hidden>
            <div className="h-full rounded-r-[4px] bg-pitch" style={{ width: r.value > 0 ? `max(2px, ${(r.value / top) * 100}%)` : '0%' }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Meter({ label, text, share }: { label: string; text: string; share: number | null }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[14px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="text-ink-3 tabular">{text}</span>
      </div>
      {share !== null && <ProgressBar value={Math.min(100, share * 100)} label={`${label}: ${text}`} tone="pitch" className="mt-1.5 h-2" />}
    </div>
  );
}

function Results({ results }: { results: NonNullable<DashboardDto['results']> }) {
  const d = useT().dashboard;
  const nameOf = useTemplateName();
  if (!results.formats.length) return <p className="text-[14.5px] text-ink-3">{d.noResults}</p>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={d.results}>
      <table className="w-full min-w-[560px] text-left text-[14px]">
        <thead>
          <tr className="border-b border-line text-[12.5px] text-ink-3">
            {[d.madeWith, d.posts, d.reactions, d.comments, d.shares, ...(results.youtube ? [d.topYoutube] : [])].map((h) => (
              <th key={h} className="py-2 pr-4 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular">
          {results.formats.map((r) => (
            <tr key={`${r.kind}:${r.key}`} className="border-b border-line last:border-0">
              <th scope="row" className="py-2.5 pr-4 font-semibold text-ink">
                {nameOf(r)}
              </th>
              {[r.posts, r.reactions, r.comments, r.shares].map((n, i) => (
                <td key={i} className="py-2.5 pr-4 text-ink-2">
                  {count(n)}
                </td>
              ))}
              {results.youtube && (
                <td className="py-2.5 pr-4 text-ink-2">
                  {r.topOnYoutube ? (
                    <a href={r.topOnYoutube.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                      {r.topOnYoutube.title} · {d.topViews(count(r.topOnYoutube.views))}
                    </a>
                  ) : (
                    '–'
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryRow({ v }: { v: FinishedVideoDto }) {
  const t = useT();
  const d = t.dashboard;
  const fmt = useFormat();
  const page = `${editorPath(v.project)}/render/${v.renderId}`;
  const siteOf = (to: ExportTarget) => (to === 'file' ? t.posting.file : PLATFORM_RULES[to].site);
  return (
    <li className="flex gap-4 py-4">
      <Link href={page} className="size-16 shrink-0 overflow-hidden rounded-xl bg-pitch sm:size-20" tabIndex={-1} aria-hidden>
        {v.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={v.thumbnail.url} alt="" className="size-full object-cover" loading="lazy" />
        ) : (
          <span className="grid size-full place-items-center">
            <Clapperboard className="size-6 text-lime" />
          </span>
        )}
      </Link>
      <div className="min-w-0 flex-1 space-y-1.5">
        <Link href={page} {...inLanguage(v.project.language)} className="block truncate text-[15px] font-bold text-ink hover:underline">
          {v.project.title}
        </Link>
        <p className="text-[13px] text-ink-3">
          {d.finished(fmt.shortDate(v.finishedAt))} · {v.file ? `${v.file.width}×${v.file.height} · ${d.time(v.file.durationMs ?? 0)}` : d.fileGone}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {v.exports.length === 0 && <span className="text-[13px] text-ink-3">{d.notTaken}</span>}
          {v.exports.map((e) =>
            e.url ? (
              <a key={e.id} href={e.url} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold text-ink underline underline-offset-2">
                {t.posting.seePost(siteOf(e.to))}
              </a>
            ) : (
              <Badge key={e.id}>{e.times > 1 ? `${siteOf(e.to)} ×${e.times}` : siteOf(e.to)}</Badge>
            ),
          )}
          {v.exports.map((e) => e.counts && <PostCounts key={`c${e.id}`} counts={e.counts} />)}
        </div>
      </div>
      {v.file && (
        <ButtonLink href={`${page}#post-kit`} size="sm" variant="secondary" className="hidden shrink-0 self-center sm:inline-flex">
          {d.getReady}
        </ButtonLink>
      )}
    </li>
  );
}

export default function Dashboard() {
  const t = useT();
  const d = t.dashboard;
  const nameOf = useTemplateName();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardDto>('/posting/dashboard') });
  const history = useInfiniteQuery({
    queryKey: ['export-history'],
    queryFn: ({ pageParam }) => api<{ items: FinishedVideoDto[]; nextCursor: string | null }>(`/posting/history${pageParam ? `?cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => l.nextCursor ?? undefined,
  });
  const videos = history.data?.pages.flatMap((p) => p.items) ?? [];
  const data = q.data;
  const month = data?.months.at(-1);
  const u = data?.usage;

  return (
    <div className="space-y-6">
      <div>
        <div className="eyebrow text-pitch">{d.eyebrow}</div>
        <h1 className="display mt-1 text-[44px] text-ink sm:text-[52px]">{d.title}</h1>
      </div>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !data || !u || !month ? (
        <>
          <Skeleton className="h-28 rounded-[var(--radius-card)]" />
          <Skeleton className="h-80 rounded-[var(--radius-card)]" />
        </>
      ) : (
        <>
          <Card className="grid grid-cols-2 gap-6 p-6 lg:grid-cols-4">
            <Stat label={d.videos} value={count(data.all.videos)} hint={d.thisMonth(count(month.videos))} />
            <Stat label={d.length} value={d.time(data.all.videoMs)} hint={d.thisMonth(d.time(month.videoMs))} />
            <Stat label={d.rendering} value={d.time(data.all.renderMs)} hint={d.thisMonth(d.time(month.renderMs))} />
            <Stat label={d.exports} value={count(data.all.exports)} hint={d.thisMonth(count(month.exports))} />
          </Card>
          {data.all.videos === 0 && (
            <EmptyState
              art={<ClapperArt />}
              title={d.emptyTitle}
              body={d.emptyBody}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <ButtonLink href="/studio/mashup/new" variant="accent">
                    {d.makeMashup}
                  </ButtonLink>
                  <ButtonLink href="/studio/video/new" variant="secondary">
                    {d.makeVideo}
                  </ButtonLink>
                </div>
              }
            />
          )}
          <div className="grid gap-6 lg:grid-cols-2">
            {data.all.videos > 0 && (
              <Card className="p-6 lg:col-span-2">
                <SectionTitle title={d.byMonth} />
                <MonthChart months={data.months} />
              </Card>
            )}
            <Card className="p-6">
              <SectionTitle title={d.usage} action={<Badge>{t.common.credits(u.credits)}</Badge>} />
              {u.byUse.length ? <Bars rows={u.byUse.map((x) => ({ key: x.use, label: d.uses[x.use], value: x.credits }))} /> : <p className="text-[14.5px] text-ink-3">{d.noCredits}</p>}
              {u.analysed.videos > 0 && <p className="mt-4 text-[13.5px] text-ink-3">{d.analysed(u.analysed.videos, d.time(u.analysed.ms))}</p>}
            </Card>
            <Card className="p-6">
              <SectionTitle
                title={d.limits}
                action={
                  <Link href="/billing" className="text-[13px] font-semibold text-ink underline underline-offset-2">
                    {d.plans}
                  </Link>
                }
              />
              <div className="space-y-4">
                <Meter label={d.projects} text={u.projects.limit === null ? d.noLimit(count(u.projects.used)) : d.of(count(u.projects.used), count(u.projects.limit))} share={u.projects.limit === null ? null : u.projects.used / u.projects.limit} />
                <Meter label={d.texts} text={d.of(count(u.texts.used), count(u.texts.limit))} share={u.texts.used / u.texts.limit} />
                {u.searches && <Meter label={d.searches} text={d.of(count(u.searches.used), count(u.searches.limit))} share={u.searches.used / u.searches.limit} />}
                <Meter label={d.storage} text={d.of(`${count(u.storage.usedMb)} MB`, `${count(u.storage.limitMb)} MB`)} share={u.storage.usedMb / u.storage.limitMb} />
              </div>
            </Card>
            <Card className="p-6 lg:col-span-2">
              <SectionTitle title={d.templates} />
              <p className="-mt-2 mb-4 text-[14px] text-ink-3">{d.templatesBody}</p>
              {data.templates.length ? <Bars rows={data.templates.map((x) => ({ key: `${x.kind}:${x.key}`, label: nameOf(x), note: d.kinds[x.kind], value: x.count }))} /> : <p className="text-[14.5px] text-ink-3">{d.noTemplates}</p>}
            </Card>
            <Card className="p-6 lg:col-span-2">
              <SectionTitle title={d.results} />
              {data.results ? (
                <>
                  <p className="-mt-2 mb-4 text-[14px] text-ink-3">{d.resultsBody}</p>
                  <Results results={data.results} />
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-4">
                  <Lock className="size-5 text-ink-3" aria-hidden />
                  <p className="min-w-60 flex-1 text-[14.5px] text-ink-2">{d.resultsLocked}</p>
                  <ButtonLink href="/billing" variant="secondary" size="sm">
                    {d.plans}
                  </ButtonLink>
                </div>
              )}
              <p className="mt-4 text-[12.5px] text-ink-3">{d.retention}</p>
            </Card>
          </div>
          <Card className="p-6">
            <SectionTitle title={d.history} />
            <p className="-mt-2 text-[14px] text-ink-3">{d.historyBody}</p>
            {history.error ? (
              <ErrorState error={history.error} onRetry={() => history.refetch()} />
            ) : history.isLoading ? (
              <Skeleton className="mt-4 h-40 rounded-2xl" />
            ) : videos.length ? (
              <ul className="mt-2 divide-y divide-line">
                {videos.map((v) => (
                  <HistoryRow key={v.renderId} v={v} />
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-[14.5px] text-ink-3">{d.noHistory}</p>
            )}
            {history.hasNextPage && (
              <Button variant="secondary" className="mx-auto mt-4 flex" loading={history.isFetchingNextPage} onClick={() => history.fetchNextPage()}>
                {t.common.loadMore}
              </Button>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
