import 'reflect-metadata';
import { startTracing } from './common/tracing';
import type { RenderJobData } from './modules/jobs/queues';

/**
 * Media worker process: AI asset generation, FFmpeg rendering and scheduled
 * maintenance. Runs separately from the HTTP API so heavy jobs never block requests.
 */
async function main() {
  await startTracing('sceneai-worker');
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
  const { serverMetrics } = await import('./ops/server-metrics');
  const { createServer } = await import('node:http');
  const { musicFile } = await import('./modules/render/music');

  const ctx = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  const media = ctx.get(MediaProcessor);
  const render = ctx.get(RenderProcessor);
  const maintenance = ctx.get(MaintenanceProcessor);

  const takes = new Set(env.WORKER_QUEUES);
  // Pre-synthesise music beds so the first render isn't slowed down.
  if (takes.has('render')) {
    for (const t of ['terrace_drums', 'matchday_pulse', 'tension', 'comedy_bounce'] as const) {
      await musicFile(t).catch((err) => logger.warn({ err, track: t }, 'music synthesis failed'));
    }
  }

  // Only the queues this worker takes (WORKER_QUEUES), so render and AI capacity scale apart.
  const workers = [
    takes.has('media') &&
      new Worker(QUEUE.media, (job) => media.process(job.data.generationJobId, job.attemptsMade + 1, job.opts.attempts ?? 1), {
        connection: createRedis(),
        concurrency: env.MEDIA_CONCURRENCY,
        lockDuration: 5 * 60_000,
      }),
    takes.has('render') &&
      new Worker<RenderJobData>(QUEUE.render, (job) => ('generationJobId' in job.data ? media.process(job.data.generationJobId, job.attemptsMade + 1, job.opts.attempts ?? 1) : render.process(job.data.renderJobId, job.attemptsMade + 1, job.opts.attempts ?? 1)), {
        connection: createRedis(),
        concurrency: env.RENDER_CONCURRENCY,
        lockDuration: 10 * 60_000,
      }),
    takes.has('maintenance') && new Worker(QUEUE.maintenance, (job) => maintenance.process(job.name as never), { connection: createRedis(), concurrency: 1 }),
  ].filter(<W,>(w: W | false): w is W => w !== false);
  for (const w of workers) {
    w.on('failed', (job, err) => logger.warn({ queue: w.name, jobId: job?.id, err: err.message }, 'queue job failed'));
    w.on('error', (err) => logger.error({ err, queue: w.name }, 'worker error'));
  }

  const q = getQueues();
  await q.maintenance.upsertJobScheduler('football-sync', { every: 10 * 60_000 }, { name: 'football-sync' });
  await q.maintenance.upsertJobScheduler('live-scores', { every: 2 * 60_000 }, { name: 'live-scores' });
  await q.maintenance.upsertJobScheduler('match-notices', { every: 60_000 }, { name: 'match-notices' });
  await q.maintenance.upsertJobScheduler('prediction-notices', { every: 5 * 60_000 }, { name: 'prediction-notices' });
  await q.maintenance.upsertJobScheduler('challenge-tick', { every: 60_000 }, { name: 'challenge-tick' });
  await q.maintenance.upsertJobScheduler('reap-stale-jobs', { every: 5 * 60_000 }, { name: 'reap-stale-jobs' });
  await q.maintenance.upsertJobScheduler('send-emails', { every: 60_000 }, { name: 'send-emails' });
  await q.maintenance.upsertJobScheduler('voice-cleanup', { every: 10 * 60_000 }, { name: 'voice-cleanup' });
  await q.maintenance.upsertJobScheduler('guest-sweep', { every: 10 * 60_000 }, { name: 'guest-sweep' });
  await q.maintenance.upsertJobScheduler('send-push', { every: 10_000 }, { name: 'send-push' });
  await q.maintenance.upsertJobScheduler('send-telegram', { every: 10_000 }, { name: 'send-telegram' });
  if (takes.has('maintenance')) await q.maintenance.add('football-sync', {}, { jobId: `football-sync-boot-${Date.now()}` });
  // Job, render and AI counters live in this process; serve them for Prometheus.
  const server = serverMetrics();
  const metricsServer = createServer((req, res) => {
    void (async () => {
      if (req.method !== 'GET' || req.url?.split('?')[0] !== '/metrics' || !metricsAuthorized(req.headers.authorization, env.METRICS_TOKEN)) {
        res.writeHead(404).end();
        return;
      }
      try {
        await Promise.all([collectQueueMetrics(), server.collect()]);
        res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' }).end(metrics.render());
      } catch (err) {
        logger.warn({ err }, 'metrics collection failed');
        res.writeHead(503).end();
      }
    })();
  });
  if (env.WORKER_METRICS_PORT) metricsServer.listen(env.WORKER_METRICS_PORT);
  logger.info({ queues: env.WORKER_QUEUES, renderConcurrency: env.RENDER_CONCURRENCY, mediaConcurrency: env.MEDIA_CONCURRENCY, metricsPort: env.WORKER_METRICS_PORT || null }, 'SceneAi worker ready');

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
