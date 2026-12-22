import { Body, Controller, Delete, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, Public } from '../auth/auth.decorators';
import { PushService } from './push.service';

const b64url = z.string().min(16).max(200).regex(/^[A-Za-z0-9_-]+=*$/);
const subscriptionSchema = z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: b64url, auth: b64url }) });
const endpointSchema = z.object({ endpoint: z.string().url().max(1000) });

@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Whether push is on, and the VAPID public key browsers subscribe with. */
  @Public()
  @Get('config')
  config() {
    return this.push.config();
  }

  @RateLimit({ key: 'push-subscribe', limit: 20, windowSec: 3600 })
  @Post('subscriptions')
  subscribe(@CurrentUser() user: AuthUser, @Body(zod(subscriptionSchema)) body: z.infer<typeof subscriptionSchema>, @Req() req: Request) {
    return this.push.subscribe(user.id, body, req.headers['user-agent'] ?? null);
  }

  @HttpCode(200)
  @Delete('subscriptions')
  unsubscribe(@CurrentUser() user: AuthUser, @Body(zod(endpointSchema)) body: { endpoint: string }) {
    return this.push.unsubscribe(user.id, body.endpoint);
  }
}
