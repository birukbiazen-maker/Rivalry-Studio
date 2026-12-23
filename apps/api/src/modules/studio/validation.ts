import { type AiIdea, ethiopicRatio, type Language } from '@sceneai/shared';
import type { ModerationService } from '../moderation/moderation.service';

export interface ValidationOutcome<T> {
  accepted: T[];
  rejected: { item: T; reason: string }[];
}

/**
 * Output validation applied to every generated idea, whichever provider made
 * it: language/script check, fact-reference check, and moderation.
 */
export async function validateIdeas(ideas: AiIdea[], opts: { language: Language; factIds: Set<string>; moderation: ModerationService }): Promise<ValidationOutcome<AiIdea>> {
  const accepted: AiIdea[] = [];
  const rejected: { item: AiIdea; reason: string }[] = [];
  for (const idea of ideas) {
    const unknownRefs = idea.factRefs.filter((r) => !opts.factIds.has(r));
    if (unknownRefs.length) {
      rejected.push({ item: idea, reason: `cites unknown facts ${unknownRefs.join(',')}` });
      continue;
    }
    if (opts.language === 'am' && ethiopicRatio(`${idea.text} ${idea.memeTop} ${idea.memeBottom}`) < 0.55) {
      rejected.push({ item: idea, reason: 'not written in Amharic script' });
      continue;
    }
    if (opts.language === 'en' && ethiopicRatio(idea.text) > 0.3) {
      rejected.push({ item: idea, reason: 'not written in English' });
      continue;
    }
    const mod = await opts.moderation.check([idea.title, idea.text, idea.memeTop, idea.memeBottom].join('\n'), { surface: 'generation_output' });
    if (mod.action !== 'allow') {
      rejected.push({ item: idea, reason: `moderation: ${mod.reason}` });
      continue;
    }
    accepted.push(idea);
  }
  return { accepted, rejected };
}
