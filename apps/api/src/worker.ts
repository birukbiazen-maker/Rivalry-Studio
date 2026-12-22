import 'reflect-metadata';
import { startTracing } from './common/tracing';

/**
 * Media worker process: AI asset generation, FFmpeg rendering and scheduled
 * maintenance. Runs separately from the HTTP API so heavy jobs never block requests.
 */
async function main() {
  await startTracing('rivalry-worker');
  const { NestFactory } = await import('@nestjs/core');
  const { Worker } = await import('bullmq');
  const { env } = await import('./config/env');
  const { logger } = await import('./common/logger');
  const { createRedis } = await import('./common/redis.service');
  const { WorkerModule } = await import('./worker.module');
  const { MediaProcessor } = await import('./modules/render/media.processor');
  const { RenderProcessor } = await import('./modules/render/render.processor');
  const { MaintenanceProcessor } = await import('./modules/render/maintenance.processor');
  const { getQueues, QUEUE, closeQueues, collectQueueMetrics } = await import('./modules/jobs/queues');
  const { metrics, metricsAuthorized } = await import('./common/observability');
  const { createServer } = await import('node:http');
  const { musicFile } = await import('./modules/render/music');

  const ctx = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  const media = ctx.get(MediaProcessor);
  const render = ctx.get(RenderProcessor);
  const maintenance = ctx.get(MaintenanceProcessor);

  // Pre-synthesise music beds so the first render isn't slowed down.
  for (const t of ['terrace_drums', 'matchday_pulse', 'tension', 'comedy_bounce'] as const) {
    await musicFile(t).catch((err) => logger.warn({ err, track: t }, 'music synthesis failed'));
  }

  const workers = [
    new Worker(QUEUE.media, (job) => media.process(job.data.generationJobId, job.attemptsMade + 1, job.opts.attempts ?? 1), {
      connection: createRedis(),
      concurrency: 4,
      lockDuration: 5 * 60_000,
    }),
    new Worker(QUEUE.render, (job) => render.process(job.data.renderJobId, job.attemptsMade + 1, job.opts.attempts ?? 1), {
      connection: createRedis(),
      concurrency: env.RENDER_CONCURRENCY,
      lockDuration: 10 * 60_000,
    }),
    new Worker(QUEUE.maintenance, (job) => maintenance.process(job.name as never), { connection: createRedis(), concurrency: 1 }),
  ];
  for (const w of workers) {
    w.on('failed', (job, err) => logger.warn({ queue: w.name, jobId: job?.id, err: err.message }, 'queue job failed'));
    w.on('error', (err) => logger.error({ err, queue: w.name }, 'worker error'));
  }

  const q = getQueues();
  await q.maintenance.upsertJobScheduler('football-sync', { every: 10 * 60_000 }, { name: 'football-sync' });
  await q.maintenance.upsertJobScheduler('challenge-tick', { every: 60_000 }, { name: 'challenge-tick' });
  await q.maintenance.upsertJobScheduler('reap-stale-jobs', { every: 5 * 60_000 }, { name: 'reap-stale-jobs' });
  await q.maintenance.upsertJobScheduler('send-emails', { every: 60_000 }, { name: 'send-emails' });
  await q.maintenance.upsertJobScheduler('send-push', { every: 10_000 }, { name: 'send-push' });
  await q.maintenance.add('football-sync', {}, { jobId: `football-sync-boot-${Date.now()}` });
  // Job, render and AI counters live in this process; serve them for Prometheus.
  const metricsServer = createServer((req, res) => {
    void (async () => {
      if (req.method !== 'GET' || req.url?.split('?')[0] !== '/metrics' || !metricsAuthorized(req.headers.authorization, env.METRICS_TOKEN)) {
        res.writeHead(404).end();
        return;
      }
      try {
        await collectQueueMetrics();
        res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' }).end(metrics.render());
      } catch (err) {
        logger.warn({ err }, 'metrics collection failed');
        res.writeHead(503).end();
      }
    })();
  });
  if (env.WORKER_METRICS_PORT) metricsServer.listen(env.WORKER_METRICS_PORT);
  logger.info({ renderConcurrency: env.RENDER_CONCURRENCY, metricsPort: env.WORKER_METRICS_PORT || null }, 'Rivalry worker ready');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'worker shutting down — finishing active jobs');
    metricsServer.close();
    await Promise.allSettled(workers.map((w) => w.close()));
    await closeQueues();
    await ctx.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
