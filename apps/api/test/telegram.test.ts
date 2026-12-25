import type { INestApplication } from '@nestjs/common';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../src/common/logger';
import type { PrismaService } from '../src/common/prisma.service';
import { RedisService } from '../src/common/redis.service';
import { env, envSchema } from '../src/config/env';
import { Mailer } from '../src/modules/mail/mailer';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { TelegramService } from '../src/modules/telegram/telegram.service';
import { type Agent, agent, bootApp, clubId, fan, PASSWORD, shutdown } from './helpers';

/** The bot's settings, as @BotFather would give them. Made up. */
const CLIENT_ID = '123456789';
const BOT_TOKEN = `${CLIENT_ID}:not-a-real-token`;
const SECRET = 'not-a-real-client-secret';
const CALLBACK = 'http://localhost:3000/api/auth/telegram/callback';

let app: INestApplication;
let prisma: PrismaService;
let telegram: TelegramService;
let server: Server;
let issuer = '';
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let strangerKeys: typeof keys;

/** A small Telegram: hands out codes for people, checks what it is sent as the real one says it does, and takes messages. */
interface Person {
  id: number | string | undefined;
  given_name?: string;
  name?: string;
  preferred_username?: string;
}
const codes = new Map<string, { person: Person; challenge: string; redirectUri: string; forge?: (jwt: SignJWT) => SignJWT; key?: 'stranger'; raw?: string }>();
const sent: { chat_id: string; text: string; parse_mode: string; reply_markup?: { inline_keyboard: { text: string; url: string }[][] }; link_preview_options: Record<string, unknown> }[] = [];
/** What the Bot API answers to the next messages, instead of taking them. */
let answers: { status: number; body: object }[] = [];
const blocked = new Set<string>();

