'use client';

import type { ApiErrorBody } from '@sceneai/shared';
import { clientLocale } from '@/i18n/client-locale';
import { localizeError } from '@/i18n/errors';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
interface Options {
  method?: Method;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
  /** Skip the automatic session refresh (used by auth endpoints). */
  noRefresh?: boolean;
}

let refreshing: Promise<boolean> | null = null;

/** Refreshes the session once, even if many requests 401 at the same time. */
function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'sceneai' } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

async function toError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> = {};
  try {
    body = (await res.json()) as ApiErrorBody;
  } catch {
    /* non-JSON error */
  }
  const fallback =
    res.status >= 500
      ? 'Something went wrong on our side. Please try again in a moment.'
      : res.status === 404
        ? 'We could not find that.'
        : 'That did not work. Please try again.';
  const code = body.code ?? 'http_error';
  return new ApiError(res.status, code, localizeError(code, body.message ?? fallback, clientLocale()), body.details);
}

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const doFetch = () =>
    fetch(`/api${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'same-origin',
      signal: opts.signal,
      headers: {
        'X-Requested-With': 'sceneai',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  let res: Response;
  try {
    res = await doFetch();
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'network_error', localizeError('network_error', "You're offline or our servers can't be reached. Check your connection and try again.", clientLocale()));
  }
  if (res.status === 401 && !opts.noRefresh) {
    // An expired session answers 401 session_expired: refresh and retry. If refreshing fails
    // (signed out elsewhere), retry anyway: the failed refresh cleared the session marker, so
    // the retry is answered as for a signed-out visitor. A visitor with no session gets
    // another code, and nothing is refreshed: there is nothing to refresh, and refreshes are
    // limited per network address, which many people on mobile share.
    const { code } = (await res.clone().json().catch(() => ({}))) as { code?: string };
    if (code === 'session_expired') {
      await refreshSession();
      res = await doFetch();
    }
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('application/json') ? await res.json() : await res.text()) as T;
}

/** Uploads a file (or a recorded blob, given a file name) as `file`, with any extra form fields. */
export async function upload<T>(path: string, file: Blob, opts: { name?: string; fields?: Record<string, string> } = {}): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(opts.fields ?? {})) form.append(k, v);
  form.append('file', file, opts.name ?? (file instanceof File ? file.name : 'upload'));
  return uploadForm<T>(path, form);
}

/** Sends a form with files. */
export async function uploadForm<T>(path: string, form: FormData): Promise<T> {
  const send = () => fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'sceneai' }, body: form });
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  if (!res.ok) throw await toError(res);
  return (await res.json()) as T;
}

/** Sends one part of a big file as it is, telling how far it got (fetch can't). */
export async function sendPart(path: string, part: Blob, opts: { signal: AbortSignal; onProgress: (bytes: number) => void }): Promise<void> {
  const send = () =>
    new Promise<Response>((resolve, reject) => {
      const x = new XMLHttpRequest();
      const stop = () => x.abort();
      const over = () => opts.signal.removeEventListener('abort', stop);
      x.open('PUT', `/api${path}`);
      x.setRequestHeader('X-Requested-With', 'sceneai');
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      // Two minutes for four megabytes: slower than that, the connection has gone quiet.
      x.timeout = 120_000;
      x.upload.onprogress = (e) => opts.onProgress(e.loaded);
      x.onload = () => (over(), resolve(new Response(x.responseText, { status: x.status, headers: { 'Content-Type': x.getResponseHeader('Content-Type') ?? 'text/plain' } })));
      x.onerror = x.ontimeout = () => (over(), reject(new ApiError(0, 'network_error', localizeError('network_error', "You're offline or our servers can't be reached. Check your connection and try again.", clientLocale()))));
      x.onabort = () => (over(), reject(new DOMException('Stopped', 'AbortError')));
      opts.signal.addEventListener('abort', stop, { once: true });
      x.send(part);
    });
  if (opts.signal.aborted) throw new DOMException('Stopped', 'AbortError');
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  if (!res.ok) throw await toError(res);
}

/** Fetches a file from the API (a sound to play, say). */
export async function fetchBlob(path: string, init: { method?: Method; body?: unknown } = {}): Promise<Blob> {
  const send = () => fetch(`/api${path}`, { method: init.method ?? 'GET', credentials: 'same-origin', headers: { 'X-Requested-With': 'sceneai', ...(init.body ? { 'Content-Type': 'application/json' } : {}) }, body: init.body ? JSON.stringify(init.body) : undefined });
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  if (!res.ok) throw await toError(res);
  return res.blob();
}

/** Downloads a binary API response as a file. */
export async function download(path: string, filename: string, init?: { method?: Method; body?: unknown }) {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'sceneai', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) throw await toError(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
