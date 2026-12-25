import type { INestApplication } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { verifyStripeSignature } from '../src/modules/billing/providers/stripe.provider';
import { bootApp, fan, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
const SECRET = 'test-chapa-webhook-secret';

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => {
  vi.restoreAllMocks();
  await shutdown(app);
});

function signed(body: object) {
  const raw = JSON.stringify(body);
  return { raw, sig: createHmac('sha256', SECRET).update(raw).digest('hex') };
}

describe('payments', () => {
  it('starts a Chapa checkout, then fulfils exactly once from a verified webhook', async () => {
    const f = await fan(app, prisma);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes('/transaction/initialize')) return new Response(JSON.stringify({ status: 'success', data: { checkout_url: 'https://checkout.chapa.co/test' } }), { status: 200 });
      if (u.includes('/transaction/verify/')) return new Response(JSON.stringify({ status: 'success', data: { status: 'success', amount: '149.00', currency: 'ETB' } }), { status: 200 });
      throw new Error(`unexpected fetch ${u}`);
    });
    const co = await f.a.post('/api/billing/checkout', { product: { kind: 'credit_pack', packCode: 'pack_100' }, provider: 'chapa' });
    expect(co.status).toBe(201);
    expect(co.body.checkoutUrl).toBe('https://checkout.chapa.co/test');
    const tx = await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: co.body.paymentId } });
    expect(tx).toMatchObject({ status: 'PENDING', amountCents: 14900, currency: 'ETB' });

    const before = (await f.a.get('/api/me')).body.credits;
    const { raw, sig } = signed({ tx_ref: tx.providerRef, status: 'success' });
    const bad = await request(app.getHttpServer()).post('/api/billing/webhooks/chapa').set('Content-Type', 'application/json').set('x-chapa-signature', 'deadbeef').send(raw);
    expect(bad.status).toBe(400);
    for (let i = 0; i < 3; i++) {
      const ok = await request(app.getHttpServer()).post('/api/billing/webhooks/chapa').set('Content-Type', 'application/json').set('x-chapa-signature', sig).send(raw);
      expect(ok.status).toBe(200);
    }
    expect((await f.a.get('/api/me')).body.credits).toBe(before + 100);
    expect((await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: tx.id } })).status).toBe('SUCCEEDED');
    fetchSpy.mockRestore();
  });

  it('does not fulfil when the provider does not confirm the payment', async () => {
    const f = await fan(app, prisma);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/transaction/initialize')) return new Response(JSON.stringify({ status: 'success', data: { checkout_url: 'https://checkout.chapa.co/x' } }), { status: 200 });
      return new Response(JSON.stringify({ status: 'success', data: { status: 'pending' } }), { status: 200 });
    });
    const co = await f.a.post('/api/billing/checkout', { product: { kind: 'plan', planCode: 'creator', interval: 'month' }, provider: 'chapa' });
    const tx = await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: co.body.paymentId } });
    const { raw, sig } = signed({ tx_ref: tx.providerRef, status: 'success' });
    const res = await request(app.getHttpServer()).post('/api/billing/webhooks/chapa').set('Content-Type', 'application/json').set('x-chapa-signature', sig).send(raw);
    expect(res.status).toBe(500);
    expect((await f.a.get('/api/me')).body.plan.code).toBe('free');
    fetchSpy.mockRestore();
  });

  it('does not take the right number in another currency, or too little', async () => {
    const f = await fan(app, prisma);
    let paid = { amount: '149.00', currency: 'KES' };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/transaction/initialize')) return new Response(JSON.stringify({ status: 'success', data: { checkout_url: 'https://checkout.chapa.co/x' } }), { status: 200 });
      return new Response(JSON.stringify({ status: 'success', data: { status: 'success', ...paid } }), { status: 200 });
    });
    const co = await f.a.post('/api/billing/checkout', { product: { kind: 'credit_pack', packCode: 'pack_100' }, provider: 'chapa' });
    const tx = await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: co.body.paymentId } });
    const { raw, sig } = signed({ tx_ref: tx.providerRef, status: 'success' });
    const notify = () => request(app.getHttpServer()).post('/api/billing/webhooks/chapa').set('Content-Type', 'application/json').set('x-chapa-signature', sig).send(raw);
    const before = (await f.a.get('/api/me')).body.credits;
    expect((await notify()).status).toBe(500);
    paid = { amount: '1.49', currency: 'ETB' };
    expect((await notify()).status).toBe(500);
    expect((await f.a.get('/api/me')).body.credits).toBe(before);
    expect((await prisma.paymentTransaction.findUniqueOrThrow({ where: { id: tx.id } })).status).toBe('PENDING');
    // The provider asks again until it is answered: once the payment is right, it counts.
    paid = { amount: '149.00', currency: 'etb' };
    expect((await notify()).status).toBe(200);
    expect((await f.a.get('/api/me')).body.credits).toBe(before + 100);
    fetchSpy.mockRestore();
  });

  it('reports unconfigured providers honestly', async () => {
    const f = await fan(app, prisma);
    const res = await f.a.post('/api/billing/checkout', { product: { kind: 'credit_pack', packCode: 'pack_100' }, provider: 'stripe' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('payments_unavailable');
    expect((await request(app.getHttpServer()).post('/api/billing/webhooks/stripe').send({})).status).toBe(404);
  });

  it('verifies Stripe signatures including the replay window', () => {
    const body = Buffer.from('{"id":"evt_1"}');
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', 'whsec_test').update(`${t}.${body.toString()}`).digest('hex');
    expect(verifyStripeSignature(body, `t=${t},v1=${v1}`, 'whsec_test')).toBe(true);
    expect(verifyStripeSignature(body, `t=${t},v1=${v1}`, 'whsec_other')).toBe(false);
    expect(verifyStripeSignature(body, `t=${t - 1000},v1=${v1}`, 'whsec_test')).toBe(false);
  });
});

describe('account deletion', () => {
  it('anonymises the account, revokes sessions and keeps the ledger', async () => {
    const f = await fan(app, prisma);
    await f.a.post('/api/posts', { body: 'Goodbye, cruel transfer window.', language: 'en' }).expect(201);
    expect((await f.a.delete('/api/me', { password: 'wrong', confirm: 'DELETE' })).status).toBe(400);
    expect((await f.a.delete('/api/me', { password: 'Derby-day-2026', confirm: 'DELETE' })).status).toBe(200);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: f.id } });
    expect(u.deletedAt).not.toBeNull();
    expect(u.email).toMatch(/deleted\.invalid$/);
    expect(u.passwordHash).toBeNull();
    expect(await prisma.session.count({ where: { userId: f.id, revokedAt: null } })).toBe(0);
    expect(await prisma.post.count({ where: { authorId: f.id, deletedAt: null } })).toBe(0);
    expect(await prisma.creditLedger.count({ where: { userId: f.id } })).toBeGreaterThan(0);
    expect((await f.a.get('/api/me')).status).toBe(401);
  });
});
