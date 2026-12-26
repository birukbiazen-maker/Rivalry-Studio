'use client';

import { type FoundMomentDto, type FoundVideoDto } from '@sceneai/shared';
import { Check, ExternalLink, Link2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/primitives';
import { useFormat, useT } from '@/i18n/provider';
import { MomentPicture } from '../mashup/[id]/moments';

/** A place in a video, as YouTube writes it: 0:42, 1:02:07. */
const stamp = (ms: number) => {
  const [h, m, sec] = [Math.floor(ms / 3600_000), Math.floor(ms / 60_000) % 60, Math.floor(ms / 1000) % 60];
  return [...(h ? [h, String(m).padStart(2, '0')] : [m]), String(sec).padStart(2, '0')].join(':');
};

const Here = () => (
  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-pitch">
    <Check className="size-4" strokeWidth={3} aria-hidden /> {useT().find.here}
  </span>
);

/** One of the creator's own moments: it can be played here, and its video used at once. */
export function OwnMoment({ found: { moment: m, source, project, here }, playing, onPlaying, onUse, busy, disabled }: { found: FoundMomentDto; playing: boolean; onPlaying: (p: boolean) => void; onUse: () => void; busy: boolean; disabled: boolean }) {
  const t = useT();
  return (
    <Card data-testid="own-moment" className="flex flex-col p-3">
      <MomentPicture moment={m} source={source} playing={playing} onPlaying={onPlaying} />
      <div className="flex flex-1 flex-col px-1 pb-1 pt-2.5">
        <h3 className="text-[14.5px] font-bold text-ink">{t.mashup.category[m.category]}</h3>
        {m.description && <p className="mt-0.5 line-clamp-2 break-words text-[13px] text-ink-2">{m.description}</p>}
        <p className="mt-1 line-clamp-2 break-words text-[12.5px] text-ink-3">{t.find.from(source.title, project.title)}</p>
        <div className="mt-auto pt-3">
          {here ? (
            <Here />
          ) : (
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} loading={busy} disabled={disabled} onClick={onUse}>
              {t.find.use}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

/** One of YouTube's results: watched there, added here as a link. */
export function YoutubeVideo({ video: v, onAdd, busy, disabled }: { video: FoundVideoDto; onAdd: () => void; busy: boolean; disabled: boolean }) {
  const t = useT().find;
  const fmt = useFormat();
  return (
    <li>
      <Card data-testid="youtube-video" className="flex flex-col gap-4 p-3 sm:flex-row sm:p-4">
        <a href={v.url} target="_blank" rel="noreferrer noopener" className="relative block aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-ink sm:w-56">
          <span className="sr-only">{t.watch(v.title)}</span>
          {v.thumbnail && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={v.thumbnail} alt="" className="size-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
          )}
          {v.durationMs ? <span className="tabular absolute bottom-1.5 right-1.5 rounded bg-ink/85 px-1 text-[11px] font-bold text-chalk">{stamp(v.durationMs)}</span> : null}
        </a>
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-3 break-words text-[15px] font-bold leading-snug text-ink">{v.title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-3">
            <span className="break-words">{[v.channel, v.publishedAt && fmt.monthYear(v.publishedAt)].filter(Boolean).join(' · ')}</span>
            {v.reusable && <Badge tone="pitch">{t.reusable}</Badge>}
          </p>
          {v.chapters.length > 0 && (
            <div className="mt-2.5">
              <div className="text-[12.5px] font-semibold text-ink-2">{t.chapters}</div>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {v.chapters.map((c) => (
                  <li key={c.atMs} className="max-w-full">
                    <a href={c.url} target="_blank" rel="noreferrer noopener" className="flex items-baseline gap-1.5 rounded-xl bg-chalk px-2.5 py-1 text-[12.5px] text-ink-2 ring-1 ring-line hover:ring-ink-3">
                      <span className="tabular font-bold text-ink">{stamp(c.atMs)}</span>
                      <span className="min-w-0 truncate">{c.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {v.here ? (
              <Here />
            ) : v.problem && !v.mine ? (
              <p className="text-[13px] font-medium text-ink-3">{t.problem[v.problem]}</p>
            ) : (
              <Button size="sm" variant="secondary" icon={v.mine ? <Plus className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />} loading={busy} disabled={disabled} onClick={onAdd}>
                {v.mine ? t.addWithFile : t.addLink}
              </Button>
            )}
            {v.mine && !v.here && <span className="text-[12.5px] text-ink-3">{t.haveFile}</span>}
            <a href={v.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 hover:text-ink">
              YouTube <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        </div>
      </Card>
    </li>
  );
}
