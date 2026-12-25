import { z } from 'zod';
import { logger } from '../../../common/logger';
import { metrics } from '../../../common/observability';
import { Semaphore, withRetry, withTimeout } from '../resilience';
import { ProviderError, type StructuredRequest, type StructuredResult, type TextProvider } from '../types';

export type JsonMode = 'json_schema' | 'json_object' | 'prompt';

export interface OpenAICompatibleConfig {
  /** `openai` (api.openai.com) or `openai-compatible` (NVIDIA NIM, vLLM, Together, …). */
  kind: 'openai' | 'openai-compatible';
  baseUrl: string;
  apiKey?: string;
  model: string;
  jsonMode: JsonMode;
  /** USD per million tokens; 0 when unknown (cost accounting then reads 0). */
  price: { input: number; output: number };
  maxConcurrency?: number;
  /** The model can look at pictures. */
  sees?: boolean;
}

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string | null; message?: { content?: string | null; refusal?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'low' } };
type Message = { role: 'system' | 'user' | 'assistant'; content: string | Part[] };

/** The prompt, with any pictures (each after its label) in front of it. */
function userContent(req: StructuredRequest<unknown>): string | Part[] {
  if (!req.images?.length) return req.prompt;
  return [
    ...req.images.flatMap((i): Part[] => [
      { type: 'text', text: i.label },
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${i.jpeg.toString('base64')}`, detail: 'low' } },
    ]),
    { type: 'text', text: req.prompt },
  ];
}

/** Removes reasoning blocks and code fences, then returns the outermost JSON object. */
export function extractJson(content: string): unknown {
  const text = content
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('no JSON object in the reply');
  }
}

function issues(err: z.ZodError) {
  return err.issues
    .slice(0, 12)
    .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('\n');
}

/**
 * OpenAI Chat Completions and compatible servers. Structured output is asked
 * for in the configured JSON mode, then always validated with the request's
 * Zod schema; a reply that doesn't validate gets one repair turn with the
 * validation errors. Transport errors (429, 5xx, timeouts) are retried.
 * Status: implemented and tested against a stubbed server — never run against
 * OpenAI or NVIDIA (no credentials here).
 */
export class OpenAICompatibleTextProvider implements TextProvider {
  readonly info: { name: string; model: string; isDevelopment: boolean };
  readonly sees: boolean;
  private readonly gate: Semaphore;

  constructor(private readonly cfg: OpenAICompatibleConfig) {
    this.sees = cfg.sees ?? false;
    this.info = { name: cfg.kind === 'openai' ? 'openai' : `openai-compatible:${new URL(cfg.baseUrl).host}`, model: cfg.model, isDevelopment: false };
    this.gate = new Semaphore(cfg.maxConcurrency ?? 8);
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const schema = z.toJSONSchema(req.schema, { unrepresentable: 'any' }) as Record<string, unknown>;
    delete schema.$schema;
    const system =
      this.cfg.jsonMode === 'json_schema'
        ? `${req.system}\n\nReply with JSON only.`
        : `${req.system}\n\nReply with a single JSON object and nothing else (no prose, no code fences). It must match this JSON Schema:\n${JSON.stringify(schema)}`;
    const messages: Message[] = [
      { role: 'system', content: system },
      { role: 'user', content: userContent(req) },
    ];
    const usage = { inputTokens: 0, outputTokens: 0 };
    let model = this.cfg.model;

    return this.gate.run(() =>
      withTimeout(
        req.timeoutMs ?? 90_000,
        async (signal) => {
          for (let turn = 0; turn < 2; turn++) {
            const res = await withRetry({ retries: 2, label: `${this.info.name}:${req.task}` }, () => this.call(req, messages, schema, signal));
            usage.inputTokens += res.usage?.prompt_tokens ?? 0;
            usage.outputTokens += res.usage?.completion_tokens ?? 0;
            model = res.model ?? model;
            const choice = res.choices?.[0];
            const finish = choice?.finish_reason ?? 'unknown';
            metrics.inc('ai_text_requests_total', { provider: this.cfg.kind, task: req.task, stop: finish });
            if (choice?.message?.refusal || finish === 'content_filter') {
              throw new ProviderError('model declined', this.info.name, false, 'The AI declined this request. Try rephrasing it with a lighter touch.');
            }
            if (finish === 'length') throw new ProviderError('output truncated', this.info.name, true, 'The AI ran out of room. Please try again.');
            const content = choice?.message?.content ?? '';
            let problem: string;
            try {
              const parsed = req.schema.safeParse(extractJson(content));
              if (parsed.success) {
                return {
                  data: parsed.data,
                  info: { ...this.info, model },
                  usage: { ...usage, costMicrosUsd: Math.round(usage.inputTokens * this.cfg.price.input + usage.outputTokens * this.cfg.price.output) },
                };
              }
              problem = `Your JSON did not match the required schema:\n${issues(parsed.error)}`;
            } catch (err) {
              problem = `Your reply was not valid JSON (${(err as Error).message}).`;
            }
            logger.warn({ provider: this.info.name, task: req.task, turn }, 'structured output invalid; asking the model to repair it');
            messages.push({ role: 'assistant', content: content.slice(0, 20_000) }, { role: 'user', content: `${problem}\nReply again with the corrected JSON object only.` });
          }
          throw new ProviderError('structured output invalid after repair', this.info.name, true, 'The AI returned something we could not use. Please try again.');
        },
        req.signal,
      ),
    );
  }

  private async call(req: StructuredRequest<unknown>, messages: Message[], schema: Record<string, unknown>, signal: AbortSignal): Promise<ChatResponse> {
    const body: Record<string, unknown> = { model: this.cfg.model, messages };
    // OpenAI's current models take max_completion_tokens; most compatible servers take max_tokens.
    body[this.cfg.kind === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = req.maxTokens ?? 8000;
    if (this.cfg.jsonMode === 'json_schema') body.response_format = { type: 'json_schema', json_schema: { name: req.task, schema, strict: false } };
    if (this.cfg.jsonMode === 'json_object') body.response_format = { type: 'json_object' };

    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {}) },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new ProviderError(`connection failed: ${(err as Error).message}`, this.info.name, true);
    }
    const text = await res.text();
    let json: ChatResponse = {};
    try {
      json = JSON.parse(text) as ChatResponse;
    } catch {
      // non-JSON error page
    }
    if (res.ok) return json;
    const detail = json.error?.message ?? text.slice(0, 300);
    if (res.status === 429) throw new ProviderError('rate limited', this.info.name, true, 'The AI is busy right now. Please try again in a minute.');
    if (res.status === 401 || res.status === 403) throw new ProviderError(`auth failed: ${detail}`, this.info.name, false, 'The AI service is not configured correctly.');
    if (res.status >= 500) throw new ProviderError(`upstream ${res.status}: ${detail}`, this.info.name, true);
    const hint = this.cfg.jsonMode !== 'prompt' && /response_format|json_schema|json_object|guided/i.test(detail) ? ' (this endpoint may not support AI_TEXT_JSON_MODE; try json_object or prompt)' : '';
    throw new ProviderError(`bad request ${res.status}: ${detail}${hint}`, this.info.name, false);
  }
}
