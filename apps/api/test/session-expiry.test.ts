import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { bootApp, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));

/** Signs in and returns the cookies the browser would hold, by name. */
async function signIn() {
  const f = await fan(app, prisma);
  const email = (await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).email;
  const res = await request(app.getHttpServer()).post('/api/auth/login').set('X-Requested-With', 'sceneai').send({ email, password: PASSWORD }).expect(200);
  const jar = new Map<string, string>();
  for (const c of res.headers['set-cookie'] as unknown as string[]) {
    const [pair] = c.split(';');
    jar.set(pair!.split('=')[0]!, pair!.slice(pair!.indexOf('=') + 1));
  }
  return { f, jar };
}
const header = (jar: Map<string, string>, without: string[] = []) => [...jar].filter(([k]) => !without.includes(k)).map(([k, v]) => `${k}=${v}`).join('; ');

describe('expired sessions on public routes', () => {
  it('sets a "signed in here" marker with the session and clears it on sign-out', async () => {
    const { jar } = await signIn();
    expect(jar.get('rv_sess')).toBe('1');
    const out = await request(app.getHttpServer()).post('/api/auth/logout').set('X-Requested-With', 'sceneai').set('Cookie', header(jar)).expect(200);
    expect(String(out.headers['set-cookie'])).toMatch(/rv_sess=;/);
  });

  it('asks the app to refresh when the access token is gone, instead of answering as signed out', async () => {
    const { jar } = await signIn();
    const server = request(app.getHttpServer());
    // The browser dropped the 15-minute access cookie; the marker is still there.
    const expired = await server.get('/api/feed?tab=for_you').set('X-Requested-With', 'sceneai').set('Cookie', header(jar, ['rv_at'])).expect(401);
    expect(expired.body.code).toBe('session_expired');
    // An expired or tampered token counts the same.
    const bad = await server.get('/api/feed?tab=for_you').set('X-Requested-With', 'sceneai').set('Cookie', `${header(jar, ['rv_at'])}; rv_at=not-a-token`).expect(401);
    expect(bad.body.code).toBe('session_expired');
    // Refreshing restores the session (the refresh cookie only goes to /api/auth).
    const refreshed = await server.post('/api/auth/refresh').set('X-Requested-With', 'sceneai').set('Cookie', header(jar, ['rv_at'])).expect(200);
    const at = (refreshed.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('rv_at='))!.split(';')[0]!;
    const ok = await server.get('/api/feed?tab=for_you').set('X-Requested-With', 'sceneai').set('Cookie', `${header(jar, ['rv_at', 'rv_rt'])}; ${at}`).expect(200);
    expect(ok.body.items).toBeDefined();
  });

  it('leaves signed-out visitors, images and server-side requests alone', async () => {
    const { jar } = await signIn();
    const server = request(app.getHttpServer());
    // Never signed in here: no marker, normal public answer.
    await server.get('/api/feed?tab=for_you').set('X-Requested-With', 'sceneai').expect(200);
    // Requests the app's fetch client didn't make (img, audio, server rendering) carry no CSRF header.
    await server.get('/api/feed?tab=for_you').set('Cookie', header(jar, ['rv_at'])).expect(200);
    // Auth routes never answer session_expired (sign-in must work with a stale marker).
    const f2 = await fan(app, prisma);
    const email = (await prisma.user.findUniqueOrThrow({ where: { id: f2.id } })).email;
    await server.post('/api/auth/login').set('X-Requested-With', 'sceneai').set('Cookie', 'rv_sess=1').send({ email, password: PASSWORD }).expect(200);
  });

  it('a session that can no longer be refreshed clears the marker, so the retry is answered as signed out', async () => {
    const { f, jar } = await signIn();
    const server = request(app.getHttpServer());
    await prisma.session.updateMany({ where: { userId: f.id }, data: { revokedAt: new Date() } }); // signed out everywhere
    const refresh = await server.post('/api/auth/refresh').set('X-Requested-With', 'sceneai').set('Cookie', header(jar, ['rv_at'])).expect(401);
    expect(String(refresh.headers['set-cookie'])).toMatch(/rv_sess=;/);
    // The browser now has no marker: the app's retry gets the public feed.
    await server.get('/api/feed?tab=for_you').set('X-Requested-With', 'sceneai').set('Cookie', header(jar, ['rv_at', 'rv_rt', 'rv_sess'])).expect(200);
  });
});
