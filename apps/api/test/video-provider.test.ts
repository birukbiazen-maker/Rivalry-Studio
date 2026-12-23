import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envSchema } from '../src/config/env';
import { ProviderError } from '../src/modules/ai/types';
import { OpenAIVideoProvider, videoError } from '../src/modules/ai/video/openai.provider';

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(64)]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const request = { prompt: 'Our striker curls one into the top corner', seconds: 8, width: 1080, height: 1920, palette: { primary: '#C8102E', secondary: '#0B3D91' } };
const provider = (extra: Partial<ConstructorParameters<typeof OpenAIVideoProvider>[0]> = {}) =>
  new OpenAIVideoProvider({ baseUrl: 'https://video.example.test/v1/', apiKey: 'key-123', model: 'sora-2', pricePerSecond: 0.1, portraitSize: '720x1280', pollMs: 1, ...extra });

/** A stub of the service: creates, reports `statuses` in turn, then serves the MP4. */
function stub(statuses: object[], opts: { create?: () => Response; content?: () => Response } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  let poll = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith('/videos') && init?.method === 'POST') return opts.create?.() ?? json({ id: 'video_123', status: 'queued', progress: 0 });
    if (u.endsWith('/content')) return opts.content?.() ?? new Response(new Uint8Array(MP4), { status: 200, headers: { 'content-type': 'video/mp4' } });
    const s = statuses[Math.min(poll++, statuses.length - 1)]!;
    return s instanceof Response ? s : json(s);
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