beforeAll(async () => {
  keys = await generateKeyPair('RS256', { extractable: true });
  strangerKeys = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => void answer(req.url ?? '', req.headers.authorization, Buffer.concat(chunks).toString()).then(({ status, body }) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))));
  });
  async function answer(url: string, authorization: string | undefined, body: string): Promise<{ status: number; body: object }> {
    if (url === '/oauth/.well-known/jwks.json') return { status: 200, body: { keys: [jwk] } };
    if (url === '/oauth/token') {
      const form = new URLSearchParams(body);
      if (authorization !== `Basic ${Buffer.from(`${CLIENT_ID}:${SECRET}`).toString('base64')}`) return { status: 401, body: { error: 'invalid_client' } };
      const c = codes.get(form.get('code') ?? '');
      codes.delete(form.get('code') ?? '');
      const proof = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (!c || form.get('grant_type') !== 'authorization_code' || form.get('redirect_uri') !== c.redirectUri || proof !== c.challenge) return { status: 400, body: { error: 'invalid_grant' } };
      if (c.raw) return { status: 200, body: { id_token: c.raw } };
      let jwt = new SignJWT({ ...c.person }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(issuer).setAudience(CLIENT_ID).setSubject(`sub-${c.person.id}`).setIssuedAt().setExpirationTime('5m');
      if (c.forge) jwt = c.forge(jwt);
      return { status: 200, body: { access_token: 'x', token_type: 'Bearer', expires_in: 300, id_token: await jwt.sign(c.key === 'stranger' ? strangerKeys.privateKey : keys.privateKey) } };
    }
    if (url === `/api/bot${BOT_TOKEN}/getMe`) return { status: 200, body: { ok: true, result: { id: Number(CLIENT_ID), is_bot: true, username: 'sceneai_test_bot' } } };
    if (url === `/api/bot${BOT_TOKEN}/sendMessage`) {
      const m = JSON.parse(body) as (typeof sent)[number];
      const next = answers.shift();
      if (next) return next;
      if (blocked.has(m.chat_id)) return { status: 403, body: { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' } };
      sent.push(m);
      return { status: 200, body: { ok: true, result: {} } };
    }
    return { status: 404, body: { ok: false } };
  }
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  issuer = `${base}/oauth`;
  Object.assign(env, { TELEGRAM_PROVIDER: 'telegram', TELEGRAM_CLIENT_ID: CLIENT_ID, TELEGRAM_CLIENT_SECRET: SECRET, TELEGRAM_BOT_TOKEN: BOT_TOKEN, TELEGRAM_OAUTH_URL: issuer, TELEGRAM_API_URL: `${base}/api` });
  ({ app, prisma } = await bootApp());
  telegram = app.get(TelegramService);
});
beforeEach(async () => {
  answers = [];
  blocked.clear();
  await app.get(RedisService).client.del('telegram:paused');
  await telegram.drain(); // flush anything other tests queued
  sent.length = 0;
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await shutdown(app);
  server.close();
  Object.assign(env, { TELEGRAM_PROVIDER: 'none', TELEGRAM_CLIENT_ID: undefined, TELEGRAM_CLIENT_SECRET: undefined, TELEGRAM_BOT_TOKEN: undefined });
});

let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`;
let lastId = 5_000_000_000 + Math.floor(Math.random() * 1e9);
const person = (over: Partial<Person> = {}): Person => {
  const id = ++lastId;
  return { id, given_name: 'Sara', name: 'Sara Bekele', preferred_username: `sara_private_${id}`, ...over };
};

/** Follows the address the app gave, as a browser in Telegram would, and comes back with the answer. */
async function visit(a: Agent, url: string, who: Person, over: Partial<Parameters<typeof codes.set>[1]> = {}) {
  const to = new URL(url);
  const code = `code-${uniq()}`;
  codes.set(code, { person: who, challenge: to.searchParams.get('code_challenge')!, redirectUri: to.searchParams.get('redirect_uri')!, ...over });
  const back = await a.get(`/api/auth/telegram/callback?code=${code}&state=${to.searchParams.get('state')}`);
  expect(back.status).toBe(302);
  return String(back.headers.location).replace('http://localhost:3000', '');
}
async function viaTelegram(a: Agent, who: Person, next?: string, over: Parameters<typeof visit>[3] = {}) {
  const start = await a.post('/api/auth/telegram/start', next ? { next } : {}).expect(200);
  return visit(a, start.body.url, who, over);
}
/** Someone who signed up with Telegram and finished the welcome steps. */
async function telegramFan(over: { messages?: boolean; who?: Person } = {}) {
  const a = agent(app);
  const who = over.who ?? person();
  expect(await viaTelegram(a, who)).toBe('/signup/telegram');
  const username = `tg_${uniq()}`;
  await a.post('/api/auth/telegram/sign-up', { displayName: 'Sara', username, messages: over.messages ?? true, acceptTerms: true }).expect(201);
  await a
    .post('/api/me/onboarding', { favoriteClubId: await clubId(prisma, 'arsenal'), rivalClubIds: [await clubId(prisma, 'chelsea')], language: 'en', country: 'ET', humorStyles: ['funny'], contentPreferences: ['memes'] })
    .expect(201);
  const id = (await a.get('/api/me').expect(200)).body.id as string;
  // The welcome message is sent beside the answer.
  if (over.messages !== false) await vi.waitFor(() => expect(sent.some((m) => m.chat_id === String(who.id))).toBe(true));
  sent.length = 0;
  return { a, id, who, username };
}
const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email!;

describe('signing in with Telegram', () => {
  it('goes to Telegram with a proof only this browser and server can complete', async () => {
    const a = agent(app);
    const res = await a.post('/api/auth/telegram/start', { next: '/p/abc' }).expect(200);
    const url = new URL(res.body.url);
    expect(`${url.origin}${url.pathname}`).toBe(`${issuer}/auth`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: CLIENT_ID, response_type: 'code', redirect_uri: CALLBACK, scope: 'openid profile telegram:bot_access', code_challenge_method: 'S256' });
    const state = url.searchParams.get('state')!;
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain(`rv_tg=${state}`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    // The server's half never leaves it, and its store holds no usable half of the browser's.
    const redis = app.get(RedisService).client;
    expect((await redis.keys('telegram:trip:*')).some((k) => k.includes(state))).toBe(false);
    const kept = await redis.get(`telegram:trip:${createHash('sha256').update(state).digest('hex')}`);
    const { verifier } = JSON.parse(kept!) as { verifier: string };
    expect(res.text).not.toContain(verifier);
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(url.searchParams.get('code_challenge'));
  });

  it('a newcomer chooses a name, and only then has an account: no password, no email, nothing of their Telegram on show', async () => {
    const a = agent(app);
    const who = person();
    const users = await prisma.user.count();
    expect(await viaTelegram(a, who, '/p/abc')).toBe('/signup/telegram');
    expect(await prisma.user.count()).toBe(users);
    await a.get('/api/me').expect(401);

    const me = await a.get('/api/auth/telegram/newcomer').expect(200);
    expect(me.body).toEqual({ displayName: 'Sara', username: expect.stringMatching(/^sara_\d{4,7}$/), next: '/p/abc' });
    expect(me.text).not.toContain(String(who.id));

    const done = await a.post('/api/auth/telegram/sign-up', { displayName: 'Sara ⚽', username: me.body.username, messages: true, acceptTerms: true }).expect(201);
    expect(done.body).toEqual({ ok: true, next: '/p/abc' });
    const mine = (await a.get('/api/me').expect(200)).body;
    expect(mine).toMatchObject({ email: null, emailVerified: false, hasPassword: false, displayName: 'Sara ⚽', onboarded: false, plan: { code: 'free' }, telegram: { name: 'Sara Bekele', username: who.preferred_username, messages: true, refused: false } });
    expect(mine.credits).toBeGreaterThan(0);
    // The offer is used up.
    await a.get('/api/auth/telegram/newcomer').expect(410);
    expect((await a.post('/api/auth/telegram/sign-up', { displayName: 'Again', username: `x_${uniq()}`, messages: true, acceptTerms: true })).status).toBe(410);

    // Others see the name they chose, and nothing that leads to their Telegram.
    const seen = (await agent(app).get(`/api/users/${me.body.username}`).expect(200)).text;
    expect(seen).toContain('Sara ⚽');
    for (const secret of [String(who.id), 'Bekele', who.preferred_username!]) expect(seen).not.toContain(secret);

    // The first message says what will come, and how to stop it.
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ chat_id: String(who.id), parse_mode: 'HTML', text: expect.stringMatching(/^<b>Hello Sara ⚽!<\/b>\n.*turn this off in SceneAi, in Settings/) });
  });

  it('knows them the next time, and takes them where they were going', async () => {
    const f = await telegramFan();
    const phone = agent(app);
    expect(await viaTelegram(phone, { ...f.who, name: 'Sara B.' }, '/p/abc')).toBe('/p/abc');
    expect((await phone.get('/api/me').expect(200)).body).toMatchObject({ id: f.id, telegram: { name: 'Sara B.' } });
    expect(await viaTelegram(agent(app), f.who)).toBe('/home');
    // Somewhere outside the site is not where they were going.
    expect(await viaTelegram(agent(app), f.who, '//evil.example')).toBe('/home');
    // Halfway through the welcome steps: back to those first.
    const g = agent(app);
    const who = person();
    await viaTelegram(g, who);
    await g.post('/api/auth/telegram/sign-up', { displayName: 'Abel', username: `ab_${uniq()}`, messages: false, acceptTerms: true }).expect(201);
    expect(await viaTelegram(agent(app), who, '/p/abc')).toBe('/onboarding?next=%2Fp%2Fabc');
    expect(sent.filter((m) => m.chat_id === String(who.id))).toHaveLength(0); // said no to messages
  });

  it('believes only what Telegram signed, for this site, just now', async () => {
    const quiet = vi.spyOn(logger, 'error').mockReturnValue(undefined as never);
    const f = await telegramFan();
    const now = Math.floor(Date.now() / 1000);
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const claims = { ...f.who, iss: issuer, aud: CLIENT_ID, sub: 'x', iat: now, exp: now + 300 };
    const forgeries: Record<string, Parameters<typeof visit>[3]> = {
      'signed by someone else': { key: 'stranger' },
      'for another site': { forge: (j) => j.setAudience('999') },
      'from another issuer': { forge: (j) => j.setIssuer('https://evil.example') },
      'out of date': { forge: (j) => j.setIssuedAt(now - 3600).setExpirationTime(now - 1800) },
      'old, but said to last': { forge: (j) => j.setIssuedAt(now - 3600).setExpirationTime(now + 3600) },
      unsigned: { raw: `${b64({ alg: 'none' })}.${b64(claims)}.` },
      nonsense: { raw: 'nonsense' },
    };
    for (const [what, forged] of Object.entries(forgeries)) {
      const a = agent(app);
      expect(await viaTelegram(a, f.who, undefined, forged), what).toBe('/login?telegram=failed');
      expect((await a.get('/api/me')).status, what).toBe(401);
    }
    for (const id of [undefined, 0, -5, 1.5, 'abc', '12; DROP']) expect(await viaTelegram(agent(app), { ...f.who, id }), String(id)).toBe('/login?telegram=failed');
    // What went wrong is in the log; the bot's keys are not.
    const logged = JSON.stringify(quiet.mock.calls.map((c) => (c[0] as { err: Error }).err.message));
    expect(logged).toContain('signature verification failed');
    for (const key of [SECRET, BOT_TOKEN]) expect(logged).not.toContain(key);
  });

  it('ends only in the browser that began it, once, and explains when it does not', async () => {
    vi.spyOn(logger, 'error').mockReturnValue(undefined as never);
    const f = await telegramFan();
    // A link to someone else's half-finished sign-in signs nobody in.
    const attacker = agent(app);
    const start = await attacker.post('/api/auth/telegram/start').expect(200);
    const victim = agent(app);
    expect(await visit(victim, start.body.url, f.who)).toBe('/login?telegram=expired');
    await victim.post('/api/auth/telegram/start').expect(200); // even with a trip of their own
    expect(await visit(victim, start.body.url, f.who)).toBe('/login?telegram=expired');
    expect((await victim.get('/api/me')).status).toBe(401);
    // Coming back twice.
    const a = agent(app);
    const mine = await a.post('/api/auth/telegram/start').expect(200);
    expect(await visit(a, mine.body.url, f.who)).toBe('/home');
    expect(await visit(a, mine.body.url, f.who)).toBe('/home'); // signed in already: nothing to explain
    // Changing their mind in Telegram keeps where they were going.
    const c = agent(app);
    const url = new URL((await c.post('/api/auth/telegram/start', { next: '/p/abc' }).expect(200)).body.url);
    const back = await c.get(`/api/auth/telegram/callback?error=access_denied&state=${url.searchParams.get('state')}`);
    expect(back.headers.location).toBe('http://localhost:3000/login?telegram=cancelled&next=%2Fp%2Fabc');
    // A code that Telegram doesn't know.
    const d = agent(app);
    const u = new URL((await d.post('/api/auth/telegram/start').expect(200)).body.url);
    expect((await d.get(`/api/auth/telegram/callback?code=made-up&state=${u.searchParams.get('state')}`)).headers.location).toBe('http://localhost:3000/login?telegram=failed');
    expect((await d.get('/api/auth/telegram/callback?code=a&code=b&state[]=x')).headers.location).toBe('http://localhost:3000/login?telegram=expired');
  });

  it('brings the video made before signing up', async () => {
    const a = agent(app);
    await a.post('/api/auth/guest').expect(200);
    const guestId = (await a.get('/api/me').expect(200)).body.id as string;
    const project = await prisma.contentProject.create({ data: { ownerId: guestId, kind: 'VIDEO', title: 'Made before signing up' } });
    expect(await viaTelegram(a, person(), `/studio/video/${project.id}`)).toBe('/signup/telegram');
    // Still theirs while they choose a name.
    expect((await a.get('/api/me').expect(200)).body).toMatchObject({ id: guestId, guest: { projectId: project.id }, email: null });
    await a.post('/api/auth/telegram/sign-up', { displayName: 'Sara', username: `gv_${uniq()}`, messages: false, acceptTerms: true }).expect(201);
    const id = (await a.get('/api/me').expect(200)).body.id;
    expect((await prisma.contentProject.findUniqueOrThrow({ where: { id: project.id } })).ownerId).toBe(id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: guestId } })).claimedById).toBe(id);
  });

  it('names follow the same rules as everywhere', async () => {
    const a = agent(app);
    await viaTelegram(a, person());
    const taken = await telegramFan();
    const go = (over: object) => a.post('/api/auth/telegram/sign-up', { displayName: 'Sara', username: `nm_${uniq()}`, messages: false, acceptTerms: true, ...over });
    expect((await go({ username: taken.username })).body.code).toBe('username_taken');
    expect((await go({ username: 'sceneai' })).body.code).toBe('username_taken');
    expect((await go({ username: 'no spaces' })).status).toBe(400);
    expect((await go({ displayName: '' })).status).toBe(400);
    expect((await go({ acceptTerms: false })).status).toBe(400);
    await go({}).expect(201);
  });

  it('suggests a name for someone whose Telegram name is Amharic or empty', async () => {
    for (const [given_name, displayName] of [['ሳራ', 'ሳራ'], [undefined, '']] as const) {
      const a = agent(app);
      await viaTelegram(a, person({ given_name, name: undefined }));
      expect((await a.get('/api/auth/telegram/newcomer').expect(200)).body).toMatchObject({ displayName, username: expect.stringMatching(/^fan_\d{4,7}$/) });
    }
  });

  it('two sign-ups at once make one account', async () => {
    const who = person();
    const [a, b] = [agent(app), agent(app)];
    await viaTelegram(a, who);
    await viaTelegram(b, who);
    const both = await Promise.all([a, b].map((x) => x.post('/api/auth/telegram/sign-up', { displayName: 'Sara', username: `tw_${uniq()}`, messages: false, acceptTerms: true })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(both.find((r) => r.status === 409)!.body.code).toBe('telegram_taken');
    expect(await prisma.telegramAccount.count({ where: { telegramId: String(who.id) } })).toBe(1);
  });

  it('turns away a suspended fan', async () => {
    const f = await telegramFan();
    await prisma.user.update({ where: { id: f.id }, data: { suspendedAt: new Date() } });
    const a = agent(app);
    expect(await viaTelegram(a, f.who)).toBe('/login?telegram=suspended');
    expect((await a.get('/api/me')).status).toBe(401);
  });
});

describe('Telegram for someone who has an account', () => {
  it('connects in Settings after their password, tells their email, and is a way in from then on', async () => {
    const f = await fan(app, prisma);
    const who = person();
    expect((await f.a.post('/api/auth/telegram/connect', { password: 'wrong-password-1' })).body.code).toBe('invalid_password');
    const send = vi.spyOn(app.get(Mailer), 'send');
    const { url } = (await f.a.post('/api/auth/telegram/connect', { password: PASSWORD }).expect(200)).body;
    expect(await visit(f.a, url, who)).toBe('/settings?telegram=connected#telegram');
    expect((await f.a.get('/api/me')).body).toMatchObject({ id: f.id, hasPassword: true, telegram: { name: 'Sara Bekele', messages: true } });
    expect(send.mock.calls.map((c) => [c[0].to, c[0].subject])).toEqual([[await emailOf(f.id), 'Telegram was connected to your SceneAi account']]);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const phone = agent(app);
    expect(await viaTelegram(phone, who)).toBe('/home');
    expect((await phone.get('/api/me')).body.id).toBe(f.id);
    expect((await f.a.post('/api/auth/telegram/connect', { password: PASSWORD })).body.code).toBe('telegram_already_connected');
  });

  it('refuses a Telegram that is someone else\'s here, and a trip that ends in another account', async () => {
    const other = await telegramFan();
    const f = await fan(app, prisma);
    const { url } = (await f.a.post('/api/auth/telegram/connect', { password: PASSWORD }).expect(200)).body;
    expect(await visit(f.a, url, other.who)).toBe('/settings?telegram=taken#telegram');
    // Signed out meanwhile: the connection is not made for whoever comes back.
    const second = (await f.a.post('/api/auth/telegram/connect', { password: PASSWORD }).expect(200)).body.url;
    await f.a.post('/api/auth/logout').expect(200);
    expect(await visit(f.a, second, person())).toBe('/settings?telegram=expired#telegram');
    expect(await prisma.telegramAccount.count({ where: { userId: f.id } })).toBe(0);
  });

  it('someone who came from Telegram but has an account signs in to it, and the two are connected', async () => {
    const f = await fan(app, prisma);
    const who = person();
    const a = agent(app);
    expect(await viaTelegram(a, who)).toBe('/signup/telegram');
    const email = await emailOf(f.id);
    expect((await a.post('/api/auth/login', { email, password: 'wrong-password-1', connectTelegram: true })).status).toBe(401);
    expect((await a.post('/api/auth/login', { email, password: PASSWORD, connectTelegram: true }).expect(200)).body).toMatchObject({ userId: f.id, telegram: true });
    expect((await a.get('/api/me')).body).toMatchObject({ id: f.id, telegram: { name: 'Sara Bekele' } });
    // Without asking for it, nothing is connected.
    const g = await fan(app, prisma);
    const b = agent(app);
    await viaTelegram(b, person());
    await b.post('/api/auth/login', { email: await emailOf(g.id), password: PASSWORD }).expect(200);
    expect((await b.get('/api/me')).body.telegram).toBeNull();
    // Too late, or already another's: they are signed in all the same.
    expect((await agent(app).post('/api/auth/login', { email: await emailOf(g.id), password: PASSWORD, connectTelegram: true }).expect(200)).body.telegram).toBe(false);
  });

  it('disconnects, unless it is their only way in', async () => {
    const f = await telegramFan();
    expect((await f.a.post('/api/auth/telegram/disconnect')).body.code).toBe('telegram_only_way_in');
    const g = await fan(app, prisma);
    const who = person();
    await visit(g.a, (await g.a.post('/api/auth/telegram/connect', { password: PASSWORD }).expect(200)).body.url, who);
    await g.a.post('/api/auth/telegram/disconnect').expect(200);
    expect((await g.a.get('/api/me')).body.telegram).toBeNull();
    expect(await viaTelegram(agent(app), who)).toBe('/signup/telegram');
  });
});

describe('without an email address or password', () => {
  const linkToken = (text: string, path: string) => new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`).exec(text)?.[1];

  it('asks for a fresh confirmation in Telegram before an email is added or the account deleted', async () => {
    const f = await telegramFan();
    const newEmail = `added${uniq()}@example.test`;
    expect((await f.a.post('/api/auth/email-change', { newEmail })).body.code).toBe('confirm_with_telegram');
    expect((await f.a.post('/api/auth/email-change', { newEmail, password: 'anything-at-all-1' })).body.code).toBe('confirm_with_telegram');
    expect((await f.a.delete('/api/me', { confirm: 'DELETE' })).body.code).toBe('confirm_with_telegram');
    // Someone else's Telegram doesn't count.
    const ask = async (what: string) => (await f.a.post('/api/auth/telegram/confirm', { for: what }).expect(200)).body.url as string;
    expect(await visit(f.a, await ask('email'), person())).toBe('/settings?telegram=other#email');
    expect((await f.a.post('/api/auth/email-change', { newEmail })).body.code).toBe('confirm_with_telegram');
    // Theirs does, on this device only.
    const laptop = agent(app);
    await viaTelegram(laptop, f.who);
    expect(await visit(f.a, await ask('email'), f.who)).toBe('/settings?confirmed=email#email');
    expect((await laptop.post('/api/auth/email-change', { newEmail })).body.code).toBe('confirm_with_telegram');
    await f.a.post('/api/auth/refresh').expect(200); // and is still theirs when the session is renewed
    const send = vi.spyOn(app.get(Mailer), 'send');
    await f.a.post('/api/auth/email-change', { newEmail }).expect(202);
    expect(send.mock.calls.map((c) => c[0].to)).toEqual([newEmail]); // there is no old address to tell
    await f.a.post('/api/auth/email-change/confirm', { token: linkToken(send.mock.calls[0]![0].text, 'email-change/confirm') }).expect(200);
    expect((await f.a.get('/api/me')).body).toMatchObject({ email: newEmail, emailVerified: true, hasPassword: false });

    // From here they can choose a password, sign in with it, and let go of Telegram.
    await agent(app).post('/api/auth/forgot', { email: newEmail }).expect(200);
    const token = linkToken(send.mock.calls.at(-1)![0].text, 'reset-password');
    await agent(app).post('/api/auth/reset', { token, password: PASSWORD }).expect(200);
    const b = agent(app);
    await b.post('/api/auth/login', { email: newEmail, password: PASSWORD }).expect(200);
    await b.post('/api/auth/telegram/disconnect').expect(200);
  });

  it('deletes the account, and the same Telegram can start again', async () => {
    const f = await telegramFan();
    const { url } = (await f.a.post('/api/auth/telegram/confirm', { for: 'delete' }).expect(200)).body;
    expect(await visit(f.a, url, f.who)).toBe('/settings?confirmed=delete#danger');
    const file = (await f.a.get('/api/me/export').expect(200)).body;
    expect(file.user.telegram).toMatchObject({ telegramId: String(f.who.id), name: 'Sara Bekele' });
    await f.a.delete('/api/me', { confirm: 'DELETE' }).expect(200);
    expect(await prisma.telegramAccount.count({ where: { telegramId: String(f.who.id) } })).toBe(0);
    expect(await viaTelegram(agent(app), f.who)).toBe('/signup/telegram');
  });

  it('confirms in Telegram to set up the second step of someone on the team', async () => {
    const f = await telegramFan();
    await prisma.user.update({ where: { id: f.id }, data: { role: 'MODERATOR' } });
    expect((await f.a.post('/api/auth/second-step/setup', {})).body.code).toBe('confirm_with_telegram');
    const ask = async () => (await f.a.post('/api/auth/telegram/confirm', { for: 'second-step' }).expect(200)).body.url as string;
    expect(await visit(f.a, await ask(), person())).toBe('/admin?telegram=other');
    expect(await visit(f.a, await ask(), f.who)).toBe('/admin?confirmed=second-step');
    const { key } = (await f.a.post('/api/auth/second-step/setup', {}).expect(200)).body;
    expect(key).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('needs an address before paying, and cannot turn on emails without one', async () => {
    const f = await telegramFan();
    expect((await f.a.post('/api/billing/checkout', { provider: 'chapa', product: { kind: 'credit_pack', packCode: 'pack_100' } })).body.code).toBe('email_needed');
    expect((await f.a.patch('/api/me/preferences', { notifications: { email: true } })).body.code).toBe('email_unverified');
    expect((await f.a.post('/api/auth/verify-email/resend')).body.code).toBe('email_needed');
    const wrong = await f.a.post('/api/auth/password', { currentPassword: 'x', newPassword: PASSWORD });
    expect(wrong.body.code).toBe('invalid_password');
  });
});

