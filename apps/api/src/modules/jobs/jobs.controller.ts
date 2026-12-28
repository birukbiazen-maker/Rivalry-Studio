import { type BeforeApplicationShutdown, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RedisService } from '../../common/redis.service';
import { AllowGuest, type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { JobsService, TERMINAL } from './jobs.service';

@AllowGuest()
@Controller('jobs')
export class JobsController implements BeforeApplicationShutdown {
  private readonly watching = new Set<() => void>();
  private stopping = false;

  constructor(
    private readonly jobs: JobsService,
    private readonly redis: RedisService,
  ) {}

  /** Whoever watches a job would keep the server from stopping; their page goes on asking the next one. */
  beforeApplicationShutdown() {
    this.stopping = true;
    for (const close of this.watching) close();
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.jobs.get(user.id, id);
  }

  @HttpCode(200)
  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.jobs.cancel(user.id, id);
  }

  /** Server-sent events stream of job progress. Clients fall back to polling GET /jobs/:id. */
  @Get(':id/events')
  async events(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const initial = await this.jobs.get(user.id, id);
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    send(initial);
    if (TERMINAL.includes(initial.status as never) || this.stopping) return res.end();

    const sub = this.redis.client.duplicate();
    const channel = this.jobs.channel(id);
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
    const close = () => {
      if (!this.watching.delete(close)) return;
      clearInterval(heartbeat);
      sub.quit().catch(() => undefined);
      res.end();
    };
    this.watching.add(close);
    req.on('close', close);
    sub.on('message', (_ch, msg) => {
      res.write(`data: ${msg}\n\n`);
      try {
        if (TERMINAL.includes(JSON.parse(msg).status)) close();
      } catch {
        /* ignore malformed */
      }
    });
    await sub.subscribe(channel).catch(() => undefined);
    if (!this.watching.has(close)) return;
    // Close the gap between the first read and the subscription.
    const latest = await this.jobs.get(user.id, id);
    send(latest);
    if (TERMINAL.includes(latest.status as never)) close();
  }
}
