import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { env } from '../../config/env';
import { moderationBlocked } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { TEXT_PROVIDER, type TextProvider } from '../ai/types';
import { type ModerationCategory, runRules } from './rules';

export type Surface = 'profile' | 'post' | 'comment' | 'generation_input' | 'generation_output' | 'community';

export interface ModerationResult {
  action: 'allow' | 'review' | 'block';
  categories: ModerationCategory[];
  reason: string | null;
  layer: 'rules' | 'model' | 'none';
}

const classifierSchema = z.object({
  verdict: z.enum(['allow', 'review', 'block']),
  categories: z.array(z.enum(['threat', 'hate', 'doxxing', 'sexual', 'harassment', 'allegation', 'spam'])),
  rationale: z.string().max(300),
});

const CLASSIFIER_SYSTEM = `You moderate a football fan comedy platform used mostly in Ethiopia. Texts can be in Amharic, English, Afaan Oromo, Arabic, French or Spanish, also mixed.
ALLOW: playful banter and insults about clubs, results, tactics, trophies, kits and fan suffering; exaggeration and obvious fiction.
BLOCK: threats or incitement to violence; hate or slurs about ethnicity, religion, nationality, gender, sexuality or disability (including Ethiopian ethnic slurs); sharing private info (phones, addresses); sexual content; content presenting fabricated crimes or scandals about real, named people as fact.
REVIEW: borderline harassment of a specific private individual or ambiguous cases.
Judge the text's meaning in the language it is written in. Be concise.`;

@Injectable()
export class ModerationService {
  constructor(@Inject(TEXT_PROVIDER) private readonly text: TextProvider) {}

  async check(text: string, opts: { surface: Surface }): Promise<ModerationResult> {
    if (!text.trim()) return { action: 'allow', categories: [], reason: null, layer: 'none' };
    const hits = runRules(text);
    const block = hits.find((h) => h.severity === 'block');
    if (block) {
      metrics.inc('moderation_decisions_total', { action: 'block', layer: 'rules', surface: opts.surface });
      return { action: 'block', categories: hits.map((h) => h.category), reason: block.reason, layer: 'rules' };
    }
    if (env.AI_MODERATION_PROVIDER !== 'rules') {
      try {
        const res = await this.text.generate({
          task: 'moderation',
          system: CLASSIFIER_SYSTEM,
          prompt: `Surface: ${opts.surface}\nText:\n"""${text.slice(0, 4000)}"""`,
          schema: classifierSchema,
          input: { text },
          maxTokens: 1500,
          effort: 'low',
          timeoutMs: 20_000,
        });
        metrics.inc('moderation_decisions_total', { action: res.data.verdict, layer: 'model', surface: opts.surface });
        if (res.data.verdict !== 'allow') {
          return { action: res.data.verdict, categories: res.data.categories, reason: res.data.rationale, layer: 'model' };
        }
      } catch (err) {
        // Fail open to the rules layer, but flag for human review.
        logger.warn({ err }, 'moderation classifier unavailable');
        return { action: hits.length ? 'review' : 'allow', categories: hits.map((h) => h.category), reason: hits[0]?.reason ?? null, layer: 'rules' };
      }
    }
    const review = hits.find((h) => h.severity === 'review');
    metrics.inc('moderation_decisions_total', { action: review ? 'review' : 'allow', layer: 'rules', surface: opts.surface });
    return review
      ? { action: 'review', categories: hits.map((h) => h.category), reason: review.reason, layer: 'rules' }
      : { action: 'allow', categories: [], reason: null, layer: 'rules' };
  }

  /** Throws a user-facing error if the text must be blocked. Returns the result otherwise. */
  async assertAllowed(text: string, opts: { surface: Surface }): Promise<ModerationResult> {
    const result = await this.check(text, opts);
    if (result.action === 'block') throw moderationBlocked(result.reason ?? 'community rules');
    return result;
  }
}
