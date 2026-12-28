import { z } from 'zod';
import { env } from '../../../config/env';
import { metrics } from '../../../common/observability';
import { Semaphore, withRetry, withTimeout } from '../resilience';
import { ProviderError, type TranscribeProvider } from '../types';

export interface TranscribeConfig {
  name: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** USD per minute of sound. */
  pricePerMinute: number;
}

const replySchema = z.object({ segments: z.array(z.object({ start: z.number(), end: z.number(), text: z.string(), no_speech_prob: z.number().optional() })).optional(), text: z.string().optional() });

/**
 * OpenAI's audio transcription, and servers that offer the same address. Asks for timed
 * segments, so each moment gets the words said in it; stretches the model itself takes
 * for noise (a stadium is loud) are left out.
 * Status: implemented and tested against a stand-in server, never run against OpenAI (no key here).
 */
export class OpenAITranscribeProvider implements TranscribeProvider {
  readonly available = true;
  readonly info;
  private readonly gate = new Semaphore(2);

  constructor(private readonly cfg: TranscribeConfig) {
    this.info = { name: cfg.name, model: cfg.model, isDevelopment: false };
  }

  async transcribe({ mp3, durationMs, signal }: { mp3: Buffer; durationMs: number; signal?: AbortSignal }) {
    const reply = await this.gate.run(() => withRetry({ retries: 2, label: 'transcribe' }, () => withTimeout(180_000, (s) => this.call(mp3, s), signal)));
    const segments = (reply.segments ?? (reply.text ? [{ start: 0, end: durationMs / 1000, text: reply.text }] : []))
      .filter((s) => (s.no_speech_prob ?? 0) < 0.6 && s.text.trim())
      .map((s) => ({ startMs: Math.max(0, Math.round(s.start * 1000)), endMs: Math.min(durationMs, Math.round(s.end * 1000)), text: s.text.trim() }));
    return { segments, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: Math.round((durationMs / 60_000) * this.cfg.pricePerMinute * 1_000_000) } };
  }

  private async call(mp3: Buffer, signal: AbortSignal) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(mp3)], { type: 'audio/mpeg' }), 'sound.mp3');
    form.append('model', this.cfg.model);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, { method: 'POST', headers: this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {}, body: form, signal });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new ProviderError(`connection failed: ${(err as Error).message}`, this.info.name, true);
    }
    metrics.inc('ai_transcribe_requests_total', { provider: this.info.name, status: String(res.status) });
    const text = await res.text();
    if (!res.ok) throw new ProviderError(`transcription ${res.status}: ${text.slice(0, 200)}`, this.info.name, res.status === 429 || res.status >= 500);
    try {
      return replySchema.parse(JSON.parse(text));
    } catch {
      throw new ProviderError('transcription reply not understood', this.info.name, false);
    }
  }
}

export function transcribeFromEnv() {
  const own = env.AI_TRANSCRIBE_PROVIDER === 'openai-compatible';
  return new OpenAITranscribeProvider({
    name: own ? `openai-compatible:${new URL(env.AI_TRANSCRIBE_BASE_URL!).host}` : 'openai',
    baseUrl: own ? env.AI_TRANSCRIBE_BASE_URL! : 'https://api.openai.com/v1',
    apiKey: own ? env.AI_TRANSCRIBE_API_KEY : env.OPENAI_API_KEY,
    model: env.AI_TRANSCRIBE_MODEL,
    pricePerMinute: env.AI_TRANSCRIBE_PRICE_PER_MINUTE ?? (own ? 0 : 0.006),
  });
}
