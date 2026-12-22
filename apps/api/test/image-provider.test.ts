import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envSchema } from '../src/config/env';
import { COMPATIBLE_SETUP, OPENAI_SETUP, OpenAIImageProvider, imageError } from '../src/modules/ai/image/openai.provider';

const reply = (status: number, error?: { code?: string; message?: string }) => new Response(JSON.stringify(error ? { error } : {}), { status });
const png = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#E6007E' } }).png().toBuffer();
const request = { prompt: 'Fans celebrating', style: 'poster', width: 1080, height: 1920, palette: { primary: '#0E5C3A', secondary: '#C6F432' }, labels: {}, seed: 's' };

afterEach(() => vi.restoreAllMocks());

describe('OpenAI image errors', () => {
  it('a 403 logs OpenAI’s reason and what to check, and tells the fan it is a setup problem', async () => {
    const err = await imageError(reply(403, { message: 'Your organization must be verified to use the model `gpt-image-1`.' }), 'gpt-image-1');
    expect(err.message).toContain('openai 403: Your organization must be verified');
    expect(err.message).toContain('verify the organisation');
    expect(err.retryable).toBe(false);
    expect(err.userMessage).toBe('Image generation is not set up correctly yet. Please try again later.');
  });

  it('a 404 names the model setting; a 401 the key', async () => {
    expect((await imageError(reply(404, { message: 'The model `nope` does not exist.' }), 'nope')).message).toContain('model "nope" not found: check OPENAI_IMAGE_MODEL');
    expect((await imageError(reply(401, { message: 'Incorrect API key provided.' }), 'm')).message).toContain('check OPENAI_API_KEY');
  });

  it('keeps the safety message for declined prompts and retries busy or failing upstreams', async () => {
    const declined = await imageError(reply(400, { code: 'moderation_blocked', message: 'Rejected by the safety system.' }), 'm');
    expect(declined.userMessage).toBe('That image idea was declined by the image model. Try a different description.');
    expect((await imageError(reply(429, { message: 'Rate limit reached' }), 'm')).retryable).toBe(true);
    expect((await imageError(reply(503), 'm')).retryable).toBe(true);
    expect((await imageError(new Response('not json', { status: 403 }), 'm')).message).toContain('openai 403: (no message)');
  });

  it('points an OpenAI-compatible service’s errors at its own settings', async () => {
    const e401 = await imageError(reply(401, { message: 'bad key' }), 'flux', COMPATIBLE_SETUP);
    expect(e401.message).toContain('image service 401: bad key — check AI_IMAGE_API_KEY');
    const e404 = await imageError(new Response(JSON.stringify({ error: 'no such model' }), { status: 404 }), 'flux', COMPATIBLE_SETUP);
    expect(e404.message).toContain('check AI_IMAGE_MODEL and AI_IMAGE_BASE_URL');
    expect(e404.message).toContain('no such model'); // error given as a plain string
    expect(e404.provider).toBe('openai-compatible-images');
  });
});

describe('OpenAI-compatible image service', () => {
  const provider = (extra: Partial<ConstructorParameters<typeof OpenAIImageProvider>[0]> = {}) =>
    new OpenAIImageProvider({ setup: COMPATIBLE_SETUP, baseUrl: 'https://images.example.test/v1/', apiKey: 'key-123', model: 'flux-test', pricePerImage: 0.003, ...extra });

  it('sends the guarded prompt to <base>/images/generations and crops an inline picture to the frame', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return new Response(JSON.stringify({ data: [{ b64_json: (await png(1024, 1536)).toString('base64') }] }), { status: 200 });
    });
    const res = await provider().generate(request);
    expect(calls[0]!.url).toBe('https://images.example.test/v1/images/generations');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: 'flux-test', size: '1024x1536', n: 1 });
    expect(body.response_format).toBeUndefined();
    expect(body.prompt).toContain('Fans celebrating');
    expect(body.prompt).toContain('no club crests or logos');
    const meta = await sharp(res.png).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1080, 1920, 'png']);
    expect(res.info).toMatchObject({ name: 'openai-compatible-images', model: 'flux-test', isDevelopment: false });
    expect(res.usage.costMicrosUsd).toBe(3000);
  });

  it('downloads a picture the service links to, and sends response_format only when set', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      calls.push(String(url));
      if (String(url).endsWith('/images/generations')) {
        expect(JSON.parse(String(init!.body)).response_format).toBe('url');
        return new Response(JSON.stringify({ data: [{ url: 'https://cdn.example.test/pic.png' }] }), { status: 200 });
      }
      return new Response(new Uint8Array(await png(512, 512)), { status: 200 });
    });
    const res = await provider({ responseFormat: 'url' }).generate({ ...request, width: 1080, height: 1080 });
    expect(calls).toEqual(['https://images.example.test/v1/images/generations', 'https://cdn.example.test/pic.png']);
    expect((await sharp(res.png).metadata()).width).toBe(1080);
  });

  it('refuses plain-http links, works without a key, and treats a non-image reply as retryable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ url: 'http://evil.example/x.png' }] }), { status: 200 }));
    await expect(provider().generate(request)).rejects.toMatchObject({ retryable: false });
    const seen: RequestInit[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
      seen.push(init!);
      return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('not an image').toString('base64') }] }), { status: 200 });
    });
    await expect(provider({ apiKey: undefined }).generate(request)).rejects.toMatchObject({ retryable: true, message: 'reply was not an image' });
    expect((seen[0]!.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('OpenAI keeps its own address and model', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ data: [{ b64_json: (await png(1024, 1024)).toString('base64') }] }), { status: 200 });
    });
    const res = await new OpenAIImageProvider({ setup: OPENAI_SETUP, baseUrl: 'https://api.openai.com/v1', apiKey: 'sk', model: 'gpt-image-1', pricePerImage: 0.04 }).generate({ ...request, width: 1080, height: 1080 });
    expect(calls).toEqual(['https://api.openai.com/v1/images/generations']);
    expect(res.info.name).toBe('openai-images');
  });
});

describe('image provider settings', () => {
  const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32) };
  const problems = (extra: Record<string, string>) => {
    const r = envSchema.safeParse({ ...base, ...extra });
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
  };
  it('needs an address and a model for openai-compatible, a key for openai', () => {
    expect(problems({ AI_IMAGE_PROVIDER: 'openai-compatible' })).toEqual(expect.arrayContaining(['AI_IMAGE_BASE_URL', 'AI_IMAGE_MODEL']));
    expect(problems({ AI_IMAGE_PROVIDER: 'openai-compatible', AI_IMAGE_BASE_URL: 'https://x/v1', AI_IMAGE_MODEL: 'm' })).toEqual([]);
    expect(problems({ AI_IMAGE_PROVIDER: 'openai' })).toEqual(['OPENAI_API_KEY']);
    expect(problems({ AI_IMAGE_PROVIDER: 'openai-compatible', AI_IMAGE_BASE_URL: 'https://x/v1', AI_IMAGE_MODEL: 'm', AI_IMAGE_PRICE_PER_IMAGE: 'free' })).toEqual(['AI_IMAGE_PRICE_PER_IMAGE']);
  });
});
