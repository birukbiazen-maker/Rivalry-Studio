'use client';

import { type CopilotAction, type CopilotMessageDto, type CopilotNote, isDone, type JobDto, type MashupDto, MAX_COPILOT_TEXT, type VideoLanguage } from '@sceneai/shared';
import { ArrowUp, Check, Clapperboard, Info, Mic, Undo2, WandSparkles } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form';
import { Card, ProgressBar, Spinner } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';
import { serverText } from '@/i18n/data';
import { useFormat, useT } from '@/i18n/provider';
import { noteText } from './copilot-notes';

/** What can be asked with one tap, or by choosing a language. */
type Tap = Exclude<CopilotAction, 'language'>;
export type CopilotAsk = { text: string } | { action: Tap } | { action: 'language'; language: VideoLanguage };
const FOR_ALL: Tap[] = ['funnier', 'ending', 'sharper', 'shorten', 'restory'];
const FOR_ONE: Tap[] = ['funnier', 'replace', 'react', 'shorten'];
/** Notes whose number is a clip that is there. */
const CLIP_NOTES = new Set(['replay', 'ending', 'replaced', 'reaction', 'shortened', 'lengthened', 'moved', 'changed']);

/**
 * Asking for changes in words, or with one tap. What comes back is what was really done to
 * the timeline, line by line, and can be taken back as long as nothing else has changed.
 */
