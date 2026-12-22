import type { INestApplication } from '@nestjs/common';
import { z } from 'zod';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env, envSchema } from '../src/config/env';
import type { PrismaService } from '../src/common/prisma.service';
import { OpenAICompatibleTextProvider, extractJson } from '../src/modules/ai/text/openai-compatible.provider';
import { ProviderError } from '../src/modules/ai/types';
import { bootApp, clubId, fan, shutdown } from './helpers';

type Body = { model: string; messages: { role: string; content: string }[]; response_format?: { type: string; json_schema?: { schema: object } }; max_tokens?: number; max_completion_tokens?: number };

const reply = (content: string, opts: { finish?: string; refusal?: string; status?: number; model?: string } = {}) =>
  new Response(
    JSON.stringify(
      opts.status && opts.status >= 400
        ? { error: { message: content } }
        : { model: opts.model ?? 'served-model', choices: [{ finish_reason: opts.finish ?? 'stop', message: { content, refusal: opts.refusal ?? null } }], usage: { prompt_tokens: 1000, completion_tokens: 200 } },
    ),
    { status: opts.status ?? 200, headers: { 'Content-Type': 'application/json' } },
  );

/** Stubs fetch for chat completions; records every request. */
function stubChat(handler: (body: Body, url: string, headers: Record<string, string>) => Response | Promise<Response>) {
  const calls: { url: string; body: Body; headers: Record<string, string> }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body)) as Body;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, body, headers });
    return handler(body, url, headers);
  });
  return calls;
}

const schema = z.object({ title: z.string().min(1).max(20), score: z.number().int().min(0).max(10) });
const request = { task: 'ideas' as const, system: 'You write football banter.', prompt: 'One idea, please.', schema, input: {} };

afterEach(() => vi.restoreAllMocks());

