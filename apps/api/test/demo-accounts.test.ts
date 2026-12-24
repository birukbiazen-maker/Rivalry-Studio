import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { DEMO_PASSWORD, renameOldDemoAccounts } from '../src/seed/demo';
import { agent, bootApp, fan, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
beforeAll(async () => {
  ({ app, prisma } = await bootApp());
});
afterAll(() => shutdown(app));

it('gives demo accounts from before the rename the current sign-in, and touches nobody else', async () => {
  const [demo, other] = [await fan(app, prisma), await fan(app, prisma)];
  const name = `demo${Date.now().toString(36)}`;
  await prisma.user.update({ where: { id: demo.id }, data: { email: `${name}@rivalry.local` } });
  const before = await prisma.user.findUniqueOrThrow({ where: { id: other.id } });

  expect(await renameOldDemoAccounts(prisma)).toBe(1);
  await agent(app).post('/api/auth/login', { email: `${name}@sceneai.local`, password: DEMO_PASSWORD }).expect(200);
  expect(await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ email: before.email, passwordHash: before.passwordHash });
  // A second run finds nothing left to do.
  expect(await renameOldDemoAccounts(prisma)).toBe(0);
});
