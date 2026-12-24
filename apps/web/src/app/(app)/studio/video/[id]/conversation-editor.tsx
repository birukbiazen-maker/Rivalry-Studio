'use client';

import { type AnimatedScene, type Chant, chantFromText, chantPaceIn, CHANT_MAX_MS, isTalkScene, linesFromText, MAX_LINE_CHARS, MAX_LINES, type SceneLine, type Speaker, SPEAKERS, TALK_SCENES, type TalkScene, type UpdateSceneInput, type VideoProjectDto } from '@sceneai/shared';
import { Megaphone, MessageCircle, Mic, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Select, Textarea } from '@/components/ui/form';
import { cn } from '@/lib/cn';
import { useT } from '@/i18n/provider';
import { ChantLines, savedChant } from './chant-editor';

/** The lines worth saving: those with words in them. */
const filled = (lines: SceneLine[]) => lines.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text);

/** What to save for the conversation as typed; null when it is empty or already saved. */
export function savedLines(lines: SceneLine[], saved: SceneLine[] | null): Pick<UpdateSceneInput, 'lines'> | null {
  const now = filled(lines);
  return now.length && JSON.stringify(now) !== JSON.stringify(saved) ? { lines: now } : null;
}

/**
 * Keeps words being typed and words saved apart. `last` is what was last sent (or shown) as
 * saved. Saved words arrive (another scene, a new script): show them. The answer to our own
 * save (`mark`) changes nothing here, so words typed while it was under way aren't lost.
 */
function useSaved<T>(saved: T | null, show: (value: T | null) => void) {
  const key = JSON.stringify(saved);
  const last = useRef(saved);
  const sent = useRef(new Set<string>());
  useEffect(() => {
    if (sent.current.delete(key)) return;
    last.current = saved;
    show(saved);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const mark = (next: T | null) => {
    last.current = next;
    sent.current.add(JSON.stringify(next));
  };
  return { last, mark };
}

/**
 * Who speaks in a scene: one narrator (`children`, the narration field); the fan and a
 * rival in turns, each in their own voice; or a crowd of fans, chanting on a drum's beat.
 * In the places made for it they are seen, with their words in bubbles or lighting up.
 */
export function SaidEditor({ project, scene, narration, lines, setLines, chant, setChant, onPatch, onPlace, busy, children }: {
  project: VideoProjectDto;
  scene: VideoProjectDto['scenes'][number];
  /** The narrator's words as typed. */
  narration: string;
  lines: SceneLine[] | null;
  setLines: (lines: SceneLine[] | null) => void;
  chant: Chant | null;
  setChant: (chant: Chant | null) => void;
  onPatch: (patch: UpdateSceneInput) => void;
  /** Moves the scene to a place where they are seen talking, or chanting. */
  onPlace: (place: AnimatedScene) => void;
  busy: boolean;
  children: React.ReactNode;
}) {
  const t = useT().videoEditor;
  const am = project.language === 'am';
  const root = useRef<HTMLDivElement>(null);
  const { last, mark } = useSaved(scene.lines, setLines);
  const { last: lastChant, mark: markChant } = useSaved(scene.chant, setChant);

  const send = (next: SceneLine[] | null) => {
    mark(next);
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
  const saveChant = (next: Chant) => {
    const patch = savedChant(next, lastChant.current);
    if (!patch) return;
    markChant(patch.chant!);
    onPatch(patch);
  };
  /** A narrator's words carry over where they can: as lines, or as something to shout. */
  const mode = chant ? 'chant' : lines ? 'talk' : 'narrator';
  const choose = (next: typeof mode) => {
    if (next === mode) return;
    if (next === 'talk') {
      const first = linesFromText(narration);
      setChant(null);
      setLines(first.length ? first : [{ speaker: 'villain', text: '' }, { speaker: 'hero', text: '' }]);
      save(first);
    } else if (next === 'chant') {
      const first = chantFromText(narration);
      const start: Chant = { lines: first.length ? first : [{ by: 'leader', text: '' }, { by: 'crowd', text: '' }], pace: chantPaceIn(first, CHANT_MAX_MS) ?? 'steady', times: 1 };
      setLines(null);
      setChant(start);
      saveChant(start);
    } else {
      setLines(null);
      setChant(null);
      if (lastChant.current) {
        markChant(null);
        onPatch({ chant: null });
      } else if (last.current) send(null);
    }
  };
  const seen = !!scene.simulation && isTalkScene(scene.simulation.moment);
  const club = (who: Speaker) => (who === 'hero' ? project.club : project.rivalClub)?.shortName;

  return (
    <div ref={root} className="space-y-3">
      <div role="group" aria-label={t.whoSpeaks} className="flex gap-1 rounded-full bg-ink/[0.06] p-1">
        {(
          [
            ['narrator', t.oneNarrator, Mic],
            ['talk', t.conversation, MessageCircle],
            ['chant', t.chant, Megaphone],
          ] as const
        ).map(([m, label, Icon]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            disabled={busy}
            onClick={() => choose(m)}
            className={cn('flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-[13px] font-bold transition', mode === m ? 'bg-paper text-ink shadow-[var(--shadow-card)]' : 'text-ink-3')}
          >
            <Icon className="size-4 shrink-0 max-sm:hidden" aria-hidden /> {label}
          </button>
        ))}
      </div>
      {chant ? (
        <ChantLines project={project} scene={scene} chant={chant} setChant={setChant} onSave={saveChant} onPlace={onPlace} busy={busy} />
      ) : !lines ? (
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