describe('OpenAI video clips (stubbed service)', () => {
  it('asks for a guarded portrait clip, follows its progress and downloads the MP4', async () => {
    const calls = stub([{ id: 'video_123', status: 'in_progress', progress: 40 }, { id: 'video_123', status: 'in_progress', progress: 80 }, { id: 'video_123', status: 'completed', progress: 100 }]);
    const progress: number[] = [];
    const res = await provider().generate({ ...request, onProgress: (p) => progress.push(p) });
    const create = calls[0]!;
    expect(create.url).toBe('https://video.example.test/v1/videos');
    expect((create.init!.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    const form = create.init!.body as FormData;
    expect(form.get('model')).toBe('sora-2');
    expect(form.get('seconds')).toBe('8');
    expect(form.get('size')).toBe('720x1280');
    expect(form.get('input_reference')).toBeNull(); // no picture given, none sent
    const prompt = String(form.get('prompt'));
    expect(prompt).toContain('Our striker curls one into the top corner');
    expect(prompt).toMatch(/no real people or recognisable likenesses/);
    expect(prompt).toMatch(/no club crests or logos/);
    expect(prompt).toMatch(/no spoken dialogue/);
    expect(calls.slice(1, -1).every((c) => c.url === 'https://video.example.test/v1/videos/video_123')).toBe(true);
    expect(calls.at(-1)!.url).toBe('https://video.example.test/v1/videos/video_123/content');
    expect(progress).toEqual([0, 40, 80]);
    expect(res).toMatchObject({ width: 720, height: 1280, seconds: 8, vendorId: 'video_123', info: { name: 'openai-video', model: 'sora-2', isDevelopment: false } });
    expect(res.mp4.equals(MP4)).toBe(true);
    expect(res.usage.costMicrosUsd).toBe(800_000); // 8 s × $0.10
  });

  it('turns the size for a landscape video, and sends a starting picture at exactly that size', async () => {
    const calls = stub([{ id: 'video_123', status: 'completed' }]);
    const start = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#E6007E' } }).png().toBuffer();
    await provider({ portraitSize: '1024x1792' }).generate({ ...request, width: 1920, height: 1080, startImage: start });
    const form = calls[0]!.init!.body as FormData;
    expect(form.get('size')).toBe('1792x1024');
    const ref = form.get('input_reference') as File;
    expect(ref.type).toBe('image/png');
    expect(await sharp(Buffer.from(await ref.arrayBuffer())).metadata()).toMatchObject({ width: 1792, height: 1024 });
    expect(String(form.get('prompt'))).toContain('Start from the given picture');
  });

  it('retries a busy service when starting the clip, but never once a clip exists', async () => {
    let creates = 0;
    const calls = stub([json({ error: { message: 'boom' } }, 500), { id: 'video_123', status: 'completed' }], {
      create: () => (++creates === 1 ? json({ error: { message: 'Rate limit reached' } }, 429) : json({ id: 'video_123', status: 'queued' })),
    });
    await provider().generate(request);
    expect(creates).toBe(2);
    // A status hiccup is waited out, not answered with a second clip.
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(2);
  });

  it('tells the fan when the service declines the scene, and when a clip fails; neither is retried', async () => {
    stub([{ id: 'video_123', status: 'failed', error: { code: 'moderation_blocked', message: 'Your request was blocked by our moderation system.' } }]);
    const declined = await provider().generate(request).catch((e: ProviderError) => e);
    expect(declined).toBeInstanceOf(ProviderError);
    expect((declined as ProviderError).retryable).toBe(false);
    expect((declined as ProviderError).userMessage).toBe('The AI video service declined this scene. Try different words.');
    vi.restoreAllMocks();
    stub([{ id: 'video_123', status: 'failed', error: { code: 'internal_error', message: 'Something went wrong' } }]);
    const failed = (await provider().generate(request).catch((e: ProviderError) => e)) as ProviderError;
    expect(failed.retryable).toBe(false);
    expect(failed.userMessage).toBe('The AI video service could not make this clip. Your credits have been refunded.');
    expect(failed.message).toContain('video_123 failed: internal_error Something went wrong');
  });

  it('gives up on a clip that never finishes, a status that stays unavailable, or a reply that is not an MP4', async () => {
    stub([{ id: 'video_123', status: 'in_progress', progress: 5 }]);
    expect(((await provider({ maxWaitMs: 30 }).generate(request).catch((e) => e)) as ProviderError).message).toMatch(/not ready after/);
    vi.restoreAllMocks();
    stub([json({}, 503)]);
    expect(((await provider().generate(request).catch((e) => e)) as ProviderError).message).toMatch(/status unavailable \(503\)/);
    vi.restoreAllMocks();
    stub([{ id: 'video_123', status: 'completed' }], { content: () => new Response('<html>oops</html>', { status: 200 }) });
    expect(((await provider().generate(request).catch((e) => e)) as ProviderError).message).toBe('reply was not an MP4');
  });

  it('explains setup problems in the log and keeps the fan’s message short', async () => {
    const e401 = await videoError(json({ error: { message: 'Incorrect API key provided.' } }, 401), 'sora-2');
    expect(e401.message).toContain('openai video 401: Incorrect API key provided. — check OPENAI_API_KEY');
    expect(e401.userMessage).toBe('AI video clips are not set up correctly yet. Please try again later.');
    const e403 = await videoError(json({ error: { message: 'Your organization must be verified to use the model `sora-2`.' } }, 403), 'sora-2');
    expect(e403.message).toContain('verify the organisation');
    expect((await videoError(json({ error: { message: 'nope' } }, 404), 'sora-3')).message).toContain('check AI_VIDEO_MODEL and AI_VIDEO_BASE_URL');
    expect((await videoError(json({ error: { message: 'Input image contains a public figure.' } }, 400), 'sora-2')).userMessage).toBe('The AI video service declined this scene. Try different words.');
    expect((await videoError(json({ error: { message: 'Invalid size' } }, 400), 'sora-2')).userMessage).toBe('The AI video service rejected this request.');
    expect((await videoError(json({}, 503), 'sora-2')).retryable).toBe(true);
  });

  it('needs a key for openai, and refuses the dev stand-in in production', () => {
    const base = { DATABASE_URL: 'postgresql://x', REDIS_URL: 'redis://x', JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40), MEDIA_SIGNING_SECRET: 'c'.repeat(40) };
    const problems = (extra: Record<string, string>) => {
      const r = envSchema.safeParse({ ...base, ...extra });
      return r.success ? [] : r.error.issues.map((i) => String(i.path[0]));
    };
    expect(problems({ AI_VIDEO_PROVIDER: 'openai' })).toEqual(['OPENAI_API_KEY']);
    expect(problems({ AI_VIDEO_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-test' })).toEqual([]);
    expect(problems({ AI_VIDEO_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-test', AI_VIDEO_PORTRAIT_SIZE: 'big' })).toEqual(['AI_VIDEO_PORTRAIT_SIZE']);
    expect(problems({ NODE_ENV: 'production', AI_VIDEO_PROVIDER: 'dev' })).toContain('AI_VIDEO_PROVIDER');
    expect(problems({ NODE_ENV: 'production', AI_VIDEO_PROVIDER: 'none' })).not.toContain('AI_VIDEO_PROVIDER');
  });
});
