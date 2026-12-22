import { logger } from '../../common/logger';
import { ProviderError } from './types';

/** Rejects if `fn` exceeds `ms`; aborts the underlying request via the signal. */
export async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(parent?.reason);
  parent?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(new Error(`timed out after ${ms}ms`)), ms);
  try {
    return await fn(ctrl.signal);
  } catch (err) {
    if (ctrl.signal.aborted && !parent?.aborted) throw new ProviderError(`timeout after ${ms}ms`, 'timeout', true, 'The AI took too long to answer. Please try again.');
    throw err;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onAbort);
  }
}

export interface RetryOptions {
  retries: number;
  baseDelayMs?: number;
  label: string;
}

/** Exponential backoff with jitter; only retries errors marked retryable. */
export async function withRetry<T>(opts: RetryOptions, fn: (attempt: number) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= opts.retries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      const retryable = err instanceof ProviderError ? err.retryable : false;
      if (!retryable || attempt === opts.retries) break;
      const delay = (opts.baseDelayMs ?? 500) * 2 ** attempt + Math.random() * 250;
      logger.warn({ err, attempt, label: opts.label }, 'provider call failed, retrying');
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

/** Simple semaphore to cap concurrent calls to a vendor from one process. */
export class Semaphore {
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private readonly max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}
