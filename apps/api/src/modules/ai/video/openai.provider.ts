import sharp from 'sharp';
import { env } from '../../../config/env';
import { Semaphore, withRetry } from '../resilience';
import { ProviderError, type VideoClipProvider, type VideoClipRequest, type VideoClipResult } from '../types';

const NAME = 'openai-video';
/** Shown to fans (translated in the web app) when the service isn't usable as configured. */
const NOT_SET_UP_MESSAGE = 'AI video clips are not set up correctly yet. Please try again later.';
const DECLINED_MESSAGE = 'The AI video service declined this scene. Try different words.';
const FAILED_MESSAGE = 'The AI video service could not make this clip. Your credits have been refunded.';
const MAX_CLIP_BYTES = 200 * 1024 * 1024;

interface VideoJob {
  id?: string;
  status?: 'queued' | 'in_progress' | 'completed' | 'failed' | string;
  progress?: number;
  error?: { code?: string | null; message?: string } | null;
}

export interface OpenAIVideoOptions {
  /** Ends in /v1. */
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** USD per second of clip, for cost accounting. */
  pricePerSecond: number;
  /** The portrait size to ask for, e.g. 720x1280; landscape frames swap it. */
  portraitSize: string;
  /** How often to ask whether the clip is ready, and for how long at most. */
  pollMs?: number;
  maxWaitMs?: number;
}

const declined = (text: string, code?: string | null) => code === 'moderation_blocked' || /moderation|safety|content polic|not allowed|likeness|public figure/i.test(text);

/** An error reply from the service as a ProviderError: the log gets its reason and what to check, the fan a short message. */
export async function videoError(res: Response, model: string): Promise<ProviderError> {
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: string | null; message?: string } | string };
  const error = typeof body.error === 'string' ? { message: body.error, code: null } : body.error;
  const detail = error?.message?.slice(0, 500) ?? '';
  const log = (hint: string) => `openai video ${res.status}: ${detail || '(no message)'}${hint ? ` — ${hint}` : ''}`;
  if (res.status === 429 || res.status >= 500) return new ProviderError(log(''), NAME, true);
  if (res.status === 400) return new ProviderError(log(''), NAME, false, declined(detail, error?.code) ? DECLINED_MESSAGE : 'The AI video service rejected this request.');
  if (res.status === 401) return new ProviderError(log('check OPENAI_API_KEY'), NAME, false, NOT_SET_UP_MESSAGE);
  if (res.status === 403) return new ProviderError(log(`the key may not have access to "${model}": verify the organisation (platform.openai.com → Settings → Organization) and check the project's allowed models`), NAME, false, NOT_SET_UP_MESSAGE);
  if (res.status === 404) return new ProviderError(log(`model "${model}" or the address not found: check AI_VIDEO_MODEL and AI_VIDEO_BASE_URL`), NAME, false, NOT_SET_UP_MESSAGE);
  return new ProviderError(log(''), NAME, false);
}

/**
 * OpenAI's video API (Sora): POST {base}/videos starts a clip, GET {base}/videos/{id} says
 * how it is going, GET {base}/videos/{id}/content returns the MP4. The fan's words are
 * wrapped with guardrails (original cartoon characters only: no real people or likenesses,
 * no crests, logos or written text, no dialogue). A starting picture is sent only when the
 * caller passes one: the scene's own generated picture, never a fan's upload.
 *
 * Only the creation request is retried: once a clip exists, a failure is final (a second
 * clip would be paid for twice).
 * Status: implemented and tested against a stub; not exercised against the live service here.
 */
export class OpenAIVideoProvider implements VideoClipProvider {
  readonly info: VideoClipProvider['info'];
  readonly available = true;
  private readonly gate = new Semaphore(2);
  private readonly base: string;

  constructor(private readonly opts: OpenAIVideoOptions) {
    this.info = { name: NAME, model: opts.model, isDevelopment: false };
    this.base = opts.baseUrl.replace(/\/+$/, '');
  }

  /** The service's size for a frame: portrait unless the frame is wider than tall. */
  sizeFor(width: number, height: number) {
    const [w, h] = this.opts.portraitSize.split('x').map(Number) as [number, number];
    return width > height ? { w: h, h: w } : { w, h };
  }

  prompt(req: VideoClipRequest) {
    return [
      `Original 2D cartoon animation for a football fan comedy app: ${req.prompt.trim()}.`,
      req.startImage ? 'Start from the given picture and keep its characters, setting and colours.' : '',
      `Colour palette built around ${req.palette.primary} and ${req.palette.secondary}. Lively motion, a moving camera, crowd reactions.`,
      'Strict rules: original cartoon characters only, no real people or recognisable likenesses (no real players, coaches, referees or celebrities), no club crests or logos, no brand marks, no written text, no spoken dialogue, family friendly.',
    ]
      .filter(Boolean)
      .join(' ');
  }

  private headers(): Record<string, string> {
    return this.opts.apiKey ? { Authorization: `Bearer ${this.opts.apiKey}` } : {};
  }

