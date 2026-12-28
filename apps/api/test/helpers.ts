import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma.service';
import { seedReference } from '../src/seed/reference';
import { closeQueues } from '../src/modules/jobs/queues';

export const PASSWORD = 'Derby-day-2026';
let counter = 0;

export async function bootApp() {
  const app = await createApp();
  await app.init();
  const prisma = app.get(PrismaService);
  await seedReference(prisma);
  return { app, prisma };
}

export async function shutdown(app: INestApplication) {
  await closeQueues();
  await app.close();
}

/** A supertest agent that keeps cookies and sends the CSRF header. */
export function agent(app: INestApplication) {
  const a = request.agent(app.getHttpServer());
  const wrap = (r: request.Test) => r.set('X-Requested-With', 'sceneai');
  return {
    get: (url: string) => a.get(url),
    post: (url: string, body?: object) => wrap(a.post(url)).send(body ?? {}),
    put: (url: string, body?: object) => wrap(a.put(url)).send(body ?? {}),
    patch: (url: string, body?: object) => wrap(a.patch(url)).send(body ?? {}),
    delete: (url: string, body?: object) => wrap(a.delete(url)).send(body ?? {}),
    raw: a,
  };
}
export type Agent = ReturnType<typeof agent>;

export async function clubId(prisma: PrismaService, slug: string) {
  return (await prisma.club.findUniqueOrThrow({ where: { slug } })).id;
}

/** Registers and onboards a fan; returns their agent and id. */
export async function fan(app: INestApplication, prisma: PrismaService, opts: { club?: string; rival?: string; language?: 'en' | 'am'; ageHours?: number; verified?: boolean } = {}) {
  const n = `${Date.now().toString(36)}${counter++}`;
  const a = agent(app);
  const email = `fan${n}@example.test`;
  const reg = await a.post('/api/auth/register', { email, username: `fan_${n}`, displayName: `Fan ${n}`, password: PASSWORD, acceptTerms: true });
  if (reg.status !== 202) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.body)}`);
  // Sign-up never signs in: confirm the address (as the emailed link would), then sign in.
  const { id } = await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() }, select: { id: true } });
  const login = await a.post('/api/auth/login', { email, password: PASSWORD });
  if (login.status !== 200) throw new Error(`login failed: ${login.status} ${JSON.stringify(login.body)}`);
  const on = await a.post('/api/me/onboarding', {
    favoriteClubId: await clubId(prisma, opts.club ?? 'arsenal'),
    rivalClubIds: [await clubId(prisma, opts.rival ?? 'tottenham-hotspur')],
    language: opts.language ?? 'en',
    country: 'ET',
    humorStyles: ['funny'],
    contentPreferences: ['memes'],
  });
  if (on.status !== 201) throw new Error(`onboarding failed: ${on.status} ${JSON.stringify(on.body)}`);
  // An unconfirmed user who still holds a session (e.g. one from before confirmation was required).
  if (opts.verified === false) await prisma.user.update({ where: { id }, data: { emailVerifiedAt: null } });
  if (opts.ageHours) await prisma.user.update({ where: { id }, data: { createdAt: new Date(Date.now() - opts.ageHours * 3600000) } });
  return { a, id, username: `fan_${n}` };
}

/** Puts someone on the team, with their second step given wherever they are signed in. (What that takes: second-step.test.ts.) */
export async function onTeam(prisma: PrismaService, userId: string, role: 'ADMIN' | 'MODERATOR' = 'ADMIN') {
  await prisma.user.update({ where: { id: userId }, data: { role } });
  await prisma.session.updateMany({ where: { userId }, data: { secondStepAt: new Date() } });
}

export async function grant(prisma: PrismaService, userId: string, amount: number) {
  const { CreditsService } = await import('../src/modules/billing/credits.service');
  const { PlansService } = await import('../src/modules/billing/plans.service');
  const credits = new CreditsService(prisma, new PlansService(prisma));
  return credits.apply({ userId, amount, kind: 'ADMIN_ADJUSTMENT', description: 'test grant', idempotencyKey: `test:${userId}:${Math.random()}` });
}