describe('messages in Telegram', () => {
  const tell = (userId: string, over: Partial<Parameters<NotificationsService['create']>[0]> = {}) =>
    app.get(NotificationsService).create({ userId, type: 'reply', message: { key: 'banter_answer', actor: 'Abel <3', kind: 'VIDEO', title: 'Offside & out' }, href: '/p/abc123', ...over });
  const statusOf = async (id: string) => (await prisma.notification.findUniqueOrThrow({ where: { id } })).telegramStatus;

  it('arrive with a button, and a picture when someone made them a video', async () => {
    const f = await telegramFan();
    const reply = await tell(f.id);
    const render = await tell(f.id, { type: 'render', message: { key: 'render_ready', title: 'My video' }, href: '/studio/video/v1' });
    expect(await telegram.drain()).toEqual({ sent: 2, failed: 0 });
    expect(sent[0]).toMatchObject({ chat_id: String(f.who.id), link_preview_options: { url: 'http://localhost:3000/p/abc123', prefer_large_media: true }, reply_markup: { inline_keyboard: [[{ text: 'Open SceneAi', url: 'http://localhost:3000/p/abc123' }]] } });
    expect(sent[0]!.text).toMatch(/^<b>.*Abel &lt;3.*<\/b>\n.*Offside &amp; out/s); // a name can't break the message
    expect(sent[1]).toMatchObject({ text: '<b>Your video is ready</b>\nMy video', link_preview_options: { is_disabled: true } });
    expect([await statusOf(reply!.id), await statusOf(render!.id)]).toEqual(['SENT', 'SENT']);
    expect(await telegram.drain()).toEqual({ sent: 0, failed: 0 });
  });

  it('come in the fan\'s language, and not for what they turned off', async () => {
    const f = await telegramFan();
    await f.a.patch('/api/me/preferences', { language: 'am', notifications: { renders: false } }).expect(200);
    expect(await tell(f.id, { type: 'render', message: { key: 'render_failed' } })).toBeNull();
    await tell(f.id, { type: 'reaction', message: { key: 'reaction', actor: 'Abel' } }); // stays in the app: too many
    await tell(f.id, { type: 'follow', message: { key: 'follow', actor: 'Abel' }, href: '/u/abel' });
    await telegram.drain();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toMatch(/Abel/);
    expect(sent[0]!.text).toMatch(/[\u1200-\u137f]/);
    expect(sent[0]!.reply_markup!.inline_keyboard[0]![0]!.text).toMatch(/[\u1200-\u137f]/);
  });

  it('stop when the fan turns them off, also those already waiting, and start with a message that proves it', async () => {
    const f = await telegramFan();
    const waiting = await tell(f.id);
    expect((await f.a.post('/api/auth/telegram/messages', { on: false }).expect(200)).body).toMatchObject({ messages: false, refused: false });
    await telegram.drain();
    expect(sent).toHaveLength(0);
    expect(await statusOf(waiting!.id)).toBe('FAILED');
    expect(await statusOf((await tell(f.id))!.id)).toBeNull();
    expect((await f.a.post('/api/auth/telegram/messages', { on: true }).expect(200)).body).toMatchObject({ messages: true });
    expect(sent).toHaveLength(1);
    const g = await fan(app, prisma);
    expect((await g.a.post('/api/auth/telegram/messages', { on: true })).body.code).toBe('telegram_not_connected');
  });

  it('are not tried again for someone who blocked the bot, until they allow them', async () => {
    const f = await telegramFan();
    blocked.add(String(f.who.id));
    const [one, two] = [await tell(f.id), await tell(f.id)];
    await telegram.drain();
    expect([await statusOf(one!.id), await statusOf(two!.id)]).toEqual(['FAILED', 'FAILED']);
    expect((await f.a.get('/api/me')).body.telegram).toMatchObject({ messages: false, refused: true });
    expect(await statusOf((await tell(f.id))!.id)).toBeNull();
    // Where to allow them again.
    expect((await f.a.get('/api/auth/telegram/config').expect(200)).body).toEqual({ enabled: true, botUrl: 'https://t.me/sceneai_test_bot' });
    expect((await f.a.post('/api/auth/telegram/messages', { on: true })).body.code).toBe('telegram_refused');
    expect((await f.a.get('/api/me')).body.telegram).toMatchObject({ messages: false, refused: true });
    blocked.clear();
    await f.a.post('/api/auth/telegram/messages', { on: true }).expect(200);
    expect((await f.a.get('/api/me')).body.telegram).toMatchObject({ messages: true, refused: false });
  });

  it('wait as long as Telegram asks when there are too many, which costs a message nothing', async () => {
    const f = await telegramFan();
    answers = [{ status: 429, body: { ok: false, error_code: 429, description: 'Too Many Requests: retry after 1', parameters: { retry_after: 1 } } }];
    const m = await tell(f.id);
    await telegram.drain();
    expect(await prisma.notification.findUniqueOrThrow({ where: { id: m!.id } })).toMatchObject({ telegramStatus: 'PENDING', telegramAttempts: 0 });
    await telegram.drain();
    expect(sent).toHaveLength(0); // still waiting
    await vi.waitFor(async () => expect(await app.get(RedisService).client.exists('telegram:paused')).toBe(0), { timeout: 3000 });
    expect(await telegram.drain()).toEqual({ sent: 1, failed: 0 });
  });

  it('are tried three times when Telegram has trouble, and given up at once when the message is wrong', async () => {
    vi.spyOn(logger, 'warn').mockReturnValue(undefined as never);
    const f = await telegramFan();
    const down = { status: 502, body: { ok: false } };
    answers = [down, down, down];
    const m = await tell(f.id);
    for (const status of ['PENDING', 'PENDING', 'FAILED']) {
      await telegram.drain();
      expect(await statusOf(m!.id)).toBe(status);
    }
    answers = [{ status: 400, body: { ok: false, error_code: 400, description: 'Bad Request: message is too long' } }];
    const w = await tell(f.id);
    await telegram.drain();
    expect(await statusOf(w!.id)).toBe('FAILED');
    expect((await f.a.get('/api/me')).body.telegram).toMatchObject({ messages: true });
    // Old news isn't sent when things work again.
    const old = await tell(f.id);
    await prisma.notification.update({ where: { id: old!.id }, data: { createdAt: new Date(Date.now() - 7 * 3600_000) } });
    await telegram.drain();
    expect(await statusOf(old!.id)).toBe('FAILED');
    expect(sent).toHaveLength(0);
  });

  it('go out at Telegram\'s pace', async () => {
    const f = await telegramFan();
    for (let i = 0; i < 12; i++) await tell(f.id, { dedupeKey: `pace:${f.id}:${i}` });
    const started = Date.now();
    expect(await telegram.drain()).toEqual({ sent: 12, failed: 0 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(540); // 20 a second
  });
});

describe('settings', () => {
  const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32) };
  const issues = (extra: Record<string, string>) => {
    const r = envSchema.safeParse({ ...base, ...extra });
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  };

  it('needs all three values, for the same bot, and refuses the stand-in online', () => {
    expect(issues({})).toEqual([]);
    expect(issues({ TELEGRAM_PROVIDER: 'telegram', TELEGRAM_OAUTH_URL: '', TELEGRAM_API_URL: '' })).toEqual(['TELEGRAM_CLIENT_ID', 'TELEGRAM_CLIENT_SECRET', 'TELEGRAM_BOT_TOKEN'].map((k) => `${k}: required when TELEGRAM_PROVIDER=telegram (from @BotFather)`));
    const all = { TELEGRAM_PROVIDER: 'telegram', TELEGRAM_CLIENT_ID: CLIENT_ID, TELEGRAM_CLIENT_SECRET: SECRET, TELEGRAM_BOT_TOKEN: BOT_TOKEN };
    expect(issues(all)).toEqual([]);
    expect(issues({ ...all, TELEGRAM_BOT_TOKEN: '55:other' })).toEqual(['TELEGRAM_BOT_TOKEN: belongs to a different bot than TELEGRAM_CLIENT_ID']);
    expect(issues({ TELEGRAM_PROVIDER: 'dev' })).toEqual([]);
    expect(issues({ TELEGRAM_PROVIDER: 'dev', NODE_ENV: 'production' }).join()).toContain('lets anyone sign in as anyone');
  });

  it('the stand-in\'s pages do not exist beside the real thing, and without Telegram nothing starts', async () => {
    await agent(app).get('/api/dev-telegram/auth').expect(404);
    expect((await agent(app).get('/api/auth/telegram/config').expect(200)).body).toEqual({ enabled: true, botUrl: null });
    env.TELEGRAM_PROVIDER = 'none';
    try {
      expect((await agent(app).get('/api/auth/telegram/config').expect(200)).body).toEqual({ enabled: false, botUrl: null });
      expect((await agent(app).post('/api/auth/telegram/start')).body.code).toBe('telegram_unavailable');
    } finally {
      env.TELEGRAM_PROVIDER = 'telegram';
    }
  });
});
