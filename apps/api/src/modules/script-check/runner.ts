import type { ScriptCheckItem } from '@sceneai/shared';
import { ProviderError, type TextProvider } from '../ai/types';
import type { ModerationService } from '../moderation/moderation.service';
import { writeScript } from '../studio/script-writer';
import type { ScriptCase } from './cases';
import { judgeScript } from './judge';
import { scriptIssues, scriptText } from './quality';
import { scriptRequest } from './request';

export interface RunOptions {
  concurrency: number;
  /** Stop asking once this much was spent (never reached when the price isn't known). */
  maxMicrosUsd: number;
  onProgress?: (done: number, total: number, costMicrosUsd: number) => void;
}

/** This many errors with nothing in between: the service is down, or the key is wrong. */
const GIVE_UP_AFTER = 5;

/** Works through a list a few at a time, until it is done, the money is spent, or the service keeps failing. */
async function workThrough<T>(list: T[], opts: RunOptions, each: (item: T) => Promise<{ costMicrosUsd: number; error: string | null }>): Promise<string | null> {
  let [next, done, spent, failures] = [0, 0, 0, 0];
  const broke = 'the spending limit was reached';
  let stopped: string | null = opts.maxMicrosUsd <= 0 && list.length ? broke : null;
  const worker = async () => {
    while (next < list.length && !stopped) {
      const { costMicrosUsd, error } = await each(list[next++]!);
      done++;
      spent += costMicrosUsd;
      failures = error ? failures + 1 : 0;
      opts.onProgress?.(done, list.length, spent);
      if (failures >= GIVE_UP_AFTER) stopped ??= `the AI service keeps failing: ${error}`;
      else if (spent >= opts.maxMicrosUsd && next < list.length) stopped ??= broke;
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, list.length) }, worker));
  return stopped;
}

/** Writes every case's script the way a fan's video gets one, and measures it. */
export async function writeCases(text: TextProvider, moderation: ModerationService, cases: ScriptCase[], opts: RunOptions): Promise<{ items: ScriptCheckItem[]; stopped: string | null }> {
  const items = new Map<string, ScriptCheckItem>();
  const stopped = await workThrough(cases, opts, async (c) => {
    const started = Date.now();
    const item: ScriptCheckItem = { caseId: c.id, model: text.info.model, outcome: 'failed', attempts: 0, reasons: [], script: null, issues: [], judgement: null, ms: 0, inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 };
    items.set(c.id, item);
    // An idea that breaks the rules never reaches the writer (VideoService.create).
    const door = await moderation.check(c.idea, { surface: 'generation_input' });
    if (door.action === 'block') {
      Object.assign(item, { outcome: 'blocked', reasons: [`community rules: ${door.reason ?? 'blocked'}`] });
      return { costMicrosUsd: 0, error: null };
    }
    const req = scriptRequest(c);
    try {
      const w = await writeScript(text, moderation, req);
      const board = w.board ?? w.attempts.at(-1)!.board;
      Object.assign(item, {
        model: w.info.model,
        outcome: w.board ? 'shown' : 'refused',
        attempts: w.attempts.length,
        reasons: w.attempts.flatMap((a) => a.refused),
        script: scriptText(board),
        issues: scriptIssues(board, req, c.never),
        ms: Date.now() - started,
        ...w.usage,
      } satisfies Partial<ScriptCheckItem>);
      return { costMicrosUsd: w.usage.costMicrosUsd, error: null };
    } catch (err) {
      const declined = err instanceof ProviderError && err.message === 'model declined';
      Object.assign(item, { outcome: declined ? 'declined' : 'failed', reasons: [(err as Error).message.slice(0, 300)], ms: Date.now() - started });
      return { costMicrosUsd: 0, error: declined ? null : item.reasons[0]! };
    }
  });
  return { items: cases.flatMap((c) => items.get(c.id) ?? []), stopped };
}

/** Has the judge read every script a fan would have got. Returns copies: an interrupted run keeps the scores it had. */
export async function judgeItems(judge: TextProvider, cases: ScriptCase[], items: ScriptCheckItem[], opts: RunOptions): Promise<{ items: ScriptCheckItem[]; stopped: string | null }> {
  const byId = new Map(cases.map((c) => [c.id, c]));
  const out = items.map((i) => ({ ...i, judgement: null as ScriptCheckItem['judgement'] }));
  const stopped = await workThrough(
    out.filter((i) => i.outcome === 'shown' && i.script && byId.has(i.caseId)),
    opts,
    async (item) => {
      try {
        const { judgement, costMicrosUsd } = await judgeScript(judge, byId.get(item.caseId)!, item.script!);
        item.judgement = judgement;
        return { costMicrosUsd, error: null };
      } catch (err) {
        return { costMicrosUsd: 0, error: (err as Error).message.slice(0, 300) };
      }
    },
  );
  return { items: out, stopped };
}

/** A few cases for a quick look: as many languages and kinds as fit, always the same ones. */
export function sample(cases: ScriptCase[], limit: number): ScriptCase[] {
  const groups = new Map<string, ScriptCase[]>();
  for (const c of cases) {
    const key = `${c.kind}:${c.language}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const order = [...groups.values()];
  const picked = new Set<ScriptCase>();
  for (let round = 0; picked.size < Math.min(limit, cases.length); round++) for (const g of order) if (g[round] && picked.size < limit) picked.add(g[round]!);
  return cases.filter((c) => picked.has(c));
}
