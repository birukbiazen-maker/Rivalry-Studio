import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { OpenAITranscribeProvider, transcribeSettings, wordsIn } from '../src/modules/ai/transcribe/openai.provider';
import type { Stretch } from '../src/modules/ai/types';

const settings = { AI_TRANSCRIBE_PROVIDER: env.AI_TRANSCRIBE_PROVIDER, AI_TRANSCRIBE_MODEL: env.AI_TRANSCRIBE_MODEL, AI_TRANSCRIBE_BASE_URL: env.AI_TRANSCRIBE_BASE_URL, AI_TRANSCRIBE_API_KEY: env.AI_TRANSCRIBE_API_KEY, AI_TRANSCRIBE_PRICE_PER_MINUTE: env.AI_TRANSCRIBE_PRICE_PER_MINUTE, OPENAI_API_KEY: env.OPENAI_API_KEY };
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Object.assign(env, settings);
});

const provider = (model: string) => new OpenAITranscribeProvider({ name: 'ears', baseUrl: 'https://ears.example.test/v1/', apiKey: 'key-123', model, pricePerMinute: 0.006 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A service whose answers depend on the sound it is sent; the "sound" here is just which part was asked for. */
function service(answer: (ask: { part: string; form: FormData }) => Response) {
  const asked: { url: string; auth: string; part: string; form: FormData }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const form = init!.body as FormData;
    const file = form.get('file') as File;
    expect(file.name).toBe('sound.mp3');
    const ask = { part: await file.text(), form };
    asked.push({ url: String(url), auth: (init!.headers as Record<string, string>).Authorization!, ...ask });
    return answer(ask);
  });
  return asked;
}
const video = (stretches: Stretch[], durationMs = 60_000) => ({ stretches, durationMs, sound: async (part?: Stretch) => Buffer.from(part ? `${part.startMs}-${part.endMs}` : 'all') });
const THREE = [{ startMs: 0, endMs: 4000 }, { startMs: 3500, endMs: 8000 }, { startMs: 56_000, endMs: 60_000 }];

describe('a model that gives only the words', () => {
  it('gets each stretch on its own, with a little air, and is paid for what it heard', async () => {
    const asked = service(({ part }) => json({ text: ` heard\n${part} `, languages: [{ code: 'am' }], usage: { type: 'duration', seconds: 4 } }));
    const res = await provider('gpt-transcribe').transcribe(video(THREE));
    // Two that overlap don't share their words.
    expect(res.words).toEqual(['heard 0-4400', 'heard 3100-8400', 'heard 55600-60000']);
    expect(asked[0]).toMatchObject({ url: 'https://ears.example.test/v1/audio/transcriptions', auth: 'Bearer key-123' });
    for (const { form } of asked) expect([...form.keys()].sort()).toEqual(['file', 'model', 'response_format']);
    expect(asked[0]!.form.get('response_format')).toBe('json');
    expect(res.usage.costMicrosUsd).toBe(Math.round(((4400 + 5300 + 4400) / 60_000) * 6000));
  });

  it('goes on without the one stretch the service refuses', async () => {
    const asked = service(({ part }) => (part.startsWith('0-') ? json({ error: { message: 'Audio file is too short' } }, 400) : json({ text: part })));
    expect((await provider('gpt-transcribe').transcribe(video(THREE))).words).toEqual(['', '3100-8400', '55600-60000']);
    expect(asked).toHaveLength(3);
  });

  it('stops asking a service that is in trouble, and keeps what it has', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ startMs: i * 5000, endMs: i * 5000 + 3000 }));
    let n = 0;
    const asked = service(({ part }) => (++n <= 3 ? json({ text: part }) : json({ error: { message: 'You exceeded your current quota' } }, 403)));
    const res = await provider('gpt-transcribe').transcribe(video(many, 100_000));
    expect(res.words.filter(Boolean)).toHaveLength(3);
    expect(asked.length).toBeLessThan(10);
  });

  it('fails when nothing at all could be written down', async () => {
    service(() => json({ error: { message: 'Incorrect API key provided' } }, 401));
    await expect(provider('gpt-transcribe').transcribe(video(THREE))).rejects.toThrow('transcription 401');
  });

  it('asks again when the service is busy', async () => {
    let n = 0;
    service(() => (++n === 1 ? json({}, 429) : json({ text: 'Goal!' })));
    expect((await provider('gpt-transcribe').transcribe(video([THREE[0]!]))).words).toEqual(['Goal!']);
    expect(n).toBe(2);
  });
});

