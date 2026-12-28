'use client';

import { type MashupDto, sameClips, type TimelineClip, type TimelineClipInput, type TimelineDto, type UpdateMashupInput } from '@sceneai/shared';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/provider';
import { api, ApiError, newKey } from '@/lib/api';

export const mashupKey = (id: string) => ['mashup', id];

/** Takes an answer into the page's copy. Answers can cross: the newest timeline wins, whichever came last. */
export function takeMashup(qc: QueryClient, next: MashupDto) {
  qc.setQueryData<MashupDto>(mashupKey(next.id), (now) => (now && now.timelineVersion > next.timelineVersion ? { ...next, clips: now.clips, timelineVersion: now.timelineVersion } : next));
}

/* ----------------------------------------------------------- the clock */

/** Where the preview is, in ms. Outside React's state: it changes with every frame, and only what shows it redraws. */
export interface Clock {
  get: () => number;
  set: (ms: number) => void;
  /** Moves somewhere else (not by playing there): sounds start over from the new place. */
  jump: (ms: number) => void;
  jumps: () => number;
  watch: (f: () => void) => () => void;
}
export function makeClock(): Clock {
  let now = 0;
  let jumps = 0;
  const watchers = new Set<() => void>();
  const set = (ms: number) => {
    now = Math.max(0, ms);
    watchers.forEach((f) => f());
  };
  return {
    get: () => now,
    set,
    jump: (ms) => {
      jumps++;
      set(ms);
    },
    jumps: () => jumps,
    watch: (f) => {
      watchers.add(f);
      return () => watchers.delete(f);
    },
  };
}
export const useClock = (c: Clock) => useSyncExternalStore(c.watch, c.get, () => 0);

/* -------------------------------------------------------- the timeline */

export type SaveState = 'saved' | 'waiting' | 'saving' | 'failed';
const SAVE_AFTER_MS = 700;
const KEEP_UNDOS = 60;

export const asClip = (c: TimelineClipInput): TimelineClip => ({ ...c, id: `new-${newKey()}` });

/**
 * The timeline being edited: changes show at once, can be undone, and are saved together a
 * moment later. A newer timeline from the server (another tab, a new plan, a video removed)
 * takes its place; one from the copilot is one step more to go back.
 */
