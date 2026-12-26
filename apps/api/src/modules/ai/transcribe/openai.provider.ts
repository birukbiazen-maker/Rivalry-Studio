import { z } from 'zod';
import { env } from '../../../config/env';
import { logger } from '../../../common/logger';
import { metrics } from '../../../common/observability';
import { Semaphore, withRetry, withTimeout } from '../resilience';
import { ProviderError, type Stretch, type TranscribeProvider, type TranscribeRequest } from '../types';

export interface TranscribeConfig {
  name: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** USD per minute of sound. */
  pricePerMinute: number;
}

const replySchema = z.object({
  segments: z.array(z.object({ start: z.number(), end: z.number(), text: z.string(), no_speech_prob: z.number().nullish() })).nullish(),
  text: z.string().nullish(),
});
type Segment = Stretch & { text: string };

/** Kept of what is said in one stretch. */
const MAX_WORDS = 400;
/** Heard on either side of a stretch, so words at its ends are whole. */
const AIR_MS = 400;

/** The words said during a stretch, from everything that was said. */
export const wordsIn = (segments: Segment[], { startMs, endMs }: Stretch) =>
  segments
    .filter((s) => Math.min(s.endMs, endMs) - Math.max(s.startMs, startMs) > Math.min(400, (s.endMs - s.startMs) / 2))
    .map((s) => s.text)
    .join(' ')
    .slice(0, MAX_WORDS);

/** The service won't take this sound or this way of asking; it may well take another. */
class Refused extends ProviderError {}

/**
 * OpenAI's audio transcription, and servers that offer the same address.
 *
 * Whisper says when each sentence was said: it gets the whole sound once, and stretches it
 * takes for noise itself (a stadium is loud) are left out. OpenAI's newer models give only
 * the words, so they get the sound of each wanted stretch on its own. A server that turns out
 * not to give times is asked that way too.
 * Status: implemented and tested against a stand-in server, never run against OpenAI (no key here).
 */
export class OpenAITranscribeProvider implements TranscribeProvider {
  readonly available = true;
  readonly info;
  private readonly gate = new Semaphore(4);
  private timed: boolean;

  constructor(private readonly cfg: TranscribeConfig) {
    this.info = { name: cfg.name, model: cfg.model, isDevelopment: false };
    this.timed = !/(^|\/)gpt-/i.test(cfg.model);
  }

