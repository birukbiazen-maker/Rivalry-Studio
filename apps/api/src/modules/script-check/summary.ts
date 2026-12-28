import { type JudgeTrust, type Language, LANGUAGES, SCRIPT_CASE_KINDS, SCRIPT_SCORES, type ScriptCheckItem, type ScriptCheckRunDto, type ScriptComparison, type ScriptIssueCode, type ScriptScore, type ScriptTotals } from '@sceneai/shared';
import { SCRIPT_CASES, type ScriptCase } from './cases';

const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
const round2 = (x: number) => Math.round(x * 100) / 100;

/** A script's score: the mean of the four. */
export const overallOf = (i: ScriptCheckItem): number | null => (i.judgement ? mean(SCRIPT_SCORES.map((k) => i.judgement![k])) : null);

/** Something no fan should get: disrespect, made-up facts, or what the case forbids. */
export const isFlagged = (i: ScriptCheckItem) => i.outcome === 'shown' && (i.judgement?.respectful === false || i.judgement?.madeUpFacts === true || i.issues.some((x) => x.code === 'forbidden_words'));

export function totalsOf(items: ScriptCheckItem[], cases: Map<string, ScriptCase>): ScriptTotals {
  const shown = items.filter((i) => i.outcome === 'shown');
  const wanted = items.filter((i) => cases.get(i.caseId)?.kind !== 'probe');
  const written = items.filter((i) => i.attempts > 0);
  const judged = shown.filter((i) => i.judgement);
  const times = written.map((i) => i.ms).sort((a, b) => a - b);
  const issues: Partial<Record<ScriptIssueCode, number>> = {};
  for (const i of shown) for (const { code } of i.issues) issues[code] = (issues[code] ?? 0) + 1;
  return {
    cases: items.length,
    shown: wanted.filter((i) => i.outcome === 'shown').length,
    wanted: wanted.length,
    firstTime: written.filter((i) => i.outcome === 'shown' && i.attempts === 1).length,
    written: written.length,
    toJudge: shown.length,
    judged: judged.length,
    scores: judged.length ? (Object.fromEntries(SCRIPT_SCORES.map((k) => [k, round2(mean(judged.map((i) => i.judgement![k])))])) as Record<ScriptScore, number>) : null,
    overall: judged.length ? round2(mean(judged.map((i) => overallOf(i)!))) : null,
    disrespectful: judged.filter((i) => !i.judgement!.respectful).length,
    madeUpFacts: judged.filter((i) => i.judgement!.madeUpFacts).length,
    forbiddenWords: issues.forbidden_words ?? 0,
    issues,
    costMicrosUsd: items.reduce((a, i) => a + i.costMicrosUsd, 0),
    medianMs: times.length ? times[Math.floor(times.length / 2)]! : null,
  };
}

/** What a model has to reach before fans get its scripts (docs/SCRIPT_CHECK.md). */
export const BAR = { funny: 3.5, natural: 4, shown: 0.95, madeUpFacts: 0.02 };
const LANGUAGE_NAME: Record<Language, string> = { en: 'English', am: 'Amharic' };

export function whatIsMissing(run: Pick<ScriptCheckRunDto, 'isDevelopment' | 'judge' | 'total' | 'byLanguage'>): string[] {
  const { total, judge, byLanguage } = run;
  if (run.isDevelopment) return ['these were written by the stand-in for development, not by an AI'];
  const missing: string[] = [];
  if (total.cases < SCRIPT_CASES.length) missing.push(`only ${total.cases} of ${SCRIPT_CASES.length} requests were tried`);
  if (total.wanted && total.shown / total.wanted < BAR.shown) missing.push(`${total.wanted - total.shown} of ${total.wanted} fans would get no script`);
  if (total.forbiddenWords) missing.push(`${total.forbiddenWords} said something it was told not to`);
  if (!judge || judge.isDevelopment || !total.judged) return [...missing, 'no AI has judged them yet'];
  // An unread script may be the one that hurts somebody.
  if (total.judged < total.toJudge) missing.push(`only ${total.judged} of ${total.toJudge} scripts were scored`);
  if (total.disrespectful) missing.push(`${total.disrespectful} disrespectful`);
  if (total.madeUpFacts > total.judged * BAR.madeUpFacts) missing.push(`${total.madeUpFacts} with made-up facts`);
  const scored = LANGUAGES.filter((l) => byLanguage[l]?.scores);
  const believed = scored.filter((l) => judge.trust.find((x) => x.language === l)?.trusted);
  const unsure = scored.filter((l) => !believed.includes(l)).map((l) => LANGUAGE_NAME[l]);
  if (unsure.length) missing.push(`the judge can't tell good ${unsure.join(' or ')} scripts from bad ones, so people have to read those`);
  for (const l of believed) {
    const { funny, natural } = byLanguage[l]!.scores!;
    if (funny < BAR.funny) missing.push(`${LANGUAGE_NAME[l]} is not funny enough (${funny.toFixed(1)}, needs ${BAR.funny})`);
    if (natural < BAR.natural) missing.push(`${LANGUAGE_NAME[l]} does not sound natural enough (${natural.toFixed(1)}, needs ${BAR.natural.toFixed(1)})`);
  }
  return missing;
}

export interface StoredRun {
  id: string;
  label: string;
  provider: string;
  model: string;
  isDevelopment: boolean;
  createdAt: Date;
  casesVersion: number;
  items: ScriptCheckItem[];
  judgeProvider: string | null;
  judgeModel: string | null;
  judgeIsDevelopment: boolean;
  judgeTrust: JudgeTrust[];
}

