import { type AiIdea, ethiopicRatio, type Language, scoresIn } from '@sceneai/shared';
import type { ModerationService } from '../moderation/moderation.service';

export interface ValidationOutcome<T> {
  accepted: T[];
  rejected: { item: T; reason: string }[];
}

/** Scores a text about a real match names that come from neither the match's facts nor the fan's own words. */
export function inventedScores(text: string, facts: { text: string }[], brief: string | null): string[] {
  if (!facts.length) return [];
  const known = new Set(scoresIn([...facts.map((f) => f.text), brief ?? ''].join('\n')));
  return scoresIn(text).filter((s) => !known.has(s));
}

/**
 * Output validation applied to every generated idea, whichever provider made
 * it: language/script check, fact-reference and score checks, and moderation.
 */
export async function validateIdeas(ideas: AiIdea[], opts: { language: Language; facts: { id: string; text: string }[]; brief: string | null; moderation: ModerationService }): Promise<ValidationOutcome<AiIdea>> {
  const accepted: AiIdea[] = [];
  const rejected: { item: AiIdea; reason: string }[] = [];
  const factIds = new Set(opts.facts.map((f) => f.id));
  for (const idea of ideas) {
    const unknownRefs = idea.factRefs.filter((r) => !factIds.has(r));
    if (unknownRefs.length) {
      rejected.push({ item: idea, reason: `cites unknown facts ${unknownRefs.join(',')}` });
      continue;
    }
    const invented = inventedScores([idea.title, idea.text, idea.memeTop, idea.memeBottom].join('\n'), opts.facts, opts.brief);
    if (invented.length) {
      rejected.push({ item: idea, reason: `names a score nobody gave: ${invented.join(', ')}` });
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
