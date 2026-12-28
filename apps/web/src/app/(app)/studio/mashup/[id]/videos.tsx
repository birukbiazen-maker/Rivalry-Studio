'use client';

import { type AspectRatio, type MashupDto, type MashupSourceDto, MAX_SOURCE_TITLE, type MomentDto, RECORDING_ROLES, type RecordingRole, UPLOAD_ACCEPT, uploadExtension } from '@sceneai/shared';
import { ArrowDown, ArrowRight, ArrowUp, Camera, ExternalLink, Eye, FileVideo, FolderUp, Link2, MoreHorizontal, Pencil, Replace, RotateCcw, Search, Trash2, Type, UploadCloud } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Dialog, Menu } from '@/components/ui/overlay';
import { Badge, Card, ProgressBar } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';
import { resumeVideo, sameFile, useVideoUploads, type VideoUpload } from '@/lib/video-uploads';
import { useFormat, useT } from '@/i18n/provider';
import { serverText } from '@/i18n/data';
import { CameraDialog } from './camera';
import { clock } from './clip-inspector';
import { MomentGrid } from './moments';
import { SourceMark } from './timeline';

/** Plans count in megabytes, a thousand to the gigabyte. */
export const size = (bytes: number) => {
  const mb = bytes / 1024 / 1024;
  return mb >= 1000 ? `${Number((mb / 1000).toFixed(1))} GB` : `${Math.max(bytes ? 1 : 0, Math.round(mb))} MB`;
};

export interface VideoActions {
  addYoutube: (url: string) => Promise<boolean>;
  addFile: (file: File, as: { type: 'upload' } | { type: 'recording'; role: RecordingRole }) => void;
  attach: (source: MashupSourceDto, file: File) => void;
  /** Goes on with an upload that stopped when the page was closed. */
  goOn: (source: MashupSourceDto, file: File) => void;
  retry: (id: string) => void;
  rename: (id: string, title: string) => void;
  setRole: (id: string, role: RecordingRole) => void;
  move: (id: string, by: -1 | 1) => void;
  remove: (id: string) => void;
  say: (message: string) => void;
}

/** A button that opens the file chooser. */
function FileButton({ children, onFiles, multiple, ...button }: { onFiles: (files: File[]) => void; multiple?: boolean } & Omit<React.ComponentProps<typeof Button>, 'onClick'>) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button {...button} onClick={() => input.current?.click()}>
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        accept={UPLOAD_ACCEPT}
        multiple={multiple}
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          // So that the same file can be chosen again.
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

