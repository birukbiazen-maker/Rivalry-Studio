import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { Mailer } from '../src/modules/mail/mailer';
import { agent, bootApp, fan, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));

describe('password reset', () => {
  it('emails a single-use link, resets the password and signs out other sessions', async () => {
    const f = await fan(app, prisma);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: f.id } });
    const send = vi.spyOn(app.get(Mailer), 'send');
    await agent(app).post('/api/auth/forgot', { email: user.email }).expect(200);
    // Unknown emails get the same answer.
    await agent(app).post('/api/auth/forgot', { email: 'nobody-here@example.test' }).expect(200);
    expect(send).toHaveBeenCalledTimes(1);
    const token = /token=([A-Za-z0-9_-]+)/.exec(send.mock.calls[0]![0].text)![1]!;

    await agent(app).post('/api/auth/reset', { token, password: 'short' }).expect(400);
    await agent(app).post('/api/auth/reset', { token, password: 'Brand-new-pass-9' }).expect(200);
    const reused = await agent(app).post('/api/auth/reset', { token, password: 'Another-pass-99' });
    expect(reused.body.code).toBe('invalid_token');
    expect((await f.a.get('/api/me')).status).toBe(401);
    await agent(app).post('/api/auth/login', { email: user.email, password: 'Brand-new-pass-9' }).expect(200);
  });
});