describe('OpenAI-compatible text provider', () => {
  it('OpenAI: sends the JSON schema, max_completion_tokens and the bearer key; prices usage', async () => {
    const calls = stubChat(() => reply('{"title":"Derby day","score":7}', { model: 'gpt-test-2026' }));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', model: 'gpt-test', jsonMode: 'json_schema', price: { input: 2, output: 8 } });
    const res = await p.generate(request);
    expect(res.data).toEqual({ title: 'Derby day', score: 7 });
    expect(res.info).toEqual({ name: 'openai', model: 'gpt-test-2026', isDevelopment: false });
    expect(res.usage).toEqual({ inputTokens: 1000, outputTokens: 200, costMicrosUsd: 1000 * 2 + 200 * 8 });
    const c = calls[0]!;
    expect(c.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(c.headers.Authorization).toBe('Bearer sk-test');
    expect(c.body.model).toBe('gpt-test');
    expect(c.body.max_completion_tokens).toBe(8000);
    expect(c.body.max_tokens).toBeUndefined();
    expect(c.body.response_format?.type).toBe('json_schema');
    expect(c.body.response_format?.json_schema?.schema).toMatchObject({ type: 'object', required: ['title', 'score'] });
  });

  it('NVIDIA-style endpoint in json_object mode: schema in the prompt, max_tokens, tolerant parsing', async () => {
    const calls = stubChat(() => reply('<think>let me plan the joke</think>\n```json\n{"title":"Buna wins","score":9}\n```'));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai-compatible', baseUrl: 'https://integrate.api.nvidia.com/v1/', apiKey: 'nvapi-test', model: 'meta/llama-3.3-70b-instruct', jsonMode: 'json_object', price: { input: 0, output: 0 } });
    const res = await p.generate(request);
    expect(res.data).toEqual({ title: 'Buna wins', score: 9 });
    expect(res.info.name).toBe('openai-compatible:integrate.api.nvidia.com');
    const c = calls[0]!;
    expect(c.url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(c.body.max_tokens).toBe(8000);
    expect(c.body.max_completion_tokens).toBeUndefined();
    expect(c.body.response_format).toEqual({ type: 'json_object' });
    expect(c.body.messages[0]!.content).toContain('"required":["title","score"]');
  });

  it('prompt mode sends no response_format and no key when none is configured', async () => {
    const calls = stubChat(() => reply('Sure! {"title":"Ok","score":1} Hope that helps.'));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai-compatible', baseUrl: 'http://localhost:8000/v1', model: 'local', jsonMode: 'prompt', price: { input: 0, output: 0 } });
    expect((await p.generate(request)).data).toEqual({ title: 'Ok', score: 1 });
    expect(calls[0]!.body.response_format).toBeUndefined();
    expect(calls[0]!.headers.Authorization).toBeUndefined();
  });

  it('repairs a reply that fails validation once, then sums usage', async () => {
    const calls = stubChat((body) => (body.messages.length === 2 ? reply('{"title":"This title is far too long for the schema","score":42}') : reply('{"title":"Fixed","score":4}')));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'm', jsonMode: 'json_schema', price: { input: 1, output: 1 } });
    const res = await p.generate(request);
    expect(res.data).toEqual({ title: 'Fixed', score: 4 });
    expect(calls).toHaveLength(2);
    const repair = calls[1]!.body.messages;
    expect(repair[2]!.role).toBe('assistant');
    expect(repair[3]!.content).toMatch(/title[\s\S]*score/);
    expect(res.usage.inputTokens).toBe(2000);
  });

  it('gives up after one failed repair with a retryable error', async () => {
    stubChat(() => reply('not json at all'));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'm', jsonMode: 'json_schema', price: { input: 0, output: 0 } });
    const err = await p.generate(request).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).retryable).toBe(true);
  });

  it('retries rate limits, but not auth failures or refusals', async () => {
    let n = 0;
    stubChat(() => (n++ === 0 ? reply('slow down', { status: 429 }) : reply('{"title":"After retry","score":3}')));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'm', jsonMode: 'json_schema', price: { input: 0, output: 0 } });
    expect((await p.generate(request)).data.title).toBe('After retry');

    vi.restoreAllMocks();
    const auth = stubChat(() => reply('invalid api key', { status: 401 }));
    const authErr = (await p.generate(request).catch((e: unknown) => e)) as ProviderError;
    expect(authErr.retryable).toBe(false);
    expect(authErr.userMessage).toBe('The AI service is not configured correctly.');
    expect(auth).toHaveLength(1);

    vi.restoreAllMocks();
    stubChat(() => reply('', { refusal: 'I can’t help with that.' }));
    const refusal = (await p.generate(request).catch((e: unknown) => e)) as ProviderError;
    expect(refusal.retryable).toBe(false);
    expect(refusal.userMessage).toMatch(/declined/);
  });

  it('hints at AI_TEXT_JSON_MODE when an endpoint rejects response_format', async () => {
    stubChat(() => reply('response_format json_schema is not supported for this model', { status: 400 }));
    const p = new OpenAICompatibleTextProvider({ kind: 'openai-compatible', baseUrl: 'https://integrate.api.nvidia.com/v1', apiKey: 'k', model: 'm', jsonMode: 'json_schema', price: { input: 0, output: 0 } });
    const err = (await p.generate(request).catch((e: unknown) => e)) as ProviderError;
    expect(err.message).toMatch(/try json_object or prompt/);
  });

  it('extractJson handles fences, reasoning blocks and surrounding prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('<think>{"draft":true}</think>{"a":2}')).toEqual({ a: 2 });
    expect(extractJson('Here you go: {"a":{"b":3}} enjoy')).toEqual({ a: { b: 3 } });
    expect(() => extractJson('no braces')).toThrow();
  });
});

describe('text provider configuration', () => {
  const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32) };
  const problems = (extra: Record<string, string>) => {
    const r = envSchema.safeParse({ ...base, ...extra });
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
  };

  it('requires a model and key for openai, and a base URL and model for openai-compatible', () => {
    expect(problems({ AI_TEXT_PROVIDER: 'openai' })).toEqual(expect.arrayContaining(['OPENAI_API_KEY', 'AI_TEXT_MODEL']));
    expect(problems({ AI_TEXT_PROVIDER: 'openai', OPENAI_API_KEY: 'sk', AI_TEXT_MODEL: 'gpt-x' })).toEqual([]);
    expect(problems({ AI_TEXT_PROVIDER: 'openai-compatible' })).toEqual(expect.arrayContaining(['AI_TEXT_BASE_URL', 'AI_TEXT_MODEL']));
    expect(problems({ AI_TEXT_PROVIDER: 'openai-compatible', AI_TEXT_BASE_URL: 'https://integrate.api.nvidia.com/v1', AI_TEXT_MODEL: 'meta/llama-3.3-70b-instruct', AI_TEXT_API_KEY: 'nvapi-x' })).toEqual([]);
    expect(problems({ AI_TEXT_PROVIDER: 'openai-compatible', AI_TEXT_BASE_URL: 'not a url', AI_TEXT_MODEL: 'm' })).toContain('AI_TEXT_BASE_URL');
    expect(problems({ AI_TEXT_PRICE_INPUT_PER_MTOK: 'cheap' })).toContain('AI_TEXT_PRICE_INPUT_PER_MTOK');
  });

  it('keeps the anthropic default model and accepts the legacy moderation value', () => {
    const r = envSchema.parse({ ...base, AI_TEXT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k', AI_MODERATION_PROVIDER: 'anthropic' });
    expect(r.AI_TEXT_MODEL).toBeUndefined();
    expect(r.AI_MODERATION_PROVIDER).toBe('anthropic');
  });
});