/** Links, files and recordings: everything a mashup is made from. */
export function Videos({ mashup, act, onMoment }: { mashup: MashupDto; act: VideoActions; onMoment: (m: MomentDto) => void }) {
  const t = useT().mashup;
  const uploads = useVideoUploads();
  const [rights, setRights] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [url, setUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [camera, setCamera] = useState(false);
  const [over, setOver] = useState(false);
  const { limits, sources } = mashup;
  const full = sources.length >= limits.sources;

  /** The checks the server makes too, before anything is sent. */
  const usable = (file: File) => {
    if (!uploadExtension(file.name)) act.say(t.typeNotTaken(file.name));
    else if (file.size > limits.sourceBytes) act.say(t.tooBig(file.name, size(limits.sourceBytes)));
    else return true;
    return false;
  };
  const allowed = () => {
    setNudge(!rights);
    return rights;
  };
  const addFiles = (files: File[]) => {
    if (!allowed()) return;
    const room = limits.sources - sources.length;
    if (files.length > room) act.say(t.noRoom(limits.sources));
    files.slice(0, room).filter(usable).forEach((f) => act.addFile(f, { type: 'upload' }));
  };
  const addLink = async (e: FormEvent) => {
    e.preventDefault();
    // Several links at once: one a line, or with spaces between.
    const links = url.split(/[\s,]+/).filter(Boolean);
    if (!links.length) return;
    setAdding(true);
    const failed: string[] = [];
    for (const link of links) if (!(await act.addYoutube(link))) failed.push(link);
    setUrl(failed.join(' '));
    setAdding(false);
  };

  return (
    <div className="space-y-6">
      <Card
        className={cn('p-5 transition sm:p-6', over && 'ring-2 ring-ink')}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addFiles([...e.dataTransfer.files]);
        }}
      >
        <h2 className="text-[17px] font-bold text-ink">{over ? t.dropHere : t.addTitle}</h2>
        <div className={cn('mt-3 rounded-2xl p-3 ring-1 transition', nudge && !rights ? 'bg-danger-50 ring-danger' : 'bg-chalk ring-line')}>
          <Checkbox checked={rights} onChange={(v) => (setRights(v), setNudge(false))} label={<span className="text-[13.5px] font-semibold text-ink">{t.rights}</span>} />
          <p className="ml-8 mt-1 text-[12.5px] text-ink-3">{t.rightsNote}</p>
          {nudge && !rights && (
            <p role="alert" className="ml-8 mt-1 text-[12.5px] font-semibold text-danger">
              {t.rightsFirst}
            </p>
          )}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <FileButton variant="primary" className="w-full" icon={<UploadCloud className="size-4" />} multiple disabled={full} onFiles={addFiles}>
              {t.upload}
            </FileButton>
            <p className="mt-1.5 text-[12.5px] text-ink-3">{t.uploadHint(limits.sourceSeconds / 60, size(limits.sourceBytes))}</p>
          </div>
          <div>
            <Button variant="secondary" className="w-full" icon={<Camera className="size-4" />} disabled={full} onClick={() => setCamera(true)}>
              {t.record}
            </Button>
            <p className="mt-1.5 text-[12.5px] text-ink-3">{t.recordHint}</p>
          </div>
        </div>
        <form onSubmit={(e) => void addLink(e)} className="mt-4 border-t border-line pt-4">
          <Field label={t.youtubeLabel} htmlFor="youtube" hint={t.youtubeHint}>
            <div className="flex gap-2">
              <Input id="youtube" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://youtu.be/…" inputMode="url" autoComplete="off" disabled={full} />
              <Button type="submit" variant="secondary" className="h-12 shrink-0" icon={<Link2 className="size-4" />} disabled={full || !url.trim()} loading={adding}>
                {t.youtubeAdd}
              </Button>
            </div>
          </Field>
        </form>
        <Link href={`/studio/find?for=${mashup.id}`} className="mt-4 flex items-center gap-3 rounded-2xl bg-chalk p-3.5 ring-1 ring-line transition hover:ring-ink-3">
          <Search className="size-5 shrink-0 text-pitch" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-bold text-ink">{t.find}</span>
            <span className="block text-[12.5px] text-ink-3">{t.findHint}</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-ink-3" aria-hidden />
        </Link>
        {full && <p className="mt-3 text-[13px] font-semibold text-ink-2">{t.noRoom(limits.sources)}</p>}
      </Card>

      <section aria-label={t.yourVideos(sources.length, limits.sources)}>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-bold text-ink">{t.yourVideos(sources.length, limits.sources)}</h2>
          <span className="text-[12px] text-ink-3">{t.storage(size(limits.storageUsed), size(limits.storageBytes))}</span>
        </div>
        {sources.length === 0 ? (
          <div className="rounded-[var(--radius-card)] border border-dashed border-line-2 px-6 py-10 text-center">
            <FileVideo className="mx-auto size-8 text-ink-4" aria-hidden />
            <p className="mt-3 text-[16px] font-bold text-ink">{t.empty}</p>
            <p className="mt-1 text-[14px] text-ink-3">{t.emptyBody}</p>
          </div>
        ) : (
          <ul className="space-y-4">
            {sources.map((s, i) => (
              <SourceCard key={s.id} source={s} upload={uploads.get(s.id)} index={i} count={sources.length} act={act} usable={usable} allowed={allowed} onMoment={onMoment} />
            ))}
          </ul>
        )}
        {mashup.ai.watches && <p className="mt-3 text-[12.5px] text-ink-3">{t.watchCost(mashup.costs.analysis)}</p>}
      </section>
      <CameraDialog
        open={camera}
        onClose={() => setCamera(false)}
        shape={mashup.settings.aspectRatio as AspectRatio}
        onUse={({ file, role }) => {
          setCamera(false);
          act.addFile(file, { type: 'recording', role });
        }}
      />
    </div>
  );
}

const TONE = { needs_file: 'gold', uploading: 'sky', preparing: 'sky', ready: 'lime', failed: 'danger' } as const;
const KIND = { youtube: Link2, upload: FolderUp, recording: Camera } as const;