describe('a model that says when each sentence was said', () => {
  it('gets the whole sound once; noise is left out', async () => {
    const asked = service(() => json({ text: 'x', segments: [{ start: 0.5, end: 3, text: ' What a pass. ', no_speech_prob: 0.1 }, { start: 5, end: 7, text: 'Thank you.', no_speech_prob: 0.9 }, { start: 57, end: 59.4, text: 'It is over!', no_speech_prob: null }] }));
    const res = await provider('whisper-1').transcribe(video(THREE));
    expect(res.words).toEqual(['What a pass.', '', 'It is over!']);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.part).toBe('all');
    expect([asked[0]!.form.get('response_format'), asked[0]!.form.get('timestamp_granularities[]')]).toEqual(['verbose_json', 'segment']);
    expect(res.usage.costMicrosUsd).toBe(6000);
  });

  it('hears nothing in a video where nothing is said, without asking again', async () => {
    const asked = service(() => json({ text: '', segments: [] }));
    expect((await provider('whisper-1').transcribe(video(THREE))).words).toEqual(['', '', '']);
    expect(asked).toHaveLength(1);
  });

  it('is asked moment by moment once it turns out to give no times', async () => {
    const asked = service(({ part }) => json({ text: part }));
    const ears = provider('my-own-model');
    // Before, every moment was given everything that was said in the video.
    expect((await ears.transcribe(video(THREE))).words).toEqual(['0-4400', '3100-8400', '55600-60000']);
    expect(asked.map((a) => a.part)).toEqual(['all', '0-4400', '3100-8400', '55600-60000']);
    await ears.transcribe(video(THREE));
    expect(asked.slice(4).map((a) => a.part)).not.toContain('all');
  });

  it('is asked moment by moment when it refuses to give times, or the whole sound is too much', async () => {
    const asked = service(({ part, form }) => (form.get('response_format') === 'verbose_json' ? json({ error: { message: "response_format 'verbose_json' is not compatible" } }, 400) : json({ text: part })));
    const res = await provider('my-own-model').transcribe(video(THREE));
    expect(res.words).toEqual(['0-4400', '3100-8400', '55600-60000']);
    expect(asked).toHaveLength(4);
    expect(res.usage.costMicrosUsd).toBe(1410);
  });

  it('gives a stretch the sentences that are mostly in it', () => {
    const said = [{ startMs: 0, endMs: 2000, text: 'one' }, { startMs: 2000, endMs: 5000, text: 'two' }, { startMs: 5000, endMs: 5600, text: 'three' }];
    expect(wordsIn(said, { startMs: 1000, endMs: 5200 })).toBe('one two');
    expect(wordsIn(said, { startMs: 4700, endMs: 6000 })).toBe('three');
  });
});

describe('which model, from the settings', () => {
  it("is OpenAI's current one with openai, and the usual name with a server of one's own", () => {
    Object.assign(env, { AI_TRANSCRIBE_PROVIDER: 'openai', AI_TRANSCRIBE_MODEL: undefined, AI_TRANSCRIBE_PRICE_PER_MINUTE: undefined, OPENAI_API_KEY: 'openai-key' });
    expect(transcribeSettings()).toMatchObject({ model: 'gpt-transcribe', apiKey: 'openai-key', pricePerMinute: 0.0045, retires: null });
    Object.assign(env, { AI_TRANSCRIBE_PROVIDER: 'openai-compatible', AI_TRANSCRIBE_BASE_URL: 'https://ears.example.test/v1', AI_TRANSCRIBE_API_KEY: 'own-key' });
    expect(transcribeSettings()).toMatchObject({ model: 'whisper-1', apiKey: 'own-key', pricePerMinute: 0, retires: null, name: 'openai-compatible:ears.example.test' });
  });

  it('knows which of OpenAI\'s models are about to go', () => {
    Object.assign(env, { AI_TRANSCRIBE_PROVIDER: 'openai', AI_TRANSCRIBE_PRICE_PER_MINUTE: undefined, OPENAI_API_KEY: 'openai-key' });
    for (const model of ['whisper-1', 'gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe-diarize']) {
      env.AI_TRANSCRIBE_MODEL = model;
      expect(transcribeSettings()).toMatchObject({ model, pricePerMinute: 0.006, retires: '26 February 2027' });
    }
    env.AI_TRANSCRIBE_MODEL = 'gpt-transcribe-2';
    expect(transcribeSettings().retires).toBeNull();
  });
});
