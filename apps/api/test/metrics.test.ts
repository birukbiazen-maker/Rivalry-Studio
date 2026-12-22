import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import type { PrismaService } from '../src/common/prisma.service';
import { getQueues } from '../src/modules/jobs/queues';
import { bootApp, fan, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));

const gauge = (text: string, series: string) => Number(new RegExp(`^${series.replace(/[{}"[\]]/g, '\\$&')} (\\S+)$`, 'm').exec(text)?.[1]);

describe('metrics', () => {
  it('exposes typed queue, AI cost and freshness gauges for alerting', async () => {
    const f = await fan(app, prisma);
    await prisma.generationJob.create({ data: { userId: f.id, type: 'IMAGE', status: 'SUCCEEDED', idempotencyKey: `metrics-${Date.now()}`, input: {}, costMicrosUsd: 2_500_000 } });
    // A render waiting with no worker to pick it up (back-dated for when it is the only one).
    const job = await getQueues().render.add('render', { renderJobId: 'metrics-test' }, { jobId: `metrics-${Date.now()}`, timestamp: Date.now() - 120_000 });
    try {
      const res = await request(app.getHttpServer()).get('/api/metrics').expect(200);
      expect(res.text).toContain('# TYPE queue_jobs gauge');
      expect(res.text).toContain('# TYPE http_requests_total counter');
      expect(gauge(res.text, 'queue_jobs{queue="render",state="waiting"}')).toBeGreaterThanOrEqual(1);
      // Other test files may leave real renders waiting ahead of ours; the gauge reports the queue head.
      const [head] = await getQueues().render.getJobs(['waiting'], 0, 0, true);
      const expected = (Date.now() - head!.timestamp) / 1000;
      const oldest = gauge(res.text, 'queue_oldest_waiting_seconds{queue="render"}');
      expect(oldest).toBeGreaterThan(0);
      expect(Math.abs(oldest - expected)).toBeLessThan(5);
      expect(gauge(res.text, 'ai_cost_usd_24h')).toBeGreaterThanOrEqual(2.5);
    } finally {
      await job.remove();
    }
  });

  it('exposes request latency buckets and process health in valid Prometheus format', async () => {
    const server = request(app.getHttpServer());
    await server.get('/api/health').expect(200);
    const res = await server.get('/api/metrics').expect(200);
    expect(res.text).toContain('# TYPE http_request_duration_seconds histogram');
    const series = (name: string) => res.text.split('\n').filter((l) => l.startsWith(name));
    // Cumulative buckets ending in +Inf, which equals _count.
    const buckets = series('http_request_duration_seconds_bucket{method="GET",status="2xx"');
    expect(buckets.length).toBe(13);
    const counts = buckets.map((l) => Number(l.split(' ').pop()));
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(buckets.at(-1)).toContain('le="+Inf"');
    expect(Number(series('http_request_duration_seconds_count{method="GET",status="2xx"}')[0]!.split(' ').pop())).toBe(counts.at(-1));
    for (const name of ['process_resident_memory_bytes', 'nodejs_heap_used_bytes', 'process_cpu_seconds_total', 'process_uptime_seconds', 'nodejs_eventloop_lag_p99_seconds']) {
      expect(gauge(res.text, name), name).toBeGreaterThanOrEqual(0);
    }
    expect(gauge(res.text, 'process_resident_memory_bytes')).toBeGreaterThan(10_000_000);
    // Every metric is declared once (Prometheus refuses duplicate TYPE lines).
    const types = res.text.split('\n').filter((l) => l.startsWith('# TYPE ')).map((l) => l.split(' ')[2]);
    expect(new Set(types).size).toBe(types.length);
  });

  it('requires the bearer token when METRICS_TOKEN is set', async () => {
    const previous = env.METRICS_TOKEN;
    Object.assign(env, { METRICS_TOKEN: 'metrics-test-token-0123456789' });
    try {
      await request(app.getHttpServer()).get('/api/metrics').expect(404);
      await request(app.getHttpServer()).get('/api/metrics').set('Authorization', 'Bearer wrong-token').expect(404);
      await request(app.getHttpServer()).get('/api/metrics').set('Authorization', 'Bearer metrics-test-token-0123456789').expect(200);
    } finally {
      Object.assign(env, { METRICS_TOKEN: previous });
    }
  });
});