  async generate(req: VideoClipRequest): Promise<VideoClipResult> {
    const { w, h } = this.sizeFor(req.width, req.height);
    return this.gate.run(async () => {
      const form = new FormData();
      form.set('model', this.opts.model);
      form.set('prompt', this.prompt(req));
      form.set('seconds', String(req.seconds));
      form.set('size', `${w}x${h}`);
      if (req.startImage) {
        // The service wants the picture at exactly the clip's size.
        const png = await sharp(req.startImage).resize(w, h, { fit: 'cover' }).png().toBuffer();
        form.set('input_reference', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'start.png');
      }
      const created = await withRetry({ retries: 2, label: 'video-clip-create' }, async () => {
        const res = await fetch(`${this.base}/videos`, { method: 'POST', headers: this.headers(), body: form, signal: req.signal });
        if (!res.ok) throw await videoError(res, this.opts.model);
        return (await res.json().catch(() => ({}))) as VideoJob;
      });
      if (!created.id) throw new ProviderError('no clip id returned', NAME, false, FAILED_MESSAGE);
      await this.waitFor(created, req);
      const mp4 = await this.content(created.id, req.signal);
      return {
        mp4,
        width: w,
        height: h,
        seconds: req.seconds,
        vendorId: created.id,
        info: this.info,
        usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: Math.round(req.seconds * this.opts.pricePerSecond * 1_000_000) },
      };
    });
  }

  /** Polls until the clip is ready. A failed clip, or no answer for too long, is final. */
  private async waitFor(job: VideoJob, req: VideoClipRequest): Promise<void> {
    const pollMs = this.opts.pollMs ?? 5000;
    const deadline = Date.now() + (this.opts.maxWaitMs ?? 15 * 60_000);
    let current = job;
    let misses = 0;
    for (;;) {
      if (current.status === 'completed') return;
      if (current.status === 'failed') {
        const msg = current.error?.message ?? '';
        throw new ProviderError(`openai video ${job.id} failed: ${current.error?.code ?? ''} ${msg}`.trim(), NAME, false, declined(msg, current.error?.code) ? DECLINED_MESSAGE : FAILED_MESSAGE);
      }
      if (typeof current.progress === 'number') req.onProgress?.(Math.max(0, Math.min(100, current.progress)));
      if (Date.now() > deadline) throw new ProviderError(`openai video ${job.id} not ready after ${Math.round((this.opts.maxWaitMs ?? 900_000) / 1000)}s`, NAME, false, FAILED_MESSAGE);
      if (req.signal?.aborted) throw new ProviderError(`openai video ${job.id}: stopped waiting`, NAME, false, FAILED_MESSAGE);
      await new Promise((r) => setTimeout(r, pollMs));
      const res = await fetch(`${this.base}/videos/${encodeURIComponent(job.id!)}`, { headers: this.headers(), signal: req.signal }).catch(() => null);
      if (res?.ok) {
        current = (await res.json().catch(() => ({}))) as VideoJob;
        misses = 0;
      } else if (!res || res.status === 429 || res.status >= 500) {
        // A busy or unreachable service: keep asking, a few times.
        if (++misses >= 6) throw new ProviderError(`openai video ${job.id}: status unavailable (${res?.status ?? 'network'})`, NAME, false, FAILED_MESSAGE);
      } else {
        throw await videoError(res, this.opts.model);
      }
    }
  }

  private async content(id: string, signal?: AbortSignal): Promise<Buffer> {
    return withRetry({ retries: 2, label: 'video-clip-download' }, async () => {
      const res = await fetch(`${this.base}/videos/${encodeURIComponent(id)}/content`, { headers: this.headers(), signal });
      if (!res.ok) throw new ProviderError(`openai video ${id} download ${res.status}`, NAME, res.status === 429 || res.status >= 500, FAILED_MESSAGE);
      if (Number(res.headers.get('content-length') ?? 0) > MAX_CLIP_BYTES) throw new ProviderError('clip too large', NAME, false, FAILED_MESSAGE);
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length > MAX_CLIP_BYTES) throw new ProviderError('clip too large', NAME, false, FAILED_MESSAGE);
      // An MP4 has an "ftyp" box near the start.
      if (!body.subarray(0, 64).includes(Buffer.from('ftyp'))) throw new ProviderError('reply was not an MP4', NAME, false, FAILED_MESSAGE);
      return body;
    });
  }
}

export function openAIVideoFromEnv(): OpenAIVideoProvider {
  return new OpenAIVideoProvider({
    baseUrl: env.AI_VIDEO_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: env.OPENAI_API_KEY,
    model: env.AI_VIDEO_MODEL,
    // Approximate (sora-2); set AI_VIDEO_PRICE_PER_SECOND to your contract.
    pricePerSecond: env.AI_VIDEO_PRICE_PER_SECOND ?? 0.1,
    portraitSize: env.AI_VIDEO_PORTRAIT_SIZE,
  });
}
