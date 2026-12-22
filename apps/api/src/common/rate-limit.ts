import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthedRequest } from '../modules/auth/auth.decorators';
import { env } from '../config/env';
import { tooManyRequests } from './errors';
import { RedisService } from './redis.service';

export interface RateLimitRule {
  /** Bucket name, e.g. "auth-login". */
  key: string;
  limit: number;
  windowSec: number;
  /** Partition by user when signed in, else by IP. */
  by?: 'user' | 'ip';
}

const RATE_LIMIT = 'rivalry:rate-limit';
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMIT, rules);

/** Fixed-window limiter in Redis, shared across API instances. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.getAllAndOverride<RateLimitRule[]>(RATE_LIMIT, [ctx.getHandler(), ctx.getClass()]) ?? [
      { key: 'global', limit: 300, windowSec: 60 },
    ];
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    for (const rule of rules) {
      const who = rule.by === 'ip' || !req.user ? `ip:${req.ip}` : `u:${req.user.id}`;
      const window = Math.floor(Date.now() / 1000 / rule.windowSec);
      const key = `rl:${rule.key}:${who}:${window}`;
      const count = await this.redis.client.incr(key);
      if (count === 1) await this.redis.client.expire(key, rule.windowSec + 1);
      if (count > rule.limit * env.RATE_LIMIT_MULTIPLIER) {
        const retry = rule.windowSec - (Math.floor(Date.now() / 1000) % rule.windowSec);
        throw tooManyRequests(retry);
      }
    }
    return true;
  }
}

/** Imperative check for limits that depend on request data (e.g. email). */
export async function hitLimit(redis: RedisService, key: string, limit: number, windowSec: number): Promise<boolean> {
  const window = Math.floor(Date.now() / 1000 / windowSec);
  const k = `rl:${key}:${window}`;
  const count = await redis.client.incr(k);
  if (count === 1) await redis.client.expire(k, windowSec + 1);
  return count > limit * env.RATE_LIMIT_MULTIPLIER;
}
