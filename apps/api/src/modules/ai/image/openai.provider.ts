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

/** Approximate per-image cost (USD micros) for accounting; tune to your contract. */
const COST_MICROS = 40_000;

/**
 * OpenAI Images API adapter (REST). Prompts are wrapped with guardrails that
 * forbid logos, real people and text. Output is cropped to the target frame.
 * Status: implemented; requires OPENAI_API_KEY — not exercised in CI.
 */
/**
 * Turns an OpenAI error response into a ProviderError whose log message carries
 * OpenAI's own explanation (and, for setup problems, what to check), while fans
 * see a short, safe message.
 */
export async function imageError(res: Response, model: string): Promise<ProviderError> {
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: string | null; message?: string } };
  const detail = body.error?.message?.slice(0, 500) ?? '';
  const log = (hint: string) => `openai ${res.status}: ${detail || '(no message)'}${hint ? ` — ${hint}` : ''}`;
  const setup = 'Image generation is not set up correctly yet. Please try again later.';
  switch (true) {
    case res.status === 429 || res.status >= 500:
      return new ProviderError(log(''), 'openai-images', true);
    case res.status === 400: {
      const blocked = body.error?.code === 'moderation_blocked' || /safety/i.test(detail);
      return new ProviderError(log(''), 'openai-images', false, blocked ? 'That image idea was declined by the image model. Try a different description.' : 'The image service rejected this request.');
    }
    case res.status === 401:
      return new ProviderError(log('check OPENAI_API_KEY'), 'openai-images', false, setup);
    case res.status === 403:
      return new ProviderError(log(`the key's organisation or project may not have access to "${model}": verify the organisation (platform.openai.com → Settings → Organization) and check the project's allowed models`), 'openai-images', false, setup);
    case res.status === 404:
      return new ProviderError(log(`model "${model}" not found: check OPENAI_IMAGE_MODEL`), 'openai-images', false, setup);
    default:
      return new ProviderError(log(''), 'openai-images', false);
  }
}

export class OpenAIImageProvider implements ImageProvider {
  readonly info = { name: 'openai-images', model: env.OPENAI_IMAGE_MODEL, isDevelopment: false };
  private readonly gate = new Semaphore(4);

  async generate(req: ImageRequest): Promise<ImageResult> {
    const size = req.width > req.height ? '1536x1024' : req.height > req.width ? '1024x1536' : '1024x1024';
    const prompt = [
      `Original illustration for a football fan comedy app: ${req.prompt}.`,
      `Style: ${STYLE_HINT[req.style] ?? STYLE_HINT.poster}.`,
      `Colour palette built around ${req.palette.primary} and ${req.palette.secondary}.`,
      'Strict rules: no real people or recognisable likenesses, no club crests or logos, no brand marks, no written text or letters, no violence, family friendly.',
    ].join(' ');
    return this.gate.run(() =>
      withTimeout(120_000, async (signal) => {
        const res = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          signal,
          headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: this.info.model, prompt, size, n: 1 }),
        });
        if (!res.ok) throw await imageError(res, this.info.model);
        const json = (await res.json()) as { data?: { b64_json?: string }[] };
        const b64 = json.data?.[0]?.b64_json;
        if (!b64) throw new ProviderError('no image returned', 'openai-images', true);
        const png = await sharp(Buffer.from(b64, 'base64')).resize(req.width, req.height, { fit: 'cover' }).png().toBuffer();
        return { png, width: req.width, height: req.height, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: COST_MICROS } };
      }, req.signal),
    );
  }
}
