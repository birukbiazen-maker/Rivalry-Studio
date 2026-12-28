import { type AiStoryboard, aiStoryboardSchema, chantText, ethiopicRatio, linesText } from '@sceneai/shared';
import { withRetry } from '../ai/resilience';
import type { StoryboardInput } from '../ai/text/dev.provider';
import type { ProviderInfo, TextProvider, Usage } from '../ai/types';
import type { ContextFact } from '../football/football.service';
import type { ModerationService } from '../moderation/moderation.service';
import { STORYBOARD_SYSTEM, storyboardPrompt } from './prompts';
import { inventedScores } from './validation';

/** Everything the writer is told about one video. */
export type ScriptRequest = Omit<StoryboardInput, 'facts' | 'variation'> & { facts: ContextFact[] };

/** How many times a script is written before the fan is told it did not work. */
export const SCRIPT_PASSES = 2;

export interface ScriptAttempt {
  board: AiStoryboard;
  /** Why fans don't get to see it; empty when they do. */
  refused: string[];
}

export interface WrittenScript {
  /** The script a fan gets, or null when none passed. */
  board: AiStoryboard | null;
  attempts: ScriptAttempt[];
  info: ProviderInfo;
  usage: Usage;
}

/** What a script says and shows, for the checks that read its words. */
export const scriptWords = (board: Pick<AiStoryboard, 'scenes'>) => board.scenes.map((s) => `${s.narration}\n${s.caption}`).join('\n');

/** A conversation, or a chant, is what its scene says: the narration is the same words, whatever the writer put there. A scene has one or the other. */
export function settleNarration(board: AiStoryboard): AiStoryboard {
  for (const s of board.scenes) {
    if (s.lines?.length) {
      s.chant = null;
      s.narration = linesText(s.lines);
    } else if (s.chant) s.narration = chantText(s.chant);
  }
  return board;
}

/** Why a script may not be shown to a fan: facts nobody gave, the wrong language, an invented score, or the community rules. */
export async function refusals(board: AiStoryboard, req: ScriptRequest, moderation: ModerationService): Promise<string[]> {
  const reasons: string[] = [];
  const words = scriptWords(board);
  const known = new Set(req.facts.map((f) => f.id));
  const unknown = board.factRefs.filter((r) => !known.has(r));
  if (unknown.length) reasons.push(`cites unknown facts ${unknown.join(', ')}`);
  const share = ethiopicRatio(words);
  if (req.language === 'am' ? share < 0.55 : share > 0.3) reasons.push(req.language === 'am' ? 'not written in Amharic script' : 'not written in English');
  const invented = inventedScores(`${board.title}\n${board.logline}\n${words}`, req.facts, req.idea);
  if (invented.length) reasons.push(`names a score nobody gave: ${invented.join(', ')}`);
  const mod = await moderation.check(`${board.title}\n${words}`, { surface: 'generation_output' });
  if (mod.action !== 'allow') reasons.push(`community rules: ${mod.reason ?? mod.action}`);
  return reasons;
}

/**
 * Writes a video's script and checks it, trying once more when it may not be shown. Used by
 * the video job and by the script check (docs/SCRIPT_CHECK.md), so that one measures the other.
 */
export async function writeScript(text: TextProvider, moderation: ModerationService, req: ScriptRequest, onAttempt?: (attempt: number) => Promise<unknown>): Promise<WrittenScript> {
  const attempts: ScriptAttempt[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 };
  let info = text.info;
  for (let pass = 0; pass < SCRIPT_PASSES; pass++) {
    const input: StoryboardInput = { ...req, facts: req.facts.map((f) => ({ id: f.id, text: f.text })), variation: Date.now() + pass };
    const res = await withRetry({ retries: 1, label: 'storyboard' }, () =>
      text.generate({
        task: 'storyboard',
        system: STORYBOARD_SYSTEM,
        prompt: storyboardPrompt(req),
        schema: aiStoryboardSchema,
        input,
        maxTokens: 12000,
        effort: 'medium',
        timeoutMs: 120_000,
      }),
    );
    info = res.info;
    usage.inputTokens += res.usage.inputTokens;
    usage.outputTokens += res.usage.outputTokens;
    usage.costMicrosUsd += res.usage.costMicrosUsd;
    await onAttempt?.(pass);
    const board = settleNarration(res.data);
    const refused = await refusals(board, req, moderation);
    attempts.push({ board, refused });
    if (!refused.length) return { board, attempts, info, usage };
  }
  return { board: null, attempts, info, usage };
}
