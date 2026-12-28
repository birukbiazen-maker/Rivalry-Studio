import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import IORedis, { type Redis } from 'ioredis';
import { env } from '../config/env';

export function createRedis(): Redis {
  return new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null, enableReadyCheck: true, lazyConnect: false });
}

@Injectable()
export class RedisService implements OnApplicationShutdown {
  readonly client: Redis = createRedis();
  private subscriber: Redis | null = null;

  /** A dedicated connection for pub/sub (a subscribed connection can't issue commands). */
  sub(): Redis {
    if (!this.subscriber) this.subscriber = createRedis();
    return this.subscriber;
  }

  /** After the last request, like the database. */
  async onApplicationShutdown() {
    await Promise.allSettled([this.client.quit(), this.subscriber?.quit()]);
  }
}
