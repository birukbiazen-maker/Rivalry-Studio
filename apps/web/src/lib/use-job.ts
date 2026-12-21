'use client';

import type { JobDto, RenderJobDto } from '@rivalry/shared';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);

/**
 * Follows a background job: server-sent events first, polling as a fallback.
 * Safe to leave and come back — the job keeps running server-side.
 */
export function useJob<T extends JobDto = JobDto>(jobId: string | null | undefined, onDone?: (job: T) => void) {
  const [job, setJob] = useState<T | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!jobId) {
      setJob(null);
      return;
    }
    let stopped = false;
    let poll: ReturnType<typeof setTimeout> | null = null;
    let es: EventSource | null = null;
    let finished = false;
    const accept = (j: T) => {
      if (stopped) return;
      setJob(j);
      if (TERMINAL.has(j.status) && !finished) {
        finished = true;
        es?.close();
        done.current?.(j);
      }
    };
    const startPolling = () => {
      const tick = async () => {
        if (stopped || finished) return;
        try {
          accept(await api<T>(`/jobs/${jobId}`));
        } catch {
          /* transient */
        }
        if (!finished) poll = setTimeout(tick, 1500);
      };
      void tick();
    };
    if (typeof EventSource !== 'undefined') {
      es = new EventSource(`/api/jobs/${jobId}/events`, { withCredentials: true });
      es.onmessage = (e) => {
        try {
          accept(JSON.parse(e.data) as T);
        } catch {
          /* ignore */
        }
      };
      es.onerror = () => {
        es?.close();
        if (!finished) startPolling();
      };
    } else startPolling();
    return () => {
      stopped = true;
      es?.close();
      if (poll) clearTimeout(poll);
    };
  }, [jobId]);

  return job;
}

export type { RenderJobDto };