describe('studio and moderation through an NVIDIA-style endpoint', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved = { ...env };

  beforeAll(async () => {
    Object.assign(env, {
      AI_TEXT_PROVIDER: 'openai-compatible',
      AI_TEXT_BASE_URL: 'https://integrate.api.nvidia.com/v1',
      AI_TEXT_API_KEY: 'nvapi-test-not-real',
      AI_TEXT_MODEL: 'meta/llama-3.3-70b-instruct',
      AI_TEXT_JSON_MODE: 'json_object',
      AI_TEXT_PRICE_INPUT_PER_MTOK: 0.5,
      AI_TEXT_PRICE_OUTPUT_PER_MTOK: 1.5,
      AI_MODERATION_PROVIDER: 'model',
    });
    ({ app, prisma } = await bootApp());
  });
  afterAll(async () => {
    await shutdown(app);
    Object.assign(env, saved);
  });

  const endpoint = () =>
    stubChat((body) => {
      if (body.messages[0]!.content.startsWith('You moderate')) {
        const blocked = body.messages[1]!.content.includes('BLOCK-THIS');
        return reply(JSON.stringify({ verdict: blocked ? 'block' : 'allow', categories: blocked ? ['threat'] : [], rationale: blocked ? 'threat' : 'banter' }));
      }
      return reply(
        JSON.stringify({
          ideas: [
            { title: 'Coffee break', text: 'Ethiopian Coffee fans brewing excuses since kickoff.', memeTop: 'Coffee fans at 90 minutes', memeBottom: 'Still waiting for the first shot', visualConcept: 'empty coffee cups on a terrace', factRefs: [] },
            { title: 'Saint George stroll', text: 'Saint George took a gentle walk and collected three points on the way.', memeTop: 'Saint George', memeBottom: 'Three points, no sweat', visualConcept: 'calm fan with a scarf', factRefs: [] },
          ],
        }),
      );
    });

  it('generates Studio ideas through the configured endpoint and records the cost', async () => {
    const calls = endpoint();
    const f = await fan(app, prisma);
    const res = await f.a
      .post('/api/studio/ideas', { clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), contentType: 'meme', language: 'en', humorStyle: 'savage_friendly', intensity: 2, context: { kind: 'none' }, count: 2 })
      .set('Idempotency-Key', `nvidia-ideas-${Date.now()}`);
    expect(res.status).toBe(201);
    expect(res.body.provider).toEqual({ name: 'openai-compatible:integrate.api.nvidia.com', isDevelopment: false });
    expect(res.body.ideas.map((i: { title: string }) => i.title)).toContain('Coffee break');
    const gen = calls.filter((c) => !c.body.messages[0]!.content.startsWith('You moderate'));
    expect(gen[0]!.headers.Authorization).toBe('Bearer nvapi-test-not-real');
    expect(gen[0]!.body.model).toBe('meta/llama-3.3-70b-instruct');
    const job = await prisma.generationJob.findFirstOrThrow({ where: { userId: f.id, type: 'IDEAS' }, orderBy: { createdAt: 'desc' } });
    expect(job.costMicrosUsd).toBeGreaterThan(0);
  });

  it('uses the same endpoint as the moderation classifier', async () => {
    endpoint();
    const f = await fan(app, prisma, { ageHours: 48 });
    await f.a.post('/api/posts', { body: 'Saint George by three, again.', language: 'en' }).expect(201);
    const blocked = await f.a.post('/api/posts', { body: 'BLOCK-THIS message', language: 'en' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('moderation_blocked');
  });
});
