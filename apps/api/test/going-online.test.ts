import type { INestApplication } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import * as webpush from 'web-push';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { env, envSchema } from '../src/config/env';
import { S3Storage } from '../src/modules/media/storage';
import { BackupCopies, localCopies } from '../src/ops/backup-copies';
import { metrics } from '../src/common/observability';
import { ServerMetrics } from '../src/ops/server-metrics';
import { makeAdmin } from '../src/ops/first-admin';
import { checkServices, hideSecrets, type CheckName } from '../src/ops/service-checks';
import { agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

/** A bucket store that follows the S3 basics: signed requests only, unless a bucket is `public-…`. */
const objects = new Map<string, Buffer>();
let refuse: { status: number; code: string } | null = null;
let ranges = true;
let store: Server;
let endpoint: string;
beforeAll(async () => {
  store = createServer((req, res) => {
    const url = new URL(req.url!, 'http://store');
    const key = decodeURIComponent(url.pathname.slice(1));
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const xml = (status: number, body: string) => res.writeHead(status, { 'Content-Type': 'application/xml' }).end(body);
      const signed = req.headers.authorization || url.searchParams.has('X-Amz-Signature');
      if (!signed && !key.startsWith('public-')) return xml(403, '<Error><Code>AccessDenied</Code></Error>');
      if (refuse?.code === 'html') return res.writeHead(500).end('<!doctype html><p>Not here<br></p>');
      if (refuse) return xml(refuse.status, `<Error><Code>${refuse.code}</Code><Message>no</Message></Error>`);
      if (url.searchParams.get('list-type') === '2') {
        const bucket = `${key.replace(/\/$/, '')}/`;
        const rows = [...objects].filter(([k]) => k.startsWith(bucket + (url.searchParams.get('prefix') ?? ''))).map(([k, v]) => `<Contents><Key>${k.slice(bucket.length)}</Key><Size>${v.length}</Size></Contents>`);
        return xml(200, `<ListBucketResult><IsTruncated>false</IsTruncated>${rows.join('')}</ListBucketResult>`);
      }
      if (req.method === 'PUT') {
        objects.set(key, Buffer.concat(chunks));
        return res.writeHead(200).end();
      }
      if (req.method === 'DELETE') {
        objects.delete(key);
        return res.writeHead(204).end();
      }
      const body = objects.get(key);
      if (!body) return xml(404, '<Error><Code>NoSuchKey</Code></Error>');
      const range = ranges && /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
      if (!range) return res.writeHead(200).end(body);
      return res.writeHead(206).end(body.subarray(Number(range[1]), Number(range[2]) + 1));
    });
  });
  await new Promise<void>((r) => store.listen(0, '127.0.0.1', r));
  endpoint = `http://127.0.0.1:${(store.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((r) => store.close(r)));

const before = { ...env };
const bucket = (over: Partial<typeof env> = {}) =>
  Object.assign(env, { STORAGE_DRIVER: 's3', S3_BUCKET: 'media', S3_ENDPOINT: endpoint, S3_REGION: 'auto', S3_FORCE_PATH_STYLE: true, S3_ACCESS_KEY_ID: 'id', S3_SECRET_ACCESS_KEY: 'store-secret', ...over });
const one = async (name: CheckName, opts = {}) => (await checkServices([name], opts))[0]!;
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of Object.keys(env)) if (!(k in before)) delete (env as Record<string, unknown>)[k];
  Object.assign(env, before);
  objects.clear();
  refuse = null;
  ranges = true;
});

/** Answers outside services; the local store is still reached for real. */
function outside(handler: (url: string, init?: RequestInit) => Response) {
  const real = globalThis.fetch;
  const calls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.startsWith(endpoint)) return real(input, init);
    calls.push(url);
    return handler(url, init);
  });
  return calls;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('service checks', () => {
  it('storage: saves, reads in parts, confirms the bucket is private, and leaves nothing behind', async () => {
    bucket({ APP_URL: 'http://localhost:3000' });
    expect(await one('storage')).toMatchObject({ status: 'note', detail: expect.stringContaining('Works for this rehearsal') });
    expect(objects.size).toBe(0);
    // On a real site the same http links would be refused by every browser.
    bucket({ APP_URL: 'https://example.et' });
    expect(await one('storage')).toMatchObject({ status: 'fail', detail: expect.stringContaining('not https') });
  });

  it('storage: says when anyone could read the bucket, and when videos could not be played in parts', async () => {
    bucket({ S3_BUCKET: 'public-media' });
    expect((await one('storage')).detail).toMatch(/Anyone can read this bucket/);
    bucket({ S3_BUCKET: 'media' });
    ranges = false;
    expect((await one('storage')).detail).toMatch(/does not send parts/);
    expect(objects.size).toBe(0);
  });

  it.each([
    [404, 'NoSuchBucket', /no bucket with that name/],
    [403, 'InvalidAccessKeyId', /access key was not recognised/],
    [403, 'SignatureDoesNotMatch', /secret does not belong/],
    [403, 'AccessDenied', /may not read, write and delete/],
    [200, 'html', /but not a storage service: check S3_ENDPOINT/],
  ])('storage: explains %s %s', async (status, code, advice) => {
    bucket();
    refuse = { status, code };
    expect(await one('storage')).toMatchObject({ status: 'fail', detail: expect.stringMatching(advice) });
  });

  it('backups: warns when copies stay on the server, and fails on a public bucket', async () => {
    bucket({ BACKUP_S3_BUCKET: undefined });
    expect(await one('backups')).toMatchObject({ status: 'note', detail: expect.stringContaining('this server only') });
    bucket({ BACKUP_S3_BUCKET: 'copies' });
    expect((await one('backups')).status).toBe('ok');
    bucket({ BACKUP_S3_BUCKET: 'public-copies' });
    expect(await one('backups')).toMatchObject({ status: 'fail', detail: expect.stringContaining('backups hold every account') });
    expect(objects.size).toBe(0);
  });

  it('AI text: wants real Amharic, and passes on why a key was refused without showing it', async () => {
    Object.assign(env, { AI_TEXT_PROVIDER: 'openai-compatible', AI_TEXT_BASE_URL: 'https://ai.example/v1', AI_TEXT_API_KEY: 'nvapi-very-secret', AI_TEXT_MODEL: 'big-model' });
    const answer = (en: string, am: string) => json({ model: 'big-model', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ en, am }) } }], usage: {} });
    outside(() => answer('Welcome!', 'እንኳን ደህና መጡ!'));
    expect(await one('text')).toMatchObject({ status: 'ok', detail: expect.stringContaining('big-model answered in English and Amharic') });
    vi.restoreAllMocks();
    outside(() => answer('Welcome!', 'Enkuan dehna metu!'));
    expect(await one('text')).toMatchObject({ status: 'fail', detail: expect.stringContaining('not in Amharic') });
    vi.restoreAllMocks();
    outside(() => json({ error: { message: 'Incorrect API key provided: nvapi-very-secret' } }, 401));
    const refused = await one('text');
    expect(refused).toMatchObject({ status: 'fail', detail: 'The key was refused: Incorrect API key provided: (hidden). Check AI_TEXT_API_KEY.' });
    expect(refused.detail).not.toContain('nvapi-very-secret');
  });

  it('email: sends one message to the owner, or passes on what Resend said', async () => {
    Object.assign(env, { MAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_secret_key', MAIL_FROM: 'SceneAi <no-reply@example.et>' });
    const sent: { to: string[] }[] = [];
    outside((_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return json({ id: '1' });
    });
    expect((await one('mail')).status).toBe('note');
    expect(sent).toHaveLength(0);
    expect((await one('mail', { mailTo: 'owner@example.et' })).status).toBe('ok');
    expect(sent[0]!.to).toEqual(['owner@example.et']);
    vi.restoreAllMocks();
    outside(() => json({ statusCode: 403, message: 'The example.et domain is not verified.' }, 403));
    expect((await one('mail', { mailTo: 'owner@example.et' })).detail).toMatch(/The example\.et domain is not verified/);
    vi.restoreAllMocks();
    outside(() => {
      throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
    });
    expect((await one('mail', { mailTo: 'owner@example.et' })).detail).toBe('Could not be reached: connect ECONNREFUSED');
  });

  it('football: counts matches per league, and says which league a service does not cover', async () => {
    Object.assign(env, { FOOTBALL_PROVIDER: 'football-data', FOOTBALL_DATA_KEY: 'fd-key' });
    const match = { id: 1, utcDate: '2026-12-26T15:00:00Z', status: 'TIMED', homeTeam: { id: 1, name: 'A' }, awayTeam: { id: 2, name: 'B' }, score: { fullTime: { home: null, away: null } } };
    outside(() => json({ matches: [match] }));
    const r = await one('football');
    expect(r).toMatchObject({ status: 'ok' });
    expect(r.detail).toMatch(/Ethiopian Premier League: not covered by football-data\.org; Premier League: 1 matches/);
    vi.restoreAllMocks();
    Object.assign(env, { FOOTBALL_PROVIDER: 'api-football', API_FOOTBALL_KEY: 'af-key' });
    outside(() => json({ errors: { plan: 'Free plans do not have access to this season' }, response: [] }));
    expect(await one('football')).toMatchObject({ status: 'fail', detail: expect.stringContaining('Free plans do not have access to this season') });
  });

  it('pictures: only looks the model up unless asked to pay for one', async () => {
    Object.assign(env, { AI_IMAGE_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-secret-key' });
    const calls = outside(() => json({ id: 'gpt-image-1' }));
    expect(await one('images')).toMatchObject({ status: 'note', detail: expect.stringContaining('No picture was made') });
    expect(calls).toEqual(['https://api.openai.com/v1/models/gpt-image-1']);
    vi.restoreAllMocks();
    outside(() => json({ error: { message: 'Your organization must be verified to use this model' } }, 403));
    expect(await one('images', { paid: true })).toMatchObject({ status: 'fail', detail: expect.stringContaining('must be verified') });
  });

  it('Telegram: asks the bot who it is, spots a wrong secret, and says what it could not test', async () => {
    expect((await one('telegram')).status).toBe('off');
    Object.assign(env, { TELEGRAM_PROVIDER: 'telegram', TELEGRAM_CLIENT_ID: '4200', TELEGRAM_CLIENT_SECRET: 'login-secret', TELEGRAM_BOT_TOKEN: '4200:bot-token' });
    const bot = () => json({ ok: true, result: { id: 4200, is_bot: true, username: 'scene_test_bot' } });
    let sent: RequestInit | undefined;
    const calls = outside((url, init) => {
      if (url.endsWith('/getMe')) return bot();
      sent = init;
      return json({ error: 'invalid_grant' }, 400);
    });
    const good = await one('telegram');
    expect(good).toMatchObject({ status: 'note', detail: expect.stringMatching(/^@scene_test_bot answers\..*\/api\/auth\/telegram\/callback/) });
    expect(calls).toEqual(['https://api.telegram.org/bot4200:bot-token/getMe', 'https://oauth.telegram.org/token']);
    expect(new Headers(sent!.headers).get('authorization')).toBe(`Basic ${Buffer.from('4200:login-secret').toString('base64')}`);
    vi.restoreAllMocks();
    outside((url) => (url.endsWith('/getMe') ? bot() : json({ error: 'invalid_client' }, 401)));
    expect(await one('telegram')).toMatchObject({ status: 'fail', detail: expect.stringContaining('refused the Client Secret: invalid_client') });
    vi.restoreAllMocks();
    outside(() => json({ ok: false, error_code: 401, description: 'Unauthorized' }, 401));
    const refused = await one('telegram');
    expect(refused).toMatchObject({ status: 'fail', detail: expect.stringContaining("refused the bot's token: Unauthorized") });
    vi.restoreAllMocks();
    // The token is part of the address, and errors like to repeat addresses.
    outside((url) => {
      throw new Error(`cannot open ${url}`);
    });
    expect((await one('telegram')).detail).toBe('cannot open https://api.telegram.org/bot(hidden)/getMe');
    env.TELEGRAM_PROVIDER = 'dev';
    expect((await one('telegram')).status).toBe('fail');
  });

  it('clip mashups: says what helps find the moments, and spots a refused key', async () => {
    let calls = outside(() => json({ title: 'Me at the zoo' }));
    expect(await one('clips')).toMatchObject({ status: 'note', detail: expect.stringMatching(/sound and movement.*not written down.*without a key/) });
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!).hostname).not.toBe('www.googleapis.com');
    vi.restoreAllMocks();

    Object.assign(env, { AI_TEXT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'claude-secret', AI_TRANSCRIBE_PROVIDER: 'openai', OPENAI_API_KEY: 'openai-secret', YOUTUBE_API_KEY: 'youtube-secret' });
    calls = outside((url) => json(url.includes('/models/') ? { id: 'gpt-transcribe' } : { items: [{ id: 'jNQXAC9IVRw' }] }));
    expect(await one('clips')).toMatchObject({ status: 'ok', detail: expect.stringMatching(/looks at the pictures.*may use gpt-transcribe for speech\. The YouTube key works/) });
    expect(calls.map((c) => new URL(c).pathname)).toEqual(['/v1/models/gpt-transcribe', '/youtube/v3/videos']);
    vi.restoreAllMocks();

    // A model OpenAI is about to switch off: said while it works, and when it no longer does.
    env.AI_TRANSCRIBE_MODEL = 'whisper-1';
    outside((url) => json(url.includes('/models/') ? { id: 'whisper-1' } : { items: [{ id: 'jNQXAC9IVRw' }] }));
    expect(await one('clips')).toMatchObject({ status: 'note', detail: expect.stringMatching(/may use whisper-1.*off on 26 February 2027: set AI_TRANSCRIBE_MODEL to gpt-transcribe/) });
    vi.restoreAllMocks();
    outside(() => json({ error: { message: "The model 'whisper-1' does not exist." } }, 404));
    expect(await one('clips')).toMatchObject({ status: 'fail', detail: expect.stringMatching(/does not exist\. OpenAI switches.*set AI_TRANSCRIBE_MODEL to gpt-transcribe/) });
    vi.restoreAllMocks();
    env.AI_TRANSCRIBE_MODEL = undefined;

    outside((url) => (url.includes('/models/') ? json({ id: 'gpt-transcribe' }) : json({ error: { message: 'API key not valid: youtube-secret' } }, 400)));
    const refused = await one('clips');
    expect(refused).toMatchObject({ status: 'fail', detail: expect.stringContaining('Check YOUTUBE_API_KEY') });
    expect(refused.detail).not.toContain('youtube-secret');
  });

  it('payments: tells live from test keys, and never creates a payment', async () => {
    Object.assign(env, { CHAPA_SECRET_KEY: 'CHASECK_TEST-abcdef', STRIPE_SECRET_KEY: 'sk_live_abcdef' });
    const calls = outside((url) => (url.includes('stripe') ? json({ livemode: true }) : json({ message: 'Banks retrieved', data: [] })));
    const [chapa, stripe] = await checkServices(['chapa', 'stripe']);
    expect(chapa).toMatchObject({ status: 'note', detail: expect.stringContaining('TEST key') });
    expect(stripe).toMatchObject({ status: 'ok', detail: expect.stringContaining('/api/billing/webhooks/stripe') });
    expect(calls.sort()).toEqual(['https://api.chapa.co/v1/banks', 'https://api.stripe.com/v1/balance']);
    vi.restoreAllMocks();
    outside(() => json({ message: 'Invalid API Key', status: 'failed' }, 401));
    expect((await one('chapa')).detail).toMatch(/Chapa refused the key: Invalid API Key/);
  });

  it('notifications: spots two keys that are not a pair', async () => {
    const [a, b] = [webpush.generateVAPIDKeys(), webpush.generateVAPIDKeys()];
    Object.assign(env, { WEB_PUSH_PUBLIC_KEY: a.publicKey, WEB_PUSH_PRIVATE_KEY: a.privateKey });
    expect((await one('push')).status).toBe('ok');
    Object.assign(env, { WEB_PUSH_PUBLIC_KEY: b.publicKey });
    expect((await one('push')).status).toBe('fail');
  });

  it('one service being down does not hide the others', async () => {
    Object.assign(env, { FOOTBALL_PROVIDER: 'football-data', FOOTBALL_DATA_KEY: 'fd-key', CHAPA_SECRET_KEY: undefined });
    outside(() => {
      throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND api.football-data.org') });
    });
    const results = await checkServices(['football', 'chapa']);
    expect(results.map((r) => r.status)).toEqual(['fail', 'off']);
    expect(results[0]!.detail).toBe('Could not be reached: getaddrinfo ENOTFOUND api.football-data.org');
  });

  it('hides every key, but not public ones', () => {
    expect(hideSecrets('a sk-12345678 b pub-12345', { OPENAI_API_KEY: 'sk-12345678', WEB_PUSH_PUBLIC_KEY: 'pub-12345' })).toBe('a (hidden) b pub-12345');
  });
});

describe('backup copies', () => {
  const dump = async (dir: string, name: string, body = name) => {
    await writeFile(path.join(dir, name), body);
    await writeFile(path.join(dir, `${name}.sha256`), `${createHash('sha256').update(body).digest('hex')}  ${name}\n`);
  };
  const folder = () => mkdtemp(path.join(os.tmpdir(), 'sceneai-backups-'));
  const copies = () => (bucket(), new BackupCopies(S3Storage.makeClient(endpoint), 'copies'));

  it('uploads finished dumps once, and brings one back unchanged', async () => {
    const dir = await folder();
    await dump(dir, 'sceneai-20261220T013000Z.dump');
    await dump(dir, 'sceneai-20261221T013000Z.dump');
    await writeFile(path.join(dir, 'sceneai-20261222T013000Z.dump'), 'no checksum yet');
    await writeFile(path.join(dir, 'notes.txt'), 'not a backup');
    expect((await localCopies(dir)).map((c) => c.name)).toEqual(['sceneai-20261221T013000Z.dump', 'sceneai-20261220T013000Z.dump']);
    const c = copies();
    expect((await c.upload(dir)).sort()).toEqual(['sceneai-20261220T013000Z.dump', 'sceneai-20261221T013000Z.dump']);
    expect(await c.upload(dir)).toEqual([]);
    expect(objects.has('copies/database/sceneai-20261221T013000Z.dump')).toBe(true);
    const back = await folder();
    await c.download('sceneai-20261221T013000Z.dump', back);
    expect(await readFile(path.join(back, 'sceneai-20261221T013000Z.dump'), 'utf8')).toBe('sceneai-20261221T013000Z.dump');
    expect(await localCopies(back)).toHaveLength(1);
    await expect(c.download('../../etc/passwd', back)).rejects.toThrow('not a backup name');
  });

  it('deletes old copies but always keeps the newest seven', async () => {
    const c = copies();
    const days = ['01', '02', '03', '04', '05', '06', '07', '08', '09'];
    for (const d of days) objects.set(`copies/database/sceneai-202610${d}T013000Z.dump`, Buffer.from(d));
    objects.set('copies/database/readme.txt', Buffer.from('mine'));
    // All nine are past thirty days: backups stopped long ago, and the last seven are all there is.
    expect((await c.prune(30, Date.parse('2026-12-24T00:00:00Z'))).sort()).toEqual(['sceneai-20261001T013000Z.dump', 'sceneai-20261002T013000Z.dump']);
    expect(objects.has('copies/database/readme.txt')).toBe(true);
    expect(await c.list()).toHaveLength(7);
    expect(await c.prune(30, Date.parse('2026-10-20T00:00:00Z'))).toEqual([]);
  });

  it('tells the monitoring how old the newest one is, here and in the bucket', async () => {
    const age = (place: string) => Number(new RegExp(`^backup_age_seconds\\{place="${place}"\\} (\\S+)$`, 'm').exec(metrics.render())?.[1]);
    const at = (iso: string) => Date.parse(iso);
    const started = at('2026-12-24T00:00:00Z');

    // Nowhere to look: nothing to warn about.
    await new ServerMetrics('/no/such/folder', null, started).collect();
    expect([age('server'), age('bucket')]).toEqual([NaN, NaN]);
    expect(Number(/^disk_free_ratio (\S+)$/m.exec(metrics.render())?.[1])).toBeGreaterThan(0);

    // None made yet: counted from the start, so that "never" is noticed too.
    const dir = await folder();
    const list = vi.fn(async () => [] as Awaited<ReturnType<BackupCopies['list']>>);
    const server = new ServerMetrics(dir, { list }, started);
    await server.collect(started + 60_000);
    expect([age('server'), age('bucket')]).toEqual([60, 60]);

    await dump(dir, 'sceneai-20261224T010000Z.dump');
    list.mockResolvedValue([{ name: 'sceneai-20261224T010000Z.dump', bytes: 1, takenAt: new Date('2026-12-24T01:00:00Z') }]);
    await server.collect(at('2026-12-24T01:30:00Z')); // looks in the bucket meanwhile
    await server.collect(at('2026-12-24T02:00:00Z'));
    expect([age('server'), age('bucket')]).toEqual([3600, 3600]);

    // The bucket can't be read any more: what was seen last grows older, and it isn't asked all the time.
    list.mockRejectedValue(new Error('AccessDenied'));
    const asked = list.mock.calls.length;
    await server.collect(at('2026-12-25T03:00:00Z'));
    await server.collect(at('2026-12-25T03:00:30Z'));
    expect(age('bucket')).toBe(26 * 3600 + 30);
    expect(list.mock.calls.length).toBe(asked + 1);
  });

  it('refuses to share the media bucket', () => {
    const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32), STORAGE_DRIVER: 's3', S3_BUCKET: 'media' };
    expect(envSchema.safeParse({ ...base, BACKUP_S3_BUCKET: 'copies' }).success).toBe(true);
    expect(envSchema.safeParse({ ...base, BACKUP_S3_BUCKET: 'media' }).success).toBe(false);
  });
});

describe('the first admin', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
  });
  afterAll(() => shutdown(app));

  it('makes a confirmed account an admin at once, on the record', async () => {
    const f = await fan(app, prisma);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: f.id } });
    await f.a.get('/api/admin/stats').expect(403);
    expect(await makeAdmin(prisma, ` ${email.toUpperCase()} `)).toMatchObject({ ok: true, message: expect.stringContaining('is now an admin') });
    // Without signing in again: the site asks for a second step, which they set up there.
    expect((await f.a.get('/api/admin/stats')).body.code).toBe('second_step_needed');
    expect((await f.a.get('/api/auth/second-step').expect(200)).body).toMatchObject({ on: false, openUntil: null });
    expect(await prisma.auditLog.findFirst({ where: { targetId: f.id, action: 'admin.granted_on_server' } })).toMatchObject({ actorId: null, metadata: { from: 'USER' } });
    expect(await makeAdmin(prisma, email)).toMatchObject({ ok: true, message: expect.stringContaining('already an admin') });
  });

  it('refuses unknown, unconfirmed and suspended accounts, and guests', async () => {
    expect((await makeAdmin(prisma, 'nobody@example.test')).message).toMatch(/no account/);
    const email = `early${Date.now()}@example.test`;
    await agent(app).post('/api/auth/register', { email, username: `early_${Date.now().toString(36)}`, displayName: 'Early', password: PASSWORD, acceptTerms: true }).expect(202);
    expect(await makeAdmin(prisma, email)).toMatchObject({ ok: false, message: expect.stringContaining('not been confirmed') });
    await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date(), suspendedAt: new Date() } });
    expect((await makeAdmin(prisma, email)).ok).toBe(false);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).role).toBe('USER');
    await agent(app).post('/api/auth/guest').expect((r) => expect(r.status).toBeLessThan(300));
    const guest = await prisma.user.findFirstOrThrow({ where: { guest: true, deletedAt: null }, orderBy: { createdAt: 'desc' } });
    expect((await makeAdmin(prisma, guest.email)).message).toMatch(/no account/);
  });
});
