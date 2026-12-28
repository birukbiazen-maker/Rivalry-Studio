import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { closeQueues } from '../src/modules/jobs/queues';
import { bootApp, fan, PASSWORD } from './helpers';

/** What a visitor sees while the site moves to a new version. The front door waits for a server that doesn't answer; an error page it passes on. */
describe('stopping the API', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let port = 0;
  beforeEach(async () => {
    ({ app, prisma } = await bootApp());
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
  });
  afterEach(async () => {
    (app.getHttpServer() as http.Server).closeAllConnections();
    await app.close().catch(() => undefined);
  });
  afterAll(() => closeQueues());

  const visit = () =>
    new Promise<number | string>((done) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/health/ready', agent: false }, (res) => {
        res.resume();
        res.on('end', () => done(res.statusCode!));
        res.on('error', () => done('cut off'));
      });
      req.on('error', (e: NodeJS.ErrnoException) => done(e.code!));
    });

  it('answers everyone who is in, and shows nobody an error', async () => {
    let stop = false;
    const seen: (number | string)[] = [];
    const visitors = Array.from({ length: 6 }, async () => {
      while (!stop) seen.push(await visit());
    });
    await expect.poll(() => seen.length).toBeGreaterThan(30);
    const closed = app.close();
    const inHand = await Promise.all(Array.from({ length: 10 }, visit));
    await closed;
    stop = true;
    await Promise.all(visitors);
    // Refused or hung up before it was heard: the front door asks again.
    for (const got of [...seen, ...inHand]) expect([200, 'ECONNREFUSED', 'ECONNRESET']).toContain(got);
    expect(seen).toContain('ECONNREFUSED');
  }, 30_000);

  it('does not wait for people who watch a video being made', async () => {
    const f = await fan(app, prisma);
    const job = await prisma.generationJob.create({ data: { userId: f.id, type: 'IMAGE', status: 'RUNNING', idempotencyKey: 'watched', input: {} } });
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: f.id } });
    const cookie = [(await f.a.post('/api/auth/login', { email, password: PASSWORD })).get('Set-Cookie')].flat().map((c) => c!.split(';')[0]).join('; ');
    let ended = false;
    let heard = '';
    await new Promise<void>((open) => {
      http.get({ host: '127.0.0.1', port, path: `/api/jobs/${job.id}/events`, headers: { cookie } }, (res) => {
        expect(res.statusCode).toBe(200);
        res.on('data', (d) => ((heard += d), (heard.match(/data:/g) ?? []).length === 2 && open()));
        res.on('end', () => (ended = true));
      });
    });
    expect(await Promise.race([app.close().then(() => 'stopped'), new Promise((r) => setTimeout(r, 3000, 'still waiting'))])).toBe('stopped');
    await expect.poll(() => ended).toBe(true);
  }, 30_000);
});
