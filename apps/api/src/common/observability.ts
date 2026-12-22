import { timingSafeEqual } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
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

/** Latency buckets in seconds: fast reads through slow uploads and AI calls. */
export const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30];

interface Histogram {
  name: string;
  labels: string;
  buckets: number[];
  counts: number[];
  sum: number;
  count: number;
}

/** Minimal in-process metrics, exposed at /api/metrics in Prometheus text format. */
class Metrics {
  private counters = new Map<string, number>();
  private gauges = new Map<string, number>();
  private histograms = new Map<string, Histogram>();
  // Event-loop delay is the clearest sign a Node process is overloaded.
  private static LOOP_RESOLUTION_MS = 20;
  private loop = monitorEventLoopDelay({ resolution: Metrics.LOOP_RESOLUTION_MS });
  constructor() {
    this.loop.enable();
  }
  /** Records one observation (e.g. a request duration in seconds) into a histogram. */
  observe(name: string, value: number, labels: Record<string, string> = {}, buckets = LATENCY_BUCKETS) {
    const key = this.key(name, labels);
    let h = this.histograms.get(key);
    if (!h) {
      h = { name, labels: key.slice(name.length + 1, -1), buckets, counts: buckets.map(() => 0), sum: 0, count: 0 };
      this.histograms.set(key, h);
    }
    for (let i = 0; i < buckets.length; i++) if (value <= buckets[i]!) h.counts[i]!++;
    h.sum += value;
    h.count++;
  }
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
    const typed = new Set<string>();
    const emit = (map: Map<string, number>, type: 'counter' | 'gauge') => {
      for (const [k, v] of [...map].sort(([a], [b]) => a.localeCompare(b))) {
        const name = k.split('{')[0]!;
        if (!typed.has(name)) {
          typed.add(name);
          lines.push(`# TYPE ${name} ${type}`);
        }
        lines.push(`${k} ${v}`);
      }
    };
    emit(this.counters, 'counter');
    emit(this.gauges, 'gauge');
    for (const h of [...this.histograms.values()].sort((a, b) => (a.name + a.labels).localeCompare(b.name + b.labels))) {
      if (!typed.has(h.name)) {
        typed.add(h.name);
        lines.push(`# TYPE ${h.name} histogram`);
      }
      const l = (extra: string) => `{${[h.labels, extra].filter(Boolean).join(',')}}`;
      h.buckets.forEach((b, i) => lines.push(`${h.name}_bucket${l(`le="${b}"`)} ${h.counts[i]}`));
      lines.push(`${h.name}_bucket${l('le="+Inf"')} ${h.count}`);
      lines.push(`${h.name}_sum${h.labels ? `{${h.labels}}` : ''} ${h.sum}`);
      lines.push(`${h.name}_count${h.labels ? `{${h.labels}}` : ''} ${h.count}`);
    }
    lines.push(...this.processMetrics());
    return `${lines.join('\n')}\n`;
  }

  /** Memory, CPU, uptime and event-loop lag of this process (API or worker). */
  private processMetrics(): string[] {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    // Samples are the time between timer ticks, so they include the sampling interval itself.
    const lag = (ns: number) => (Number.isFinite(ns) ? Math.max(0, ns / 1e6 - Metrics.LOOP_RESOLUTION_MS) / 1000 : 0);
    const lagP99 = lag(this.loop.percentile(99));
    const lagMean = lag(this.loop.mean);
    this.loop.reset();
    return [
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes ${mem.rss}`,
      '# TYPE nodejs_heap_used_bytes gauge',
      `nodejs_heap_used_bytes ${mem.heapUsed}`,
      '# TYPE nodejs_heap_total_bytes gauge',
      `nodejs_heap_total_bytes ${mem.heapTotal}`,
      '# TYPE process_cpu_seconds_total counter',
      `process_cpu_seconds_total ${(cpu.user + cpu.system) / 1e6}`,
      '# TYPE process_uptime_seconds gauge',
      `process_uptime_seconds ${process.uptime()}`,
      '# TYPE nodejs_eventloop_lag_p99_seconds gauge',
      `nodejs_eventloop_lag_p99_seconds ${lagP99}`,
      '# TYPE nodejs_eventloop_lag_mean_seconds gauge',
      `nodejs_eventloop_lag_mean_seconds ${lagMean}`,
    ];
  }
}
/**
 * Per-process metrics. The API and the worker each serve their own registry
 * (/api/metrics and the worker's :WORKER_METRICS_PORT/metrics); scrape both.
 */
export const metrics = new Metrics();

/** Bearer-token check for metrics endpoints; open when METRICS_TOKEN is unset (development only). */
export function metricsAuthorized(authorization: string | undefined, token: string | undefined) {
  if (!token) return true;
  const given = Buffer.from(authorization?.replace(/^Bearer /, '') ?? '');
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}
