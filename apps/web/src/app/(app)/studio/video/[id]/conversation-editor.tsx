'use client';

import { isTalkScene, linesFromText, MAX_LINE_CHARS, MAX_LINES, type SceneLine, type Speaker, SPEAKERS, TALK_SCENES, type TalkScene, type UpdateSceneInput, type VideoProjectDto } from '@sceneai/shared';
import { MessageCircle, Mic, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Select, Textarea } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';

/** The lines worth saving: those with words in them. */
const filled = (lines: SceneLine[]) => lines.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text);

/** What to save for the conversation as typed; null when it is empty or already saved. */
export function savedLines(lines: SceneLine[], saved: SceneLine[] | null): Pick<UpdateSceneInput, 'lines'> | null {
  const now = filled(lines);
  return now.length && JSON.stringify(now) !== JSON.stringify(saved) ? { lines: now } : null;
}

/**
 * Who speaks in a scene: one narrator (`children`, the narration field), or the fan and a
 * rival in turns, each in their own voice. In the places made for it, the two are seen
 * talking, with their words in speech bubbles.
 */
export function ConversationEditor({ project, scene, narration, lines, setLines, onPatch, onPlace, busy, children }: {
  project: VideoProjectDto;
  scene: VideoProjectDto['scenes'][number];
  /** The narrator's words as typed. */
  narration: string;
  lines: SceneLine[] | null;
  setLines: (lines: SceneLine[] | null) => void;
  onPatch: (patch: UpdateSceneInput) => void;
  /** Moves the scene to a place where the two are seen talking. */
  onPlace: (place: TalkScene) => void;
  busy: boolean;
  children: React.ReactNode;
}) {
  const t = useT().videoEditor;
  const am = project.language === 'am';
  const root = useRef<HTMLDivElement>(null);
  const saved = JSON.stringify(scene.lines);
  /** What was last sent (or shown) as saved, and what was sent but not yet answered. */
  const last = useRef(scene.lines);
  const sent = useRef(new Set<string>());
  // Saved words arrive (another scene, a new script): show them. The answer to our own save
  // changes nothing here, so words typed while it was under way aren't lost.
  useEffect(() => {
    if (sent.current.delete(saved)) return;
    last.current = scene.lines;
    setLines(scene.lines);
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (next: SceneLine[] | null) => {
    last.current = next;
    sent.current.add(JSON.stringify(next));
    onPatch({ lines: next });
  };
  const save = (next: SceneLine[]) => {
    const patch = savedLines(next, last.current);
    if (patch) send(patch.lines!);
  };
  const change = (i: number, patch: Partial<SceneLine>) => {
    const next = lines!.map((l, j) => (j === i ? { ...l, ...patch } : l));
    setLines(next);
    return next;
  };
  const start = () => {
    const first = linesFromText(narration);
    setLines(first.length ? first : [{ speaker: 'villain', text: '' }, { speaker: 'hero', text: '' }]);
    save(first);
  };
  const stop = () => {
    setLines(null);
    if (last.current) send(null);
  };
  const seen = !!scene.simulation && isTalkScene(scene.simulation.moment);
  const club = (who: Speaker) => (who === 'hero' ? project.club : project.rivalClub)?.shortName;

  return (
    <div ref={root} className="space-y-3">
      <div role="group" aria-label={t.whoSpeaks} className="flex gap-1 rounded-full bg-ink/[0.06] p-1">
        {(
          [
            [false, t.oneNarrator, Mic],
            [true, t.conversation, MessageCircle],
          ] as const
        ).map(([talk, label, Icon]) => (
          <button
            key={label}
            type="button"
            aria-pressed={!!lines === talk}
            disabled={busy}
            onClick={() => !!lines !== talk && (talk ? start() : stop())}
            className={cn('flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-bold transition', !!lines === talk ? 'bg-paper text-ink shadow-[var(--shadow-card)]' : 'text-ink-3')}
          >
            <Icon className="size-4" aria-hidden /> {label}
          </button>
        ))}
      </div>
      {!lines ? (
        children
      ) : (
        <>
          <ol className="space-y-2" aria-label={t.conversation}>
            {lines.map((l, i) => (
              <li key={i} className={cn('rounded-2xl p-2.5', l.speaker === 'hero' ? 'bg-lime/30' : 'bg-chalk')}>
                <div className="mb-1.5 flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Select aria-label={t.lineSpeaker(i + 1)} value={l.speaker} onChange={(e) => save(change(i, { speaker: e.target.value as Speaker }))}>
                      {SPEAKERS.map((who) => (
                        <option key={who} value={who}>
                          {t.speakers[who]}
                          {club(who) ? ` · ${club(who)}` : ''}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <IconButton
                    label={t.removeLine(i + 1)}
                    size="sm"
                    disabled={lines.length <= 1}
                    onClick={() => {
                      const next = lines.filter((_, j) => j !== i);
                      setLines(next);
                      save(next);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
                <Textarea
                  aria-label={t.lineWords(i + 1)}
                  data-line={i}
                  lang={project.language}
                  rows={2}
                  className={cn('min-h-0', am && 'am')}
                  value={l.text}
                  maxLength={MAX_LINE_CHARS}
                  placeholder={t.linePlaceholder}
                  onChange={(e) => change(i, { text: e.target.value.replace(/\n/g, ' ') })}
                  onBlur={() => save(lines)}
                />
              </li>
            ))}
          </ol>
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus className="size-4" />}
            disabled={lines.length >= MAX_LINES}
            onClick={() => {
              setLines([...lines, { speaker: lines.at(-1)!.speaker === 'hero' ? 'villain' : 'hero', text: '' }]);
              requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>(`[data-line="${lines.length}"]`)?.focus());
            }}
          >
            {t.addLine}
          </Button>
          <p className="text-[12px] text-ink-3">{t.conversationHint}</p>
          {!seen && scene.lines && (
            <div className="space-y-2 rounded-2xl bg-sky-50 p-3">
              <p className="text-[12.5px] font-semibold text-ink-2">{t.heardNotSeen}</p>
              <Field label={t.moveTo} htmlFor="talkplace">
                <Select id="talkplace" value="" disabled={busy} onChange={(e) => e.target.value && onPlace(e.target.value as TalkScene)}>
                  <option value="">{t.choosePlace}</option>
                  {TALK_SCENES.map((p) => (
                    <option key={p} value={p}>
                      {t.talkScenes[p]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
        </>
      )}
    </div>
  );
}
