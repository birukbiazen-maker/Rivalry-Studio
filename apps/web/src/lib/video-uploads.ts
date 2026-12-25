'use client';

import type { MashupDto, MashupSourceDto } from '@sceneai/shared';
import { useSyncExternalStore } from 'react';
import { api, ApiError, sendPart } from './api';

/** A file on its way to a mashup, as the screens show it. */
export interface VideoUpload {
  sourceId: string;
  name: string;
  bytes: number;
  sent: number;
  /** sending; waiting: the connection is gone, it goes on by itself; failed: it needs a push. */
  state: 'sending' | 'waiting' | 'failed';
  error: string | null;
}

interface Live extends VideoUpload {
  mashupId: string;
  file: Blob;
  partBytes: number;
  missing: number[];
  /** Bytes of the parts being sent right now. */
  underway: Map<number, number>;
  arrived: number;
  stop: AbortController;
  done: (m: MashupDto) => void;
}

/**
 * Uploads live here, not on a page: one goes on while its owner looks around the app, and
 * comes back by itself when the connection does. Only leaving the site ends it; the parts
 * that arrived are kept, so choosing the same file again picks up where it stopped.
 */
const live = new Map<string, Live>();
let shown: ReadonlyMap<string, VideoUpload> = new Map();
const watchers = new Set<() => void>();
let drawn = 0;

function show(now = true) {
  // Progress comes many times a second: a few updates are enough to see it move.
  if (!now && Date.now() - drawn < 150) return;
  drawn = Date.now();
  shown = new Map([...live].map(([id, u]) => [id, { sourceId: id, name: u.name, bytes: u.bytes, sent: u.sent, state: u.state, error: u.error }]));
  watchers.forEach((w) => w());
}

const warn = (e: BeforeUnloadEvent) => e.preventDefault();
function watchLeaving() {
  window.removeEventListener('beforeunload', warn);
  if ([...live.values()].some((u) => u.state !== 'failed')) window.addEventListener('beforeunload', warn);
}

const none: ReadonlyMap<string, VideoUpload> = new Map();
export const useVideoUploads = () =>
  useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => shown,
    () => none,
  );

const AT_ONCE = 2;
const TRIES = 8;
/** Waits, or until the connection is back. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const go = () => {
      clearTimeout(timer);
      window.removeEventListener('online', go);
      signal.removeEventListener('abort', go);
      resolve();
    };
    const timer = setTimeout(go, ms);
    window.addEventListener('online', go);
    signal.addEventListener('abort', go);
  });

/** Worth another try: no connection, too many at once, or trouble on our side. */
const passing = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);

async function send(u: Live) {
  const { signal } = u.stop;
  const count = () => {
    u.sent = Math.min(u.bytes, u.arrived + [...u.underway.values()].reduce((a, b) => a + b, 0));
  };
  let tries = 0;
  /** Runs one request until it gets through, with longer and longer waits. */
  const through = async <T,>(work: () => Promise<T>): Promise<T> => {
    for (;;) {
      try {
        const out = await work();
        tries = 0;
        if (u.state === 'waiting') u.state = 'sending';
        return out;
      } catch (e) {
        if (signal.aborted || !passing(e) || ++tries > TRIES) throw e;
        u.state = 'waiting';
        show();
        await pause(Math.min(30_000, 1000 * 2 ** (tries - 1)), signal);
        if (signal.aborted) throw e;
      }
    }
  };
  try {
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let n = u.missing.shift(); n !== undefined; n = u.missing.shift()) {
          const part = n;
          const body = u.file.slice(part * u.partBytes, (part + 1) * u.partBytes);
          try {
            await through(() =>
              sendPart(`/mashups/${u.mashupId}/sources/${u.sourceId}/parts/${part}`, body, {
                signal,
                onProgress: (bytes) => {
                  u.underway.set(part, Math.min(bytes, body.size));
                  count();
                  show(false);
                },
              }),
            );
          } catch (e) {
            u.missing.unshift(part);
            throw e;
          } finally {
            u.underway.delete(part);
          }
          u.arrived += body.size;
          count();
          show();
        }
      }),
    );
    const mashup = await through(() => api<MashupDto>(`/mashups/${u.mashupId}/sources/${u.sourceId}/complete`, { method: 'POST' }));
    live.delete(u.sourceId);
    u.done(mashup);
  } catch (e) {
    if (live.get(u.sourceId) !== u) return; // stopped, or started over
    // The other part of the pair stops too.
    u.stop.abort();
    u.state = 'failed';
    u.error = (e as Error).message;
  }
  watchLeaving();
  show();
}

/** Starts (or goes on with) sending a file whose place the server has already made. */
export function sendVideo(mashupId: string, source: MashupSourceDto, file: Blob, done: (m: MashupDto) => void) {
  const at = source.upload;
  if (!at) return;
  stopVideo(source.id);
  const got = new Set(at.received);
  const missing = Array.from({ length: at.parts }, (_, n) => n).filter((n) => !got.has(n));
  const arrived = at.received.reduce((sum, n) => sum + (n === at.parts - 1 ? at.bytes - n * at.partBytes : at.partBytes), 0);
  const u: Live = { sourceId: source.id, mashupId, name: at.name, bytes: at.bytes, sent: arrived, arrived, state: 'sending', error: null, file, partBytes: at.partBytes, missing, underway: new Map(), stop: new AbortController(), done };
  live.set(source.id, u);
  watchLeaving();
  show();
  void send(u);
}

/** One more try for an upload that gave up. The file is still at hand. */
export function resumeVideo(sourceId: string) {
  const u = live.get(sourceId);
  if (!u || u.state !== 'failed') return;
  Object.assign(u, { state: 'sending', error: null, stop: new AbortController(), underway: new Map() });
  watchLeaving();
  show();
  void send(u);
}

export function stopVideo(sourceId: string) {
  const u = live.get(sourceId);
  if (!u) return;
  live.delete(sourceId);
  u.stop.abort();
  watchLeaving();
  show();
}

/** Whether a file is the one an unfinished upload was for. */
export const sameFile = (upload: NonNullable<MashupSourceDto['upload']>, file: File) => file.size === upload.bytes && file.name.slice(0, 200) === upload.name;
