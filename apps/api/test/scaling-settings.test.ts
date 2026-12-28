import { describe, expect, it } from 'vitest';
import { envSchema } from '../src/config/env';

const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32) };
const parse = (extra: Record<string, string> = {}) => envSchema.safeParse({ ...base, ...extra });

describe('secrets', () => {
  const live = (extra: Record<string, string>) => {
    const r = parse({ NODE_ENV: 'production', ...extra });
    return r.success ? [] : r.error.issues.filter((i) => /SECRET$/.test(String(i.path[0])) && /source code|differ/.test(i.message)).map((i) => i.path[0]);
  };

  it('of a live site are its own: not the examples in this repository, and not one for everything', () => {
    expect(live({})).toEqual([]);
    expect(live({ JWT_ACCESS_SECRET: 'dev-only-access-secret-change-me-0123456789' })).toEqual(['JWT_ACCESS_SECRET']);
    expect(live({ MEDIA_SIGNING_SECRET: 'ci-only-media-secret-0123456789abcdef0123456789a' })).toEqual(['MEDIA_SIGNING_SECRET']);
    expect(live({ MEDIA_SIGNING_SECRET: 'a'.repeat(32) })).toEqual(['JWT_ACCESS_SECRET', 'MEDIA_SIGNING_SECRET']);
  });
});

describe('scaling settings', () => {
  it('defaults: 2 renders, 4 AI jobs and 20 database connections per process', () => {
    const r = parse();
    expect(r.success && { render: r.data.RENDER_CONCURRENCY, media: r.data.MEDIA_CONCURRENCY, pool: r.data.DATABASE_POOL_MAX }).toEqual({ render: 2, media: 4, pool: 20 });
  });

  it('reads them from the environment (as Docker Compose passes them)', () => {
    const r = parse({ RENDER_CONCURRENCY: '3', MEDIA_CONCURRENCY: '12', DATABASE_POOL_MAX: '8' });
    expect(r.success && [r.data.RENDER_CONCURRENCY, r.data.MEDIA_CONCURRENCY, r.data.DATABASE_POOL_MAX]).toEqual([3, 12, 8]);
  });

  it('a worker takes every queue unless told to take some only', () => {
    const all = parse();
    expect(all.success && all.data.WORKER_QUEUES).toEqual(['media', 'render', 'maintenance']);
    const render = parse({ WORKER_QUEUES: ' render , render' });
    expect(render.success && render.data.WORKER_QUEUES).toEqual(['render']);
    expect(parse({ WORKER_QUEUES: 'render,videos' }).success).toBe(false); // a typo must not silently take nothing
    expect(parse({ WORKER_QUEUES: ' , ' }).success).toBe(false);
  });

  it('refuses values that would stall or flood a process', () => {
    for (const bad of [{ MEDIA_CONCURRENCY: '0' }, { MEDIA_CONCURRENCY: '33' }, { DATABASE_POOL_MAX: '0' }, { DATABASE_POOL_MAX: '101' }, { RENDER_CONCURRENCY: '17' }, { MEDIA_CONCURRENCY: 'lots' }]) {
      expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