  async transcribe(req: TranscribeRequest) {
    const whole = this.timed ? await this.whole(req) : null;
    const { words, heardMs } = whole?.words ? { words: whole.words, heardMs: 0 } : await this.oneByOne(req);
    const costMicrosUsd = Math.round((((whole?.heardMs ?? 0) + heardMs) / 60_000) * this.cfg.pricePerMinute * 1_000_000);
    return { words, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd } };
  }

  /** Everything at once, with times. No words back when the server has no times to give. */
  private async whole({ stretches, durationMs, sound }: TranscribeRequest): Promise<{ words: string[] | null; heardMs: number }> {
    const mp3 = await sound();
    try {
      const reply = await this.gate.run(() => this.ask(mp3, true));
      if (reply.segments?.length || !reply.text?.trim()) {
        const segments = (reply.segments ?? [])
          .filter((s) => (s.no_speech_prob ?? 0) < 0.6 && s.text.trim())
          .map((s) => ({ startMs: Math.round(s.start * 1000), endMs: Math.round(s.end * 1000), text: s.text.trim() }));
        return { words: stretches.map((s) => wordsIn(segments, s)), heardMs: durationMs };
      }
      this.timed = false;
      logger.info({ provider: this.info.name, model: this.info.model }, 'transcription gives no times; asking moment by moment from now on');
      return { words: null, heardMs: durationMs };
    } catch (err) {
      if (!(err instanceof Refused)) throw err;
      logger.info({ err, provider: this.info.name, model: this.info.model }, 'transcription refused the whole sound with times; asking moment by moment');
      return { words: null, heardMs: 0 };
    }
  }

  /**
   * Each stretch on its own. One the service refuses has no words; when the service itself is
   * in trouble no more are sent, and what was already written down is kept.
   */
  private async oneByOne({ stretches, durationMs, sound }: TranscribeRequest): Promise<{ words: string[]; heardMs: number }> {
    const words = stretches.map(() => '');
    let heardMs = 0;
    let answers = 0;
    let failure: unknown;
    let down = false;
    await Promise.all(
      stretches.map((s, i) =>
        this.gate.run(async () => {
          if (down) return;
          const part = { startMs: Math.max(0, s.startMs - AIR_MS), endMs: Math.min(durationMs, s.endMs + AIR_MS) };
          try {
            const reply = await this.ask(await sound(part), false);
            words[i] = (reply.text ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_WORDS);
            heardMs += part.endMs - part.startMs;
            answers++;
          } catch (err) {
            failure ??= err;
            if (!(err instanceof Refused)) down = true;
          }
        }),
      ),
    );
    if (failure && !answers) throw failure;
    if (failure) logger.warn({ err: failure, provider: this.info.name, answers, of: stretches.length }, 'some moments could not be written down');
    return { words, heardMs };
  }

  private ask = (mp3: Buffer, times: boolean) => withRetry({ retries: 2, label: 'transcribe' }, () => withTimeout(times ? 180_000 : 45_000, (signal) => this.call(mp3, times, signal)));

  private async call(mp3: Buffer, times: boolean, signal: AbortSignal) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(mp3)], { type: 'audio/mpeg' }), 'sound.mp3');
    form.append('model', this.cfg.model);
    form.append('response_format', times ? 'verbose_json' : 'json');
    if (times) form.append('timestamp_granularities[]', 'segment');
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, { method: 'POST', headers: this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {}, body: form, signal });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new ProviderError(`connection failed: ${(err as Error).message}`, this.info.name, true);
    }
    metrics.inc('ai_transcribe_requests_total', { provider: this.info.name, status: String(res.status) });
    const text = await res.text();
    if (!res.ok) {
      const why = `transcription ${res.status}: ${text.slice(0, 200)}`;
      throw [400, 413, 422].includes(res.status) ? new Refused(why, this.info.name, false) : new ProviderError(why, this.info.name, res.status === 429 || res.status >= 500);
    }
    try {
      return replySchema.parse(JSON.parse(text));
    } catch {
      throw new ProviderError('transcription reply not understood', this.info.name, false);
    }
  }
}

/** Where speech is written down, and by what, from the settings. */
export function transcribeSettings(): TranscribeConfig & { retires: string | null } {
  if (env.AI_TRANSCRIBE_PROVIDER === 'openai-compatible') {
    return {
      name: `openai-compatible:${new URL(env.AI_TRANSCRIBE_BASE_URL!).host}`,
      baseUrl: env.AI_TRANSCRIBE_BASE_URL!,
      apiKey: env.AI_TRANSCRIBE_API_KEY,
      // What most servers of one's own answer to, whichever Whisper they run.
      model: env.AI_TRANSCRIBE_MODEL ?? 'whisper-1',
      pricePerMinute: env.AI_TRANSCRIBE_PRICE_PER_MINUTE ?? 0,
      retires: null,
    };
  }
  const model = env.AI_TRANSCRIBE_MODEL ?? 'gpt-transcribe';
  return {
    name: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: env.OPENAI_API_KEY,
    model,
    pricePerMinute: env.AI_TRANSCRIBE_PRICE_PER_MINUTE ?? (model === 'gpt-transcribe' ? 0.0045 : 0.006),
    // OpenAI's notice of August 2026 names these.
    retires: /^(whisper-1|gpt-4o-(mini-)?transcribe.*)$/.test(model) ? '26 February 2027' : null,
  };
}

export const transcribeFromEnv = () => new OpenAITranscribeProvider(transcribeSettings());
