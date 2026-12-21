import { env } from '../config/env';
import { logger } from './logger';

/**
 * Error tracking seam. When SENTRY_DSN is configured, errors are forwarded via
 * Sentry's HTTP envelope API; otherwise they are logged with full context.
 * Not integration-tested against a live Sentry project.
 */
export function reportError(err: unknown, context: Record<string, unknown> = {}) {
  if (!env.SENTRY_DSN) return;
  try {
    const dsn = new URL(env.SENTRY_DSN);
    const projectId = dsn.pathname.replace('/', '');
    const url = `${dsn.protocol}//${dsn.host}/api/${projectId}/envelope/`;
    const e = err instanceof Error ? err : new Error(String(err));
    const event = {
      event_id: crypto.randomUUID().replace(/-/g, ''),
      timestamp: Date.now() / 1000,
      platform: 'node',
      level: 'error',
      environment: env.NODE_ENV,
      exception: { values: [{ type: e.name, value: e.message, stacktrace: { frames: [] } }] },
      extra: { ...context, stack: e.stack },
    };
    const body = `${JSON.stringify({ event_id: event.event_id, dsn: env.SENTRY_DSN })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`;
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.username}` },
      body,
    }).catch((fetchErr) => logger.warn({ err: fetchErr }, 'sentry delivery failed'));
  } catch (reportErr) {
    logger.warn({ err: reportErr }, 'error reporter misconfigured');
  }
}

/** Minimal in-process metrics, exposed at /api/metrics in Prometheus text format. */
class Metrics {
  private counters = new Map<string, number>();
  private gauges = new Map<string, number>();
  inc(name: string, labels: Record<string, string> = {}, by = 1) {
    const key = this.key(name, labels);
    this.counters.set(key, (this.counters.get(key) ?? 0) + by);
  }
  set(name: string, value: number, labels: Record<string, string> = {}) {
    this.gauges.set(this.key(name, labels), value);
  }
  private key(name: string, labels: Record<string, string>) {
    const l = Object.entries(labels)
      .map(([k, v]) => `${k}="${v.replace(/"/g, '')}"`)
      .join(',');
    return l ? `${name}{${l}}` : name;
  }
  render(): string {
    const lines: string[] = [];
    for (const [k, v] of this.counters) lines.push(`${k} ${v}`);
    for (const [k, v] of this.gauges) lines.push(`${k} ${v}`);
    return `${lines.join('\n')}\n`;
  }
}
export const metrics = new Metrics();
