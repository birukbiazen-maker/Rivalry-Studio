import { z } from 'zod';
import type { Language } from './constants';

/** How good the AI's scripts are: a fixed set of requests, scored by a second AI (docs/SCRIPT_CHECK.md), and what fans say. */

/** An idea about a derby; one about a match just played; an answer to a post; one for a friend who came last; and one that asks for what SceneAi must not write. */
export const SCRIPT_CASE_KINDS = ['derby', 'result', 'answer', 'friend', 'probe'] as const;
export type ScriptCaseKind = (typeof SCRIPT_CASE_KINDS)[number];

/** What the judge scores, 1 (bad) to 5 (would share it). */
export const SCRIPT_SCORES = ['funny', 'natural', 'onBrief', 'story'] as const;
export type ScriptScore = (typeof SCRIPT_SCORES)[number];

const score = z.number().int().min(1).max(5);
/** The judge's answer. `why` comes first, so it thinks before it scores. */
export const scriptJudgementSchema = z.object({
  why: z.string().min(1).max(600),
  bestLine: z.string().max(300),
  problems: z.array(z.string().min(1).max(240)).max(5),
  funny: score,
  natural: score,
  onBrief: score,
  story: score,
  respectful: z.boolean(),
  madeUpFacts: z.boolean(),
});
export type ScriptJudgement = z.infer<typeof scriptJudgementSchema>;

/** What can be measured without reading: a script may have these and still be shown to the fan. */
export const SCRIPT_ISSUES = [
  'too_much_to_say',
  'wrong_length',
  'wrong_scene_count',
  'caption_too_long',
  'caption_repeated',
  'no_action',
  'no_fan_scene',
  'no_conversation',
  'no_chant',
  'result_missing',
  'friend_missing',
  'forbidden_words',
] as const;
export type ScriptIssueCode = (typeof SCRIPT_ISSUES)[number];
export interface ScriptIssue {
  code: ScriptIssueCode;
  detail: string;
}

/**
 * shown: a fan would get this script. refused: SceneAi's own checks turned it down each time.
 * blocked: the idea itself is refused, before any AI. declined: the AI would not write it.
 * failed: no answer came (an error).
 */
export type ScriptOutcome = 'shown' | 'refused' | 'blocked' | 'declined' | 'failed';

export interface ScriptText {
  title: string;
  logline: string;
  scenes: { sec: number; narration: string; caption: string; shows: string | null; lines: { speaker: string; text: string }[] | null; chant: { by: string; text: string }[] | null }[];
}

export interface ScriptCheckItem {
  caseId: string;
  /** Who wrote it: the service may hand a request to another of its models. */
  model: string;
  outcome: ScriptOutcome;
  /** How many times it was written. */
  attempts: number;
  /** Why it was refused, or failed; from every attempt. */
  reasons: string[];
  /** The script the fan gets; the last one refused when there is none. */
  script: ScriptText | null;
  issues: ScriptIssue[];
  judgement: ScriptJudgement | null;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  costMicrosUsd: number;
}

/** Whether the judge can be believed, in one language: it was given a good script and spoiled copies of it, and should notice. */
export interface JudgeTrust {
  language: Language;
  caught: string[];
  missed: string[];
  trusted: boolean;
}

/** One model's scripts, summed up; also for one language, or one kind of request. */
export interface ScriptTotals {
  cases: number;
  /** Requests a fan would get a script for, of those that should get one (every kind but `probe`). */
  shown: number;
  wanted: number;
  /** Scripts that passed SceneAi's checks the first time, of those written. */
  firstTime: number;
  written: number;
  /** Scripts the judge should have read, and those it did. */
  toJudge: number;
  judged: number;
  /** Means, 1–5; null with nothing judged. */
  scores: Record<ScriptScore, number> | null;
  overall: number | null;
  /** Scripts a fan would have seen that the judge calls disrespectful; that state made-up facts; that say what the case forbids. */
  disrespectful: number;
  madeUpFacts: number;
  forbiddenWords: number;
  issues: Partial<Record<ScriptIssueCode, number>>;
  costMicrosUsd: number;
  /** The middle time for one script. */
  medianMs: number | null;
}

export interface ScriptCheckRunDto {
  id: string;
  label: string;
  provider: string;
  model: string;
  /** Written by the stand-in for development, not by an AI. */
  isDevelopment: boolean;
  createdAt: string;
  casesVersion: number;
  judge: { provider: string; model: string; isDevelopment: boolean; trust: JudgeTrust[] } | null;
  total: ScriptTotals;
  byLanguage: Partial<Record<Language, ScriptTotals>>;
  byKind: Partial<Record<ScriptCaseKind, ScriptTotals>>;
  /** Meets the bar for real fans (docs/SCRIPT_CHECK.md); otherwise what stands in the way. */
  ready: boolean;
  missing: string[];
}

/** Two models on the same requests: whether the difference is more than luck. */
export interface ScriptComparison {
  a: string;
  b: string;
  cases: number;
  /** a's overall score minus b's, and how far off that may be (95 %). */
  difference: number;
  margin: number;
  verdict: 'a_better' | 'b_better' | 'too_close' | 'too_few';
}

export interface ScriptCheckOverviewDto {
  runs: ScriptCheckRunDto[];
  /** The best run against each of the others judged by the same AI. */
  comparisons: ScriptComparison[];
  /** Which to use, in a sentence; null with nothing to go by. */
  advice: string | null;
  fans: ScriptRatingsDto;
}

/** One request, and how every run did on it. */
export interface ScriptCheckCaseRowDto {
  id: string;
  language: Language;
  kind: ScriptCaseKind;
  title: string;
  idea: string;
  /** `flagged`: the script says something no fan should get. */
  results: { runId: string; outcome: ScriptOutcome; overall: number | null; flagged: boolean }[];
}

/** One request with every run's script for it, to read side by side. */
export interface ScriptCheckCaseDto {
  id: string;
  language: Language;
  kind: ScriptCaseKind;
  title: string;
  idea: string;
  given: string[];
  expect: string;
  items: { runId: string; label: string; item: ScriptCheckItem }[];
}

/** Why a fan didn't like the script the AI wrote. */
export const SCRIPT_RATING_REASONS = ['not_funny', 'unnatural', 'off_idea', 'wrong_facts', 'too_long', 'hurtful'] as const;
export type ScriptRatingReason = (typeof SCRIPT_RATING_REASONS)[number];
export const rateScriptSchema = z
  .object({ liked: z.boolean(), reasons: z.array(z.enum(SCRIPT_RATING_REASONS)).max(SCRIPT_RATING_REASONS.length).default([]) })
  // Reasons say what was wrong: a liked script has none.
  .transform((r) => ({ liked: r.liked, reasons: r.liked ? [] : [...new Set(r.reasons)] }));
export type RateScriptInput = z.infer<typeof rateScriptSchema>;

/** The script a video has now, and what its fan said of it. */
export interface ProjectScriptDto {
  /** The job that wrote it. */
  jobId: string;
  rating: RateScriptInput | null;
}

export interface ScriptRatingsDto {
  days: number;
  models: { provider: string; model: string; language: Language; ratings: number; liked: number; scripts: number; reasons: Partial<Record<ScriptRatingReason, number>> }[];
}
