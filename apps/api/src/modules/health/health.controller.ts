import { Controller, Get, Header, Headers, Res } from '@nestjs/common';
import { env } from '../../config/env';
import { notFound } from '../../common/errors';
import type { Response } from 'express';
import { metrics, metricsAuthorized } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { Public } from '../auth/auth.decorators';
import { collectQueueMetrics, getQueues } from '../jobs/queues';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get()
  live() {
    return { status: 'ok', time: new Date().toISOString() };
  }

  /** Readiness: database, Redis and queue depth. Returns 503 when a dependency is down. */
  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const checks: Record<string, unknown> = {};
    let ok = true;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      checks.database = 'ok';
    } catch {
      checks.database = 'down';
      ok = false;
    }
    try {
      checks.redis = (await this.redis.client.ping()) === 'PONG' ? 'ok' : 'degraded';
      const q = getQueues();
      checks.queues = {
        media: await q.media.getJobCounts('waiting', 'active', 'failed', 'delayed'),
        render: await q.render.getJobCounts('waiting', 'active', 'failed', 'delayed'),
      };
    } catch {
      checks.redis = 'down';
      ok = false;
    }
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'degraded', checks };
  }
}

@Controller('metrics')
export class MetricsController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async metrics(@Headers('authorization') auth?: string) {
    if (!metricsAuthorized(auth, env.METRICS_TOKEN)) throw notFound('Page');
    await collectQueueMetrics();
    // Read from the database so restarts and multiple API replicas agree.
    const since = new Date(Date.now() - 24 * 3600_000);
    const [ai, syncs] = await Promise.all([
      this.prisma.generationJob.aggregate({ where: { createdAt: { gte: since } }, _sum: { costMicrosUsd: true } }),
      this.prisma.providerSync.findMany({ select: { provider: true, resource: true, lastSuccessAt: true, lastAttemptAt: true } }),
    ]);
    metrics.set('ai_cost_usd_24h', (ai._sum.costMicrosUsd ?? 0) / 1_000_000);
    for (const s of syncs) {
      const since = (s.lastSuccessAt ?? new Date(0)).getTime();
      metrics.set('football_sync_last_success_age_seconds', Math.round((Date.now() - since) / 1000), { provider: s.provider, resource: s.resource });
    }
    return metrics.render();
  }
}