export function useTimeline(mashup: MashupDto) {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT().mashup;
  const id = mashup.id;
  const [clips, show] = useState(mashup.clips);
  const [steps, setSteps] = useState({ undo: 0, redo: 0 });
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const at = useRef({
    version: mashup.timelineVersion,
    clips: mashup.clips,
    saved: mashup.clips,
    past: [] as TimelineClip[][],
    future: [] as TimelineClip[][],
    /** Which server ids the clips made here got. */
    ids: new Map<string, string>(),
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    running: null as Promise<boolean> | null,
    /** The last thing the copilot said: a newer one tells that a new timeline is its work. */
    heard: mashup.copilot.messages.at(-1)?.id,
    /** What the last change was part of, so that one drag is one step back. */
    gesture: { name: '', at: 0 },
  }).current;

  const put = (next: TimelineClip[]) => {
    at.clips = next;
    show(next);
    setSteps({ undo: at.past.length, redo: at.future.length });
  };
  /** `keep`: the way back to what was there stays open. */
  const adopt = useCallback((m: Pick<MashupDto, 'clips' | 'timelineVersion'>, keep = false) => {
    clearTimeout(at.timer);
    Object.assign(at, { version: m.timelineVersion, saved: m.clips, past: keep ? [...at.past.slice(-KEEP_UNDOS), at.clips] : [], future: [], gesture: { name: '', at: 0 } });
    if (!keep) at.ids.clear();
    put(m.clips);
    setSaveState('saved');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // While our own save is on its way, a refresh may already show what it did: that isn't news.
  useEffect(() => {
    if (at.running) return;
    const heard = mashup.copilot.messages.at(-1)?.id;
    if (mashup.timelineVersion > at.version) adopt(mashup, heard !== at.heard);
    at.heard = heard;
  }, [mashup, adopt, at]);

  const save = useCallback(async (): Promise<boolean> => {
    clearTimeout(at.timer);
    if (at.running) await at.running;
    if (sameClips(at.clips, at.saved)) {
      setSaveState('saved');
      return true;
    }
    const sending = at.clips;
    setSaveState('saving');
    at.running = (async () => {
      try {
        const res = await api<TimelineDto>(`/mashups/${id}/timeline`, { method: 'PUT', body: { version: at.version, clips: sending.map((c) => ({ ...c, id: at.ids.get(c.id) ?? c.id })) } });
        sending.forEach((c, i) => at.ids.set(c.id, res.clips[i]!.id));
        Object.assign(at, { version: res.version, saved: sending });
        // What the copilot did before this can't be taken back past it.
        qc.setQueryData<MashupDto>(mashupKey(id), (m) => m && { ...m, clips: res.clips, voices: res.voices, timelineVersion: res.version, copilot: { ...m.copilot, messages: m.copilot.messages.map((x) => (x.canUndo ? { ...x, canUndo: false } : x)) } });
        setSaveState(at.clips === sending ? 'saved' : 'waiting');
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'timeline_changed') {
          const latest = await api<MashupDto>(`/mashups/${id}`).catch(() => null);
          if (latest) {
            qc.setQueryData(mashupKey(id), latest);
            adopt(latest);
            toast({ tone: 'info', title: t.changedElsewhere, description: t.changedElsewhereBody });
            return false;
          }
        }
        setSaveState('failed');
        toast({ tone: 'error', title: t.notSaved, description: (e as Error).message });
        return false;
      } finally {
        at.running = null;
      }
    })();
    const ok = await at.running;
    // Changed again while it was being saved.
    return ok && at.clips !== at.saved ? save() : ok;
  }, [adopt, at, id, qc, t, toast]);

  const later = () => {
    clearTimeout(at.timer);
    setSaveState('waiting');
    at.timer = setTimeout(() => void save(), SAVE_AFTER_MS);
  };
  /** `gesture`: changes with the same name, close together, are one step (a drag, typing). */
  const change = (next: TimelineClip[] | ((now: TimelineClip[]) => TimelineClip[]), gesture = '') => {
    const to = typeof next === 'function' ? next(at.clips) : next;
    if (to === at.clips) return;
    const now = Date.now();
    if (!gesture || gesture !== at.gesture.name || now - at.gesture.at > 1200) at.past = [...at.past.slice(-KEEP_UNDOS), at.clips];
    at.gesture = { name: gesture, at: now };
    at.future = [];
    put(to);
    later();
  };
  const step = (from: 'past' | 'future', to: 'past' | 'future') => {
    const clipsThen = at[from].at(-1);
    if (!clipsThen) return;
    at[from] = at[from].slice(0, -1);
    at[to] = [...at[to], at.clips];
    at.gesture = { name: '', at: 0 };
    put(clipsThen);
    later();
  };

  // Leaving the page or the tab: what is waiting goes now.
  useEffect(() => {
    const now = () => {
      if (document.visibilityState === 'hidden' && !sameClips(at.clips, at.saved)) void save();
    };
    document.addEventListener('visibilitychange', now);
    return () => {
      document.removeEventListener('visibilitychange', now);
      if (!sameClips(at.clips, at.saved)) void save();
    };
  }, [at, save]);

  return { clips, change, undo: () => step('past', 'future'), redo: () => step('future', 'past'), canUndo: steps.undo > 0, canRedo: steps.redo > 0, saveState, save, serverId: (clipId: string) => at.ids.get(clipId) ?? clipId };
}

/* ------------------------------------------------ choices and settings */

type Patch = Omit<UpdateMashupInput, 'title'>;
const merge = (a: Patch, b: Patch): Patch => ({ ...(a.choices || b.choices ? { choices: { ...a.choices, ...b.choices } } : {}), ...(a.settings || b.settings ? { settings: { ...a.settings, ...b.settings } } : {}) });

/** The mashup's choices and settings: shown as changed at once, sent together a moment later (a slider changes many times a second). */
export function useChoices(mashup: MashupDto, onError: (e: unknown) => void) {
  const qc = useQueryClient();
  const id = mashup.id;
  const [ahead, setAhead] = useState<Patch>({});
  const at = useRef({ waiting: {} as Patch, timer: undefined as ReturnType<typeof setTimeout> | undefined, running: null as Promise<void> | null, onError }).current;
  at.onError = onError;

  const send = useCallback(async (): Promise<void> => {
    clearTimeout(at.timer);
    if (at.running) await at.running;
    const body = at.waiting;
    if (!Object.keys(body).length) return;
    at.waiting = {};
    at.running = api<MashupDto>(`/mashups/${id}`, { method: 'PATCH', body })
      .then((m) => {
        qc.setQueryData<MashupDto>(mashupKey(id), (now) => now && { ...now, settings: m.settings, choices: m.choices, voices: m.voices });
        // What was changed since is still ahead of the server.
        setAhead(at.waiting);
      })
      .catch((e: unknown) => {
        at.waiting = {};
        setAhead({});
        at.onError(e);
      })
      .finally(() => {
        at.running = null;
      });
    await at.running;
    if (Object.keys(at.waiting).length) await send();
  }, [at, id, qc]);
  const change = (patch: Patch) => {
    at.waiting = merge(at.waiting, patch);
    setAhead((now) => merge(now, patch));
    clearTimeout(at.timer);
    at.timer = setTimeout(() => void send(), 400);
  };
  useEffect(() => () => void send(), [send]);

  const settings = useMemo(() => ({ ...mashup.settings, ...ahead.settings }) as MashupDto['settings'], [mashup.settings, ahead.settings]);
  const choices = useMemo(() => ({ ...mashup.choices, ...ahead.choices }), [mashup.choices, ahead.choices]);
  return { settings, choices, change, send };
}
