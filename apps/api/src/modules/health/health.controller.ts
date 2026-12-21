import { Controller, Get, Header, Headers, Res } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';
import { notFound } from '../../common/errors';
import type { Response } from 'express';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { Public } from '../auth/auth.decorators';
import { getQueues } from '../jobs/queues';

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
  @Public()
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async metrics(@Headers('authorization') auth?: string) {
    if (env.METRICS_TOKEN) {
      const given = Buffer.from(auth?.replace(/^Bearer /, '') ?? '');
      const want = Buffer.from(env.METRICS_TOKEN);
      if (given.length !== want.length || !timingSafeEqual(given, want)) throw notFound('Page');
    }
    const q = getQueues();
    const [media, render] = await Promise.all([q.media.getJobCounts('waiting', 'active', 'failed'), q.render.getJobCounts('waiting', 'active', 'failed')]);
    for (const [k, v] of Object.entries(media)) metrics.set('queue_jobs', v, { queue: 'media', state: k });
    for (const [k, v] of Object.entries(render)) metrics.set('queue_jobs', v, { queue: 'render', state: k });
    return metrics.render();
  }
}
