import sharp from 'sharp';
import { env } from '../../../config/env';
import { Semaphore, withTimeout } from '../resilience';
import { type ImageProvider, type ImageRequest, type ImageResult, ProviderError } from '../types';

const STYLE_HINT: Record<string, string> = {
  poster: 'bold flat vector sports poster, strong geometric shapes',
  comic: 'comic book panel, halftone dots, thick ink outlines',
  neon: 'night stadium, floodlight glow, neon accents',
  retro: 'retro 1970s football terrace print, muted cream paper',
  minimal: 'clean minimal flat illustration, lots of negative space',
};

/** Shown to fans (translated in the web app) when the image service isn't usable as configured. */
const NOT_SET_UP_MESSAGE = 'Image generation is not set up correctly yet. Please try again later.';
const UNUSABLE_MESSAGE = 'The image service returned something we could not use.';

/** A picture a service links to instead of returning inline: at most this big. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** Which settings to point people at when the service refuses. */
export interface ImageSetup {
  name: string;
  keyVar: string;
  modelVar: string;
  /** Extra hint for a 403 (access to the model). */
  forbiddenHint: string;
}

export const OPENAI_SETUP: ImageSetup = {
  name: 'openai-images',
  keyVar: 'OPENAI_API_KEY',
  modelVar: 'OPENAI_IMAGE_MODEL',
  forbiddenHint: 'verify the organisation (platform.openai.com → Settings → Organization) and check the project\'s allowed models',
};

export const COMPATIBLE_SETUP: ImageSetup = {
  name: 'openai-compatible-images',
  keyVar: 'AI_IMAGE_API_KEY',
  modelVar: 'AI_IMAGE_MODEL',
  forbiddenHint: 'check that this key may use this model at AI_IMAGE_BASE_URL',
};

/**
 * Turns an error response into a ProviderError whose log message carries the
 * service's own explanation (and, for setup problems, what to check), while
 * fans see a short, safe message.
 */
export async function imageError(res: Response, model: string, setup: ImageSetup = OPENAI_SETUP): Promise<ProviderError> {
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: string | null; message?: string } | string; message?: string };
  const error = typeof body.error === 'string' ? { message: body.error } : body.error;
  const detail = (error?.message ?? body.message)?.slice(0, 500) ?? '';
  const prefix = setup === OPENAI_SETUP ? 'openai' : 'image service';
  const log = (hint: string) => `${prefix} ${res.status}: ${detail || '(no message)'}${hint ? ` — ${hint}` : ''}`;
  switch (true) {
    case res.status === 429 || res.status >= 500:
      return new ProviderError(log(''), setup.name, true);
    case res.status === 400: {
      const blocked = error?.code === 'moderation_blocked' || /safety|nsfw|content policy/i.test(detail);
      return new ProviderError(log(''), setup.name, false, blocked ? 'That image idea was declined by the image model. Try a different description.' : 'The image service rejected this request.');
    }
    case res.status === 401:
      return new ProviderError(log(`check ${setup.keyVar}`), setup.name, false, NOT_SET_UP_MESSAGE);
    case res.status === 403:
      return new ProviderError(log(`the key may not have access to "${model}": ${setup.forbiddenHint}`), setup.name, false, NOT_SET_UP_MESSAGE);
    case res.status === 404:
      return new ProviderError(log(setup === OPENAI_SETUP ? `model "${model}" not found: check ${setup.modelVar}` : `model "${model}" or the address not found: check ${setup.modelVar} and AI_IMAGE_BASE_URL`), setup.name, false, NOT_SET_UP_MESSAGE);
    default:
      return new ProviderError(log(''), setup.name, false);
  }
}

export interface OpenAIImageOptions {
  setup: ImageSetup;
  /** Ends in /v1 (or wherever /images/generations lives). */
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** USD per picture, for cost accounting. */
  pricePerImage: number;
  /** Sent as response_format when set (e.g. b64_json); OpenAI's gpt-image models need none. */
  responseFormat?: string;
}

/**
 * Images API adapter (POST {baseUrl}/images/generations) for OpenAI and any
 * service with the same API. Prompts are wrapped with guardrails that forbid
 * logos, real people and text. The picture may come back inline (b64_json) or
 * as a link; either way it is cropped to the target frame.
 * Status: implemented and tested against a stub; not exercised against a live service here.
 */
