import { Queue, type JobsOptions } from 'bullmq';
import { metrics } from '../../common/observability';
import { createRedis } from '../../common/redis.service';

export const QUEUE = { media: 'sceneai-media', render: 'sceneai-render', maintenance: 'sceneai-maintenance' } as const;

export interface MediaJobData {
  generationJobId: string;
}
/** The queue for work that keeps a processor busy: renders, and getting uploaded videos ready to cut. */
export type RenderJobData = { renderJobId: string } | MediaJobData;
export type MaintenanceJobName = 'football-sync' | 'live-scores' | 'match-notices' | 'prediction-notices' | 'challenge-tick' | 'reap-stale-jobs' | 'send-emails' | 'send-push' | 'send-telegram' | 'voice-cleanup' | 'guest-sweep';

export const DEFAULT_JOB_OPTS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 2000 },
  removeOnFail: { count: 5000 },
};

let queues: { media: Queue<MediaJobData>; render: Queue<RenderJobData>; maintenance: Queue } | null = null;

export function getQueues() {
  if (!queues) {
    const connection = createRedis();
    queues = {
      media: new Queue<MediaJobData>(QUEUE.media, { connection, defaultJobOptions: DEFAULT_JOB_OPTS }),
      render: new Queue<RenderJobData>(QUEUE.render, { connection, defaultJobOptions: { ...DEFAULT_JOB_OPTS, attempts: 2 } }),
      maintenance: new Queue(QUEUE.maintenance, { connection, defaultJobOptions: { attempts: 1, removeOnComplete: { count: 200 }, removeOnFail: { count: 500 } } }),
    };
  }
  return queues;
}

export async function closeQueues() {
  if (!queues) return;
  await Promise.allSettled([queues.media.close(), queues.render.close(), queues.maintenance.close()]);
  queues = null;
}

/**
 * Queue gauges, refreshed at scrape time. `queue_oldest_waiting_seconds` is
 * the autoscaling signal for render workers: it grows as soon as renders
 * arrive faster than the workers finish them.
 */
export async function collectQueueMetrics() {
  const q = getQueues();
  const now = Date.now();
  for (const [name, queue] of [['media', q.media], ['render', q.render]] as const) {
    const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
    for (const [state, n] of Object.entries(counts)) metrics.set('queue_jobs', n, { queue: name, state });
    const [oldest] = await queue.getJobs(['waiting'], 0, 0, true);
    metrics.set('queue_oldest_waiting_seconds', oldest ? Math.max(0, Math.round((now - oldest.timestamp) / 1000)) : 0, { queue: name });
  }
}
