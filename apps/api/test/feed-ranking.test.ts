import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { RedisService } from '../src/common/redis.service';
import { bootApp, fan, shutdown, type Agent } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));

/** Every post id in a ranked tab, following the cursor to the end. */
async function allIds(a: Agent, tab = 'for_you') {
  const ids: string[] = [];
  const cursors: string[] = [];
  for (let cursor: string | null = ''; cursor !== null && ids.length < 600; ) {
    const page: { body: { items: { id: string }[]; nextCursor: string | null } } = await a.get(`/api/feed?tab=${tab}${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
    ids.push(...page.body.items.map((i) => i.id));
    cursor = page.body.nextCursor;
    if (cursor) cursors.push(cursor);
  }
  return { ids, cursors };
}

describe('feed ranking', () => {
  it('stores a hot score the database keeps up to date and the app cannot overwrite', async () => {
    const f = await fan(app, prisma);
    const quiet = await f.a.post('/api/posts', { body: `Quiet ${Date.now()}`, language: 'en' }).expect(201);
    const loud = await f.a.post('/api/posts', { body: `Loud ${Date.now()}`, language: 'en' }).expect(201);
    const read = async (id: string) => (await prisma.post.findUniqueOrThrow({ where: { id } })).hotScore;
    const before = await read(loud.body.id);
    expect(before).toBeGreaterThan(0);
    await prisma.post.update({ where: { id: loud.body.id }, data: { reactionCount: 20, commentCount: 5 } });
    const after = await read(loud.body.id);
    expect(after - before).toBeCloseTo(Math.log(1 + 20 + 10), 5);
    expect(after).toBeGreaterThan(await read(quiet.body.id));
    await prisma.post.update({ where: { id: loud.body.id }, data: { hotScore: 999999 } });
    expect(await read(loud.body.id)).toBeCloseTo(after, 5);
  });

  it('still shows a followed fan’s post when hundreds of newer posts arrive', async () => {
    const viewer = await fan(app, prisma); // Arsenal fan, Tottenham rival
    const friend = await fan(app, prisma, { club: 'chelsea', rival: 'liverpool' });
    const crowd = await fan(app, prisma, { club: 'chelsea', rival: 'liverpool' });
    await viewer.a.post(`/api/users/${friend.username}/follow`).expect(201);
    const old = await prisma.post.create({ data: { authorId: friend.id, body: `From a friend ${Date.now()}`, createdAt: new Date(Date.now() - 20 * 3600000) } });
    // 420 newer posts by a stranger: the old design only ranked the 400 newest.
    const t = Date.now() - 12 * 3600000;
    await prisma.post.createMany({ data: Array.from({ length: 420 }, (_, i) => ({ authorId: crowd.id, body: `Crowd ${i}`, createdAt: new Date(t + i * 1000) })) });
    try {
      const { ids } = await allIds(viewer.a);
      expect(ids).toContain(old.id);
      // A fan with no tie to the friend doesn't get it from this source.
      const stranger = await fan(app, prisma, { club: 'liverpool', rival: 'everton' });
      expect((await allIds(stranger.a)).ids).not.toContain(old.id);
    } finally {
      await prisma.post.deleteMany({ where: { authorId: { in: [crowd.id, friend.id] } } });
    }
  });

  it('pages through one saved order: no repeats, even when new posts arrive mid-scroll', async () => {
    const viewer = await fan(app, prisma);
    const poster = await fan(app, prisma);
    const first = await viewer.a.get('/api/feed?tab=for_you').expect(200);
    expect(first.body.nextCursor).toMatch(/^[\w-]+\.15$/);
    // New posts land while the fan scrolls; the saved order is not reshuffled.
    for (let i = 0; i < 3; i++) await poster.a.post('/api/posts', { body: `Mid-scroll ${i} ${Date.now()}`, language: 'en' }).expect(201);
    const ids: string[] = first.body.items.map((i: { id: string }) => i.id);
    for (let cursor: string | null = first.body.nextCursor; cursor; ) {
      const page = await viewer.a.get(`/api/feed?tab=for_you&cursor=${cursor}`).expect(200);
      ids.push(...page.body.items.map((i: { id: string }) => i.id));
      cursor = page.body.nextCursor;
    }
    expect(new Set(ids).size).toBe(ids.length);
    // Opening the feed again ranks afresh and includes the new posts' author.
    expect((await allIds(viewer.a)).ids.length).toBeGreaterThan(0);
  });

  it('keeps each fan’s saved order private', async () => {
    const a = await fan(app, prisma);
    const b = await fan(app, prisma);
    const page = await a.a.get('/api/feed?tab=for_you').expect(200);
    const [key] = String(page.body.nextCursor).split('.');
    const redis = app.get(RedisService).client;
    expect(JSON.parse((await redis.get(`feed:snap:${a.id}:for_you`))!).key).toBe(key);
    expect(await redis.exists(`feed:snap:${b.id}:for_you`)).toBe(0);
    // B using A's cursor gets B's own ranking, not A's saved order.
    const bPage = await b.a.get(`/api/feed?tab=for_you&cursor=${page.body.nextCursor}`).expect(200);
    expect(bPage.body.nextCursor === null || !String(bPage.body.nextCursor).startsWith(`${key}.`)).toBe(true);
  });

  it('keeps one saved order per fan: reopening replaces it and old cursors rank afresh', async () => {
    const f = await fan(app, prisma);
    const redis = app.get(RedisService).client;
    const first = await f.a.get('/api/feed?tab=for_you').expect(200);
    const second = await f.a.get('/api/feed?tab=for_you').expect(200);
    const keys = await redis.keys(`feed:snap:${f.id}:*`);
    expect(keys).toEqual([`feed:snap:${f.id}:for_you`]);
    expect(JSON.parse((await redis.get(keys[0]!))!).key).toBe(String(second.body.nextCursor).split('.')[0]);
    if (first.body.nextCursor) {
      const stale = await f.a.get(`/api/feed?tab=for_you&cursor=${first.body.nextCursor}`).expect(200);
      expect(stale.body.items.length).toBeGreaterThan(0);
    }
    expect(await redis.ttl(keys[0]!)).toBeLessThanOrEqual(600);
  });

  it('lets signed-out visitors scroll the shared ranking', async () => {
    const { agent } = await import('./helpers');
    const anon = agent(app);
    const { ids, cursors } = await allIds(anon);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of cursors) expect(c).toMatch(/^[\w-]+\.\d+$/);
  });
});