function SourceCard({ source: s, upload: u, index, count, act, usable, allowed, onMoment }: { source: MashupSourceDto; upload: VideoUpload | undefined; index: number; count: number; act: VideoActions; usable: (f: File) => boolean; allowed: () => boolean; onMoment: (m: MomentDto) => void }) {
  const t = useT().mashup;
  const common = useT().common;
  const fmt = useFormat();
  const [naming, setNaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [replacing, setReplacing] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const Kind = KIND[s.type];
  const measuredOnly = s.moments.length > 0 && !s.watched && s.moments.every((m) => m.evidence === 'signals');
  const length = s.durationMs ?? s.youtube?.durationMs;
  const attach = ([file]: File[]) => file && allowed() && usable(file) && act.attach(s, file);
  const again = ([file]: File[]) => {
    if (!file) return;
    if (s.upload && !sameFile(s.upload, file)) return act.say(t.otherFile);
    act.goOn(s, file);
  };
  const arrived = s.upload ? Math.min(100, Math.round((s.upload.received.length / s.upload.parts) * 100)) : 0;
  return (
    <li>
      <Card data-testid="source" data-status={s.status} className="p-4 sm:p-5">
        <div className="flex gap-4">
          <div className="relative h-[72px] w-28 shrink-0 overflow-hidden rounded-xl bg-ink sm:h-24 sm:w-40">
            {s.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.thumbnail} alt="" className="size-full object-cover" />
            ) : (
              <span className="grid size-full place-items-center">
                <Kind className="size-6 text-chalk/60" aria-hidden />
              </span>
            )}
            <SourceMark index={s.order} className="absolute left-1.5 top-1.5" />
            {length ? <span className="tabular absolute bottom-1.5 right-1.5 rounded bg-ink/85 px-1 text-[11px] font-bold text-chalk">{clock(length).replace(/\.\d$/, '')}</span> : null}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="min-w-0 break-words text-[15px] font-bold leading-snug text-ink">{s.title}</h3>
              <Menu
                trigger={
                  <IconButton label={t.optionsFor(s.title)} size="sm" className="-mt-1.5 shrink-0">
                    <MoreHorizontal className="size-4" />
                  </IconButton>
                }
                items={[
                  { label: t.rename, icon: <Pencil className="size-4" />, onSelect: () => setNaming(s.title) },
                  ...(s.status === 'ready' || s.status === 'failed' ? [{ label: t.replaceFile, icon: <Replace className="size-4" />, onSelect: () => picker.current?.click() }] : []),
                  ...(index > 0 ? [{ label: t.moveUp, icon: <ArrowUp className="size-4" />, onSelect: () => act.move(s.id, -1) }] : []),
                  ...(index < count - 1 ? [{ label: t.moveDown, icon: <ArrowDown className="size-4" />, onSelect: () => act.move(s.id, 1) }] : []),
                  { label: t.remove, icon: <Trash2 className="size-4" />, onSelect: () => setRemoving(true), danger: true },
                ]}
              />
              <input
                ref={picker}
                type="file"
                accept={UPLOAD_ACCEPT}
                hidden
                data-testid="replace-file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file && usable(file)) setReplacing(file);
                }}
              />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge tone={TONE[s.status]}>{t.status[s.status]}</Badge>
              <Badge icon={<Kind className="size-3" aria-hidden />}>{t.type[s.type]}</Badge>
              {s.watched && <Badge icon={<Eye className="size-3" aria-hidden />}>{t.watched}</Badge>}
              {s.transcribed && <Badge icon={<Type className="size-3" aria-hidden />}>{t.listened}</Badge>}
              {s.youtube?.reusable && <Badge tone="pitch">{t.reusable}</Badge>}
            </div>
            {s.youtube && (
              <a href={s.youtube.url} target="_blank" rel="noreferrer noopener" className="mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-ink-3 hover:text-ink">
                {s.youtube.channel ? `${s.youtube.channel} · ` : ''}
                {t.openYoutube} <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
          </div>
        </div>

        {s.type === 'recording' && s.status !== 'failed' && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <label htmlFor={`role-${s.id}`} className="text-[13px] font-semibold text-ink-2">
              {t.roleLabel}
            </label>
            <div className="w-40">
              <Select id={`role-${s.id}`} className="h-10" value={s.role ?? 'reaction'} onChange={(e) => act.setRole(s.id, e.target.value as RecordingRole)}>
                {RECORDING_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t.role[r]}
                  </option>
                ))}
              </Select>
            </div>
            <span className="text-[12.5px] text-ink-3">{t.roleHint[s.role ?? 'reaction']}</span>
          </div>
        )}

        {s.status === 'needs_file' && (
          <div className="mt-3 rounded-2xl bg-gold-50 p-3.5">
            <p className="text-[13px] text-ink-2">{t.needsFile}</p>
            <FileButton size="sm" className="mt-2.5" icon={<UploadCloud className="size-4" />} onFiles={attach}>
              {t.addFile}
            </FileButton>
          </div>
        )}
        {s.status === 'uploading' && u && (
          <div className="mt-3" aria-live="polite">
            <ProgressBar value={(u.sent / u.bytes) * 100} label={t.uploadProgress} />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-3">
              <span>{u.state === 'waiting' ? t.waitingNet : u.state === 'failed' ? (u.error ?? t.stopped) : t.sentOf(size(u.sent), size(u.bytes))}</span>
              {u.state === 'failed' && (
                <Button size="sm" variant="secondary" onClick={() => resumeVideo(s.id)}>
                  {t.goOn}
                </Button>
              )}
            </div>
          </div>
        )}
        {s.status === 'uploading' && !u && s.upload && (
          <div className="mt-3 rounded-2xl bg-chalk p-3.5">
            <p className="text-[13px] text-ink-2">{t.unfinished(s.upload.name, arrived)}</p>
            <FileButton size="sm" variant="secondary" className="mt-2.5" icon={<UploadCloud className="size-4" />} onFiles={again}>
              {t.chooseAgain}
            </FileButton>
          </div>
        )}
        {s.status === 'preparing' && (
          <div className="mt-3" aria-live="polite">
            <ProgressBar value={Math.max(3, s.job?.progress ?? 3)} label={t.prepareProgress} />
            <p className="mt-1.5 text-[12.5px] font-medium text-ink-3">{serverText(s.job?.message, fmt.locale)}</p>
          </div>
        )}
        {s.status === 'failed' && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-danger-50 p-3.5" role="alert">
            <p className="min-w-0 flex-1 text-[13px] font-semibold text-danger">{serverText(s.error, fmt.locale)}</p>
            {s.canRetry ? (
              <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => act.retry(s.id)}>
                {t.retry}
              </Button>
            ) : (
              <FileButton size="sm" variant="secondary" icon={<UploadCloud className="size-4" />} onFiles={attach}>
                {t.addFile}
              </FileButton>
            )}
          </div>
        )}
        {s.status === 'ready' && (
          <details className="group mt-4 border-t border-line pt-3" open>
            <summary className="cursor-pointer text-[14px] font-bold text-ink">{t.momentsFound(s.moments.length)}</summary>
            {s.moments.length === 0 && <p className="mt-2 text-[13px] text-ink-3">{t.noMoments}</p>}
            {measuredOnly && <p className="mb-3 mt-1 text-[12.5px] text-ink-3">{t.measured}</p>}
            {s.moments.length > 0 && (
              <div className="mt-3">
                <MomentGrid source={s} onOpen={onMoment} />
              </div>
            )}
          </details>
        )}

        <Dialog
          open={naming !== null}
          onOpenChange={(o) => !o && setNaming(null)}
          size="sm"
          title={t.renameTitle}
          footer={
            <Button
              disabled={!naming?.trim()}
              onClick={() => {
                if (naming!.trim() !== s.title) act.rename(s.id, naming!.trim());
                setNaming(null);
              }}
            >
              {common.save}
            </Button>
          }
        >
          <div className="pb-4">
            <Input aria-label={t.renameTitle} value={naming ?? ''} maxLength={MAX_SOURCE_TITLE} onChange={(e) => setNaming(e.target.value)} />
          </div>
        </Dialog>
        <Dialog
          open={removing}
          onOpenChange={setRemoving}
          size="sm"
          title={t.removeTitle(s.title)}
          description={t.removeBody}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRemoving(false)}>
                {common.cancel}
              </Button>
              <Button variant="danger" onClick={() => (setRemoving(false), act.remove(s.id))}>
                {t.remove}
              </Button>
            </>
          }
        />
        <Dialog
          open={!!replacing}
          onOpenChange={(o) => !o && setReplacing(null)}
          size="sm"
          title={t.replaceTitle}
          description={t.replaceBody}
          footer={
            <>
              <Button variant="ghost" onClick={() => setReplacing(null)}>
                {common.cancel}
              </Button>
              <Button onClick={() => (allowed() && act.attach(s, replacing!), setReplacing(null))}>{t.replaceFile}</Button>
            </>
          }
        />
      </Card>
    </li>
  );
}