export function Copilot({ mashup, job, clip, starting, locked, renderCost, onAsk, onUndo, onStop, onClip, onRender, onRecord }: {
  mashup: MashupDto;
  /** An answer being worked on. */
  job: JobDto | null;
  /** The clip that is open. */
  clip: { id: string; number: number } | null;
  starting: boolean;
  /** Something else is changing the clips. */
  locked: boolean;
  /** Null when the video can't be made as it is. */
  renderCost: number | null;
  onAsk: (ask: CopilotAsk, clipId: string | null) => Promise<boolean>;
  onUndo: (messageId: string) => void;
  onStop: () => void;
  onClip: (number: number) => void;
  onRender: () => void;
  onRecord: () => void;
}) {
  const all = useT();
  const t = all.copilot;
  const fmt = useFormat();
  const field = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const { messages, cost } = mashup.copilot;
  const fresh = mashup.clips.length === 0;
  const working = !!job;
  const busy = working || starting || locked;
  // The last question and its answer; the rest is there when wanted.
  const lastAsked = messages.findLastIndex((m) => m.from === 'creator');
  const from = lastAsked < 0 ? Math.max(0, messages.length - 1) : lastAsked;
  const shown = open ? messages : messages.slice(from);
  const last = messages.at(-1);
  const failed = !working && mashup.copilot.job?.status === 'FAILED' && last?.from === 'creator';
  const examples = !messages.length || last?.notes.some((n) => n.what === 'not_understood');

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const asked = text.trim();
    if (asked.length < 2 || busy) return;
    if (await onAsk({ text: asked }, clip?.id ?? null)) setText('');
  };
  const chips = (label: string, list: Tap[], clipId: string | null) => (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="w-full text-[12px] font-semibold text-ink-3 sm:mr-1 sm:w-[5.5rem]">{label}</span>
      {list.map((a) => (
        <button key={a} type="button" disabled={busy} onClick={() => void onAsk({ action: a }, clipId)} className="h-9 rounded-full bg-paper px-3 text-[13px] font-semibold text-ink ring-1 ring-line-2 transition hover:bg-white hover:ring-ink-3 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50">
          {t.action[a]}
        </button>
      ))}
    </div>
  );

  return (
    <Card className="space-y-4 p-4 sm:p-5" data-testid="copilot">
      <div>
        <h2 className="flex items-center gap-2 text-[17px] font-bold text-ink">
          <WandSparkles className="size-5 text-pitch" aria-hidden />
          {t.title}
        </h2>
        {!messages.length && <p className="mt-1 text-[13.5px] text-ink-3">{fresh ? t.introNew : t.intro}</p>}
      </div>

      {messages.length > 0 && (
        <div>
          {from > 0 && (
            <button type="button" className="mb-2 text-[12.5px] font-semibold text-ink-3 underline underline-offset-2 hover:text-ink" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? t.less : t.earlier(from)}
            </button>
          )}
          <div role="log" aria-label={t.title} tabIndex={open ? 0 : undefined} className={cn(open && 'max-h-96 overflow-y-auto pr-1')}>
            <ol className="space-y-3">
              {shown.map((m) => (
                <li key={m.id}>
                  {m.from === 'creator' ? (
                    <p dir="auto" className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-[14px] text-chalk">
                      <span className="sr-only">{t.you}: </span>
                      {m.text ?? (m.action === 'language' ? t.inLanguage(m.language ? all.languages[m.language] : '') : m.action && `${t.action[m.action]}${m.clip ? ` · ${t.clipN(m.clip)}` : ''}`)}
                    </p>
                  ) : (
                    <Answer message={m} latest={m === last} busy={busy} renderCost={renderCost} count={mashup.clips.length} onUndo={onUndo} onClip={onClip} onRender={onRender} onRecord={onRecord} />
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {working && (
        <div className="flex items-end gap-3" role="status" data-testid="copilot-working">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
              <Spinner className="size-4" />
              {serverText(job.message, fmt.locale) || t.working}
            </p>
            <ProgressBar value={Math.max(6, job.progress)} label={t.working} className="mt-2" />
          </div>
          <Button size="sm" variant="ghost" disabled={job.status === 'CANCEL_REQUESTED'} onClick={onStop}>
            {t.stop}
          </Button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-[13.5px] font-semibold text-danger">
          {t.failed}
        </p>
      )}

      {examples && !working && (
        <div>
          {!messages.length && <p className="mb-1.5 text-[12px] font-semibold text-ink-3">{t.tryLabel}</p>}
          <ul className="space-y-1.5">
            {Object.values(fresh ? { whole: t.examples.whole } : t.examples).map((e) => (
              <li key={e}>
                <button type="button" className="text-left text-[13.5px] text-ink-2 underline decoration-line-2 underline-offset-4 hover:decoration-ink" onClick={() => (setText(e), document.getElementById(field)?.focus())}>
                  {e}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={submit} className="relative">
        <label htmlFor={field} className="sr-only">
          {fresh ? t.labelNew : t.label}
        </label>
        <Textarea
          id={field}
          dir="auto"
          value={text}
          maxLength={MAX_COPILOT_TEXT}
          rows={2}
          placeholder={fresh ? t.labelNew : t.label}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void submit();
          }}
          className="min-h-0 resize-none pr-14"
        />
        <IconButton type="submit" label={t.send} variant="primary" className="absolute bottom-2 right-2" disabled={busy || text.trim().length < 2}>
          {starting ? <Spinner className="size-4" /> : <ArrowUp className="size-5" aria-hidden />}
        </IconButton>
      </form>

      {!fresh && (
        <div className="space-y-2.5">
          {chips(t.wholeVideo, FOR_ALL, null)}
          {clip && chips(t.clipN(clip.number), FOR_ONE, clip.id)}
        </div>
      )}
      <p className="text-[12px] text-ink-3">{cost ? t.aiCost(cost) : t.freeCost(mashup.costs.plan)}</p>
    </Card>
  );
}

function Answer({ message, latest, busy, renderCost, count, onUndo, onClip, onRender, onRecord }: { message: CopilotMessageDto; latest: boolean; busy: boolean; renderCost: number | null; count: number; onUndo: (id: string) => void; onClip: (n: number) => void; onRender: () => void; onRecord: () => void }) {
  const all = useT();
  const t = all.copilot;
  const has = (what: CopilotNote['what']) => latest && message.notes.some((n) => n.what === what);
  const act = (icon: ReactNode, label: string, go: () => void) => (
    <Button size="sm" variant="secondary" icon={icon} disabled={busy} onClick={go}>
      {label}
    </Button>
  );
  return (
    <div className="w-fit max-w-[92%] rounded-2xl rounded-bl-md bg-ink/[0.05] px-3.5 py-2.5 text-[14px] text-ink" data-testid="copilot-answer">
      {message.text && <p dir="auto" className="whitespace-pre-wrap break-words">{message.text}</p>}
      <ul className={cn('space-y-1', message.text && message.notes.length > 0 && 'mt-2')}>
        {message.notes.map((n, i) => {
          const words = noteText(all, n);
          const Icon = isDone(n) ? Check : Info;
          return (
            <li key={i} className="flex gap-2 text-[13.5px]">
              <Icon className={cn('mt-0.5 size-4 shrink-0', isDone(n) ? 'text-pitch' : 'text-ink-3')} aria-hidden />
              {latest && message.canUndo && n.n && n.n <= count && CLIP_NOTES.has(n.what) ? (
                <button type="button" className="text-left underline decoration-line-2 underline-offset-4 hover:decoration-ink" title={t.showClip(n.n)} onClick={() => onClip(n.n!)}>
                  {words}
                </button>
              ) : (
                <span>{words}</span>
              )}
            </li>
          );
        })}
      </ul>
      {!message.text && !message.notes.length && <p>{t.nothing}</p>}
      {(message.canUndo || has('ready') || has('no_recording')) && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {has('ready') && renderCost !== null && act(<Clapperboard className="size-4" />, `${t.makeVideo} · ${all.common.credits(renderCost)}`, onRender)}
          {has('no_recording') && act(<Mic className="size-4" />, t.record, onRecord)}
          {message.canUndo && act(<Undo2 className="size-4" />, t.takeBack, () => onUndo(message.id))}
        </div>
      )}
    </div>
  );
}
