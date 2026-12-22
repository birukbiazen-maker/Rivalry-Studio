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