export class OpenAIImageProvider implements ImageProvider {
  readonly info: ImageProvider['info'];
  private readonly gate = new Semaphore(4);

  constructor(private readonly opts: OpenAIImageOptions) {
    this.info = { name: opts.setup.name, model: opts.model, isDevelopment: false };
  }

  async generate(req: ImageRequest): Promise<ImageResult> {
    const size = req.width > req.height ? '1536x1024' : req.height > req.width ? '1024x1536' : '1024x1024';
    const prompt = [
      `Original illustration for a football fan comedy app: ${req.prompt}.`,
      `Style: ${STYLE_HINT[req.style] ?? STYLE_HINT.poster}.`,
      `Colour palette built around ${req.palette.primary} and ${req.palette.secondary}.`,
      'Strict rules: no real people or recognisable likenesses, no club crests or logos, no brand marks, no written text or letters, no violence, family friendly.',
    ].join(' ');
    const { setup } = this.opts;
    return this.gate.run(() =>
      withTimeout(120_000, async (signal) => {
        const res = await fetch(`${this.opts.baseUrl.replace(/\/+$/, '')}/images/generations`, {
          method: 'POST',
          signal,
          headers: { ...(this.opts.apiKey ? { Authorization: `Bearer ${this.opts.apiKey}` } : {}), 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: this.opts.model, prompt, size, n: 1, ...(this.opts.responseFormat ? { response_format: this.opts.responseFormat } : {}) }),
        });
        if (!res.ok) throw await imageError(res, this.opts.model, setup);
        const json = (await res.json().catch(() => ({}))) as { data?: { b64_json?: string; url?: string }[] };
        const first = json.data?.[0];
        let bytes: Buffer;
        if (first?.b64_json) bytes = Buffer.from(first.b64_json, 'base64');
        else if (first?.url) bytes = await download(first.url, signal, setup.name);
        else throw new ProviderError('no image returned', setup.name, true);
        const png = await sharp(bytes)
          .resize(req.width, req.height, { fit: 'cover' })
          .png()
          .toBuffer()
          .catch(() => {
            throw new ProviderError('reply was not an image', setup.name, true);
          });
        const costMicrosUsd = Math.round(this.opts.pricePerImage * 1_000_000);
        return { png, width: req.width, height: req.height, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd } };
      }, req.signal),
    );
  }
}

/** Fetches a picture the service linked to (https or data: only, size-capped). */
async function download(url: string, signal: AbortSignal, name: string): Promise<Buffer> {
  if (url.startsWith('data:image/')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  if (!/^https:\/\//i.test(url) && !(env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(url))) {
    throw new ProviderError(`image link is not https: ${url.slice(0, 60)}`, name, false, UNUSABLE_MESSAGE);
  }
  const res = await fetch(url, { signal });
  if (!res.ok) throw new ProviderError(`image download ${res.status}`, name, res.status >= 500 || res.status === 429);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_IMAGE_BYTES) throw new ProviderError('image too large', name, false, UNUSABLE_MESSAGE);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_IMAGE_BYTES) throw new ProviderError('image too large', name, false, UNUSABLE_MESSAGE);
  return body;
}

/** The image provider from settings: OpenAI, or any service with OpenAI's Images API. */
export function openAIImageFromEnv(): OpenAIImageProvider {
  if (env.AI_IMAGE_PROVIDER === 'openai-compatible') {
    return new OpenAIImageProvider({
      setup: COMPATIBLE_SETUP,
      baseUrl: env.AI_IMAGE_BASE_URL!,
      apiKey: env.AI_IMAGE_API_KEY,
      model: env.AI_IMAGE_MODEL!,
      pricePerImage: env.AI_IMAGE_PRICE_PER_IMAGE ?? 0,
      responseFormat: env.AI_IMAGE_RESPONSE_FORMAT,
    });
  }
  return new OpenAIImageProvider({
    setup: OPENAI_SETUP,
    baseUrl: env.AI_IMAGE_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: env.OPENAI_API_KEY,
    model: env.AI_IMAGE_MODEL ?? env.OPENAI_IMAGE_MODEL,
    // Approximate; set AI_IMAGE_PRICE_PER_IMAGE to your contract.
    pricePerImage: env.AI_IMAGE_PRICE_PER_IMAGE ?? 0.04,
    responseFormat: env.AI_IMAGE_RESPONSE_FORMAT,
  });
}
