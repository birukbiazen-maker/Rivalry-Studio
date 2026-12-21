import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { CreditsService } from '../src/modules/billing/credits.service';
import { bootApp, fan, grant, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
let credits: CreditsService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  credits = app.get(CreditsService);
});
afterAll(async () => shutdown(app));

describe('credit ledger', () => {
  it('is idempotent per key', async () => {
    const { id } = await fan(app, prisma);
    await grant(prisma, id, 100); // + 40 monthly credits granted at onboarding
    const a = await credits.charge(id, 10, `same-${id}`, 'test');
    const b = await credits.charge(id, 10, `same-${id}`, 'test');
    expect(a!.id).toBe(b!.id);
    expect(await credits.balance(id)).toBe(130);
    const other = await fan(app, prisma);
    await expect(credits.charge(other.id, 10, `same-${id}`, 'test')).rejects.toThrow(/idempotency key reused/);
  });

  it('never goes negative and returns 402 data', async () => {
    const { id } = await fan(app, prisma);
    await expect(credits.charge(id, 9999, `too-much-${id}`, 'test')).rejects.toMatchObject({ status: 402, code: 'insufficient_credits' });
  });

  it('stays consistent under concurrent charges', async () => {
    const { id } = await fan(app, prisma); // 40 monthly credits
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => credits.charge(id, 10, `race-${id}-${i}`, 'race')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    expect(await credits.balance(id)).toBe(0);
    const ledger = await prisma.creditLedger.findMany({ where: { userId: id }, orderBy: { createdAt: 'asc' } });
    expect(ledger.reduce((a, l) => a + l.amount, 0)).toBe(0);
    expect(ledger.at(-1)!.balanceAfter).toBe(0);
  });

  it('refunds a charge exactly once', async () => {
    const { id } = await fan(app, prisma);
    await credits.charge(id, 15, `job-${id}`, 'thing');
    expect(await credits.balance(id)).toBe(25);
    await credits.refundCharge(`job-${id}`, 'failed');
    await credits.refundCharge(`job-${id}`, 'failed');
    expect(await credits.balance(id)).toBe(40);
  });

  it('is append-only at the database level', async () => {
    const { id } = await fan(app, prisma);
    const entry = await grant(prisma, id, 5);
    await expect(prisma.$executeRaw`UPDATE credit_ledger SET amount = 999 WHERE id = ${entry.id}`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM credit_ledger WHERE id = ${entry.id}`).rejects.toThrow(/append-only/);
  });

  it('grants monthly credits once per month', async () => {
    const { id } = await fan(app, prisma);
    await Promise.all([credits.ensureMonthlyGrant(id), credits.ensureMonthlyGrant(id), credits.ensureMonthlyGrant(id)]);
    expect(await credits.balance(id)).toBe(40);
  });
});

describe('text generation quota', () => {
  it('enforces the daily plan limit atomically', async () => {
    const { id } = await fan(app, prisma);
    const results = await Promise.allSettled(Array.from({ length: 18 }, () => credits.consumeTextQuota(id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(15);
    expect(await credits.textUsage(id)).toBe(15);
  });
});
