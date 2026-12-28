import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { env } from '../../../config/env';
import { metrics } from '../../../common/observability';
import { Semaphore, withTimeout } from '../resilience';
import { ProviderError, type ProviderInfo, type StructuredRequest, type StructuredResult, type TextProvider } from '../types';

/** USD per million tokens, by model. Used for cost accounting only. */
const PRICING: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-fable-5-2': { input: 8, output: 40 },
};

const DEFAULT_MODEL = 'claude-opus-5-5';

/** Each picture with its label in front, so the reply can say which one it means. */
const pictures = (req: StructuredRequest<unknown>): Anthropic.Beta.BetaContentBlockParam[] =>
  (req.images ?? []).flatMap((i): Anthropic.Beta.BetaContentBlockParam[] => [
    { type: 'text', text: i.label },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: i.jpeg.toString('base64') } },
  ]);

/**
 * Claude via the official SDK with structured outputs (schema-validated by the
 * SDK) and server-side refusal fallbacks enabled.
 * Status: implemented; requires ANTHROPIC_API_KEY — not exercised in CI.
 */
export class AnthropicTextProvider implements TextProvider {
  readonly info: ProviderInfo;
  constructor(private readonly opts: { model?: string; price?: { input: number; output: number }; sees?: boolean } = {}) {
    this.info = { name: 'anthropic', model: opts.model ?? DEFAULT_MODEL, isDevelopment: false };
    this.sees = opts.sees ?? false;
  }
  readonly sees: boolean;
  private readonly client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2 });
  private readonly gate = new Semaphore(8);

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    return this.gate.run(() =>
      withTimeout(
        req.timeoutMs ?? 90_000,
        async (signal) => {
          try {
            const response = await this.client.beta.messages.parse(
              {
                model: this.info.model,
                max_tokens: req.maxTokens ?? 8000,
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
                messages: [{ role: 'user', content: [...pictures(req), { type: 'text', text: req.prompt }] }],
                output_config: { effort: req.effort ?? 'medium', format: betaZodOutputFormat(req.schema) },
              },
              { signal },
            );
            metrics.inc('ai_text_requests_total', { provider: 'anthropic', task: req.task, stop: String(response.stop_reason) });
            if (response.stop_reason === 'refusal') {
              throw new ProviderError('model declined', 'anthropic', false, 'The AI declined this request. Try rephrasing it with a lighter touch.');
            }
            if (response.stop_reason === 'max_tokens') {
              throw new ProviderError('output truncated', 'anthropic', true, 'The AI ran out of room. Please try again.');
            }
            const parsed = response.parsed_output;
            if (!parsed) throw new ProviderError('no parsed output', 'anthropic', true);
            const price = this.opts.price ?? PRICING[response.model] ?? PRICING[this.info.model] ?? { input: 0, output: 0 };
            const inputTokens = (response.usage.input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
            const outputTokens = response.usage.output_tokens ?? 0;
            return {
              data: parsed as T,
              info: { ...this.info, model: response.model },
              usage: { inputTokens, outputTokens, costMicrosUsd: Math.round(inputTokens * price.input + outputTokens * price.output) },
            };
          } catch (err) {
            if (err instanceof ProviderError) throw err;
            if (err instanceof Anthropic.RateLimitError) throw new ProviderError('rate limited', 'anthropic', true, 'The AI is busy right now. Please try again in a minute.');
            if (err instanceof Anthropic.AuthenticationError) throw new ProviderError('auth failed', 'anthropic', false, 'The AI service is not configured correctly.');
            if (err instanceof Anthropic.BadRequestError) throw new ProviderError(`bad request: ${err.message}`, 'anthropic', false);
            if (err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
              throw new ProviderError(`upstream: ${(err as Error).message}`, 'anthropic', true);
            }
            if (err instanceof Anthropic.APIError) throw new ProviderError(`api error ${err.status}`, 'anthropic', (err.status ?? 500) >= 500);
            throw err;
          }
        },
        req.signal,
      ),
    );
  }
}