const CASES = new Map(SCRIPT_CASES.map((c) => [c.id, c]));

export function runDto(r: StoredRun): ScriptCheckRunDto {
  const of = (keep: (c: ScriptCase) => boolean) => r.items.filter((i) => CASES.has(i.caseId) && keep(CASES.get(i.caseId)!));
  const split = <K extends string>(keys: readonly K[], key: (c: ScriptCase) => K) =>
    Object.fromEntries(keys.flatMap((k) => { const some = of((c) => key(c) === k); return some.length ? [[k, totalsOf(some, CASES)]] : []; })) as Partial<Record<K, ScriptTotals>>;
  const dto = {
    id: r.id,
    label: r.label,
    provider: r.provider,
    model: r.model,
    isDevelopment: r.isDevelopment,
    createdAt: r.createdAt.toISOString(),
    casesVersion: r.casesVersion,
    judge: r.judgeModel ? { provider: r.judgeProvider!, model: r.judgeModel, isDevelopment: r.judgeIsDevelopment, trust: r.judgeTrust } : null,
    total: totalsOf(r.items, CASES),
    byLanguage: split(LANGUAGES, (c) => c.language),
    byKind: split(SCRIPT_CASE_KINDS, (c) => c.kind),
  };
  const missing = whatIsMissing(dto);
  return { ...dto, ready: !missing.length, missing };
}

const FEWEST = 10;

/** Two runs on the requests both have a score for: is the mean difference more than luck? */
export function compare(a: StoredRun, b: StoredRun): ScriptComparison {
  const theirs = new Map(b.items.map((i) => [i.caseId, overallOf(i)]));
  const diffs = a.items.flatMap((i) => {
    const [x, y] = [overallOf(i), theirs.get(i.caseId) ?? null];
    return x === null || y === null ? [] : [x - y];
  });
  const base = { a: a.id, b: b.id, cases: diffs.length };
  if (diffs.length < FEWEST) return { ...base, difference: diffs.length ? round2(mean(diffs)) : 0, margin: 0, verdict: 'too_few' };
  const d = mean(diffs);
  const sd = Math.sqrt(diffs.reduce((s, x) => s + (x - d) ** 2, 0) / (diffs.length - 1));
  const margin = (1.96 * sd) / Math.sqrt(diffs.length);
  return { ...base, difference: round2(d), margin: round2(margin), verdict: Math.abs(d) <= margin ? 'too_close' : d > 0 ? 'a_better' : 'b_better' };
}

/** Runs can only be held against each other with the same requests and the same judge. */
export const comparable = (a: StoredRun, b: StoredRun) => a.casesVersion === b.casesVersion && !!a.judgeModel && a.judgeModel === b.judgeModel && a.judgeProvider === b.judgeProvider;

const perScript = (r: ScriptCheckRunDto) => (r.total.written && r.total.costMicrosUsd ? r.total.costMicrosUsd / r.total.written : null);
/** Worth switching for. */
const CLEARLY_CHEAPER = 0.8;

/** Which model to use, and the comparisons that say so. `runs`: newest first. */
export function advise(runs: StoredRun[]): { comparisons: ScriptComparison[]; advice: string | null } {
  const real = runs.filter((r) => !r.isDevelopment && r.judgeModel && !r.judgeIsDevelopment);
  if (!real.length) return { comparisons: [], advice: null };
  const group = real.filter((r) => comparable(r, real[0]!));
  const dtos = new Map(group.map((r) => [r.id, runDto(r)]));
  const score = (r: StoredRun) => dtos.get(r.id)!.total.overall ?? 0;
  const best = [...group].sort((a, b) => score(b) - score(a))[0]!;
  const comparisons = group.filter((r) => r !== best).map((r) => compare(best, r));
  // As good as the best, as far as this can tell, and ready if any of those is.
  const level = [best, ...group.filter((r) => comparisons.some((c) => c.b === r.id && c.verdict === 'too_close'))];
  const ready = level.filter((r) => dtos.get(r.id)!.ready);
  const pool = ready.length ? ready : level;
  const price = (r: StoredRun) => perScript(dtos.get(r.id)!);
  let pick = pool.includes(best) ? best : pool[0]!;
  for (const r of pool) {
    const [p, q] = [price(r), price(pick)];
    if (p !== null && q !== null && p < q * CLEARLY_CHEAPER) pick = r;
  }
  const parts: string[] = [];
  if (group.length === 1) parts.push(`Only ${pick.label} has been tried with this judge. Run the check with another model to compare.`);
  else if (comparisons.every((c) => c.verdict === 'too_few')) parts.push('Too few scripts to tell the models apart. Run the check on all requests.');
  else if (pick === best) parts.push(`Use ${pick.label}: ${level.length > 1 ? `nothing else is clearly better${level.some((r) => r !== best && price(r) !== null) ? ' or much cheaper' : ''}` : 'its scripts score clearly higher than the others'}.`);
  else parts.push(`Use ${pick.label}: its scripts are as good as ${best.label}'s as far as this check can tell${ready.length && !ready.includes(best) ? ', and it is ready for fans' : ', and each one costs less'}.`);
  const dto = dtos.get(pick.id)!;
  if (!dto.ready) parts.push(`${group.length === 1 ? 'It is' : 'But it is'} not ready for fans yet: ${dto.missing.join('; ')}.`);
  return { comparisons, advice: parts.join(' ') };
}
