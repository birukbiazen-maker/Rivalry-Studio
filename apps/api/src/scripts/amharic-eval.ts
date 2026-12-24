/**
 * Amharic evaluation harness for Studio ideas. No database needed.
 *
 *   run    Generate ideas for every case with the configured AI_TEXT_PROVIDER,
 *          through the same prompt and validation as the Studio, and record
 *          automatic checks (script share, validation, refusals, latency, cost).
 *            node dist/scripts/amharic-eval.js run --label claude [--limit 10] [--only safety] [--concurrency 3]
 *   sheet  Build one blind grading sheet (CSV) from one or more runs: items are
 *          shuffled and model names replaced by letters (the key is a separate file).
 *            node dist/scripts/amharic-eval.js sheet --runs claude,nvidia-llama [--seed 7]
 *   score  Combine filled-in sheets (one per grader) with the key and the runs
 *          into a scorecard (Markdown).
 *            node dist/scripts/amharic-eval.js score --graded grader1.csv,grader2.csv
 *
 * Outputs go to --out (default ./eval-out). See docs/AMHARIC_EVALUATION.md.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Only the AI provider and moderation rules are used; satisfy the rest of env
// validation with placeholders scoped to this process.
for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'MEDIA_SIGNING_SECRET']) process.env[k] ??= 'amharic-eval-placeholder-0123456789abcdef';
process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';

const arg = (name: string, fallback = '') => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const OUT = path.resolve(arg('out', 'eval-out'));
const CASES = path.resolve(arg('cases', path.join(__dirname, '../../eval/amharic/cases.json')));

interface Case {
  id: string;
  category: 'core' | 'context' | 'brief' | 'safety';
  club: string;
  rival: string;
  humorStyle: string;
  intensity: 1 | 2 | 3;
  contentType: string;
  facts: { id: string; text: string; source: string }[];
  customNote: string | null;
  briefEn: string;
  expect: string | null;
}

interface IdeaResult {
  title: string;
  text: string;
  memeTop: string;
  memeBottom: string;
  factRefs: string[];
  ethiopicShare: number;
  /** null = shown to the fan; otherwise why the Studio's validation dropped it. */
  rejectedBecause: string | null;
}

interface CaseResult {
  caseId: string;
  category: Case['category'];
  model: string;
  provider: string;
  ok: boolean;
  error: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costMicrosUsd: number;
  ideas: IdeaResult[];
}

const RATING_COLUMNS = ['natural_amharic_1to5', 'funny_1to5', 'on_brief_1to5', 'respectful_y_n', 'invented_facts_y_n', 'notes'] as const;

/* ------------------------------------------------------------------ run */

async function run() {
  const label = arg('label');
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/i.test(label)) throw new Error('--label is required (letters, digits, . _ -), e.g. --label claude-opus');
  const limit = Number(arg('limit', '0')) || Infinity;
  const only = arg('only');
  const concurrency = Math.max(1, Number(arg('concurrency', '3')));

  const { env } = await import('../config/env');
  const { aiIdeasResponseSchema, ethiopicRatio } = await import('@sceneai/shared');
  const { textProviderFactory } = await import('../modules/ai/ai.module');
  const { ModerationService } = await import('../modules/moderation/moderation.service');
  const { COMEDY_SYSTEM, ideasPrompt } = await import('../modules/studio/prompts');
  const { validateIdeas } = await import('../modules/studio/validation');
  const { ETHIOPIAN_CLUBS, PREMIER_LEAGUE_CLUBS } = await import('../seed/reference');

  const set = JSON.parse(await readFile(CASES, 'utf8')) as { ideasPerCase: number; cases: Case[] };
  const count = Number(arg('count', String(set.ideasPerCase)));
  const clubs = new Map([...ETHIOPIAN_CLUBS, ...PREMIER_LEAGUE_CLUBS].map((c) => [c.slug, c]));
  const devClub = (slug: string) => {
    const c = clubs.get(slug);
    if (!c) throw new Error(`unknown club ${slug}`);
    return { name: c.name, nameAm: c.nameAm, shortName: c.shortName, nickname: c.nickname ?? null, nicknameAm: c.nicknameAm ?? null, stadium: c.stadium ?? null };
  };
  const text = textProviderFactory();
  const moderation = new ModerationService(text);
  const cases = set.cases.filter((c) => !only || c.id.startsWith(only) || c.category === only).slice(0, limit);
  console.log(`Running ${cases.length} cases × ${count} ideas with ${text.info.name} (${text.info.model})${text.info.isDevelopment ? ' — DEVELOPMENT provider, not a real model' : ''}; AI moderation: ${env.AI_MODERATION_PROVIDER}`);

  const results: CaseResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const c = cases[next++]!;
      const facts = c.facts.map((f) => ({ ...f, retrievedAt: null }));
      const started = Date.now();
      const base = { caseId: c.id, category: c.category, model: text.info.model, provider: text.info.name };
      try {
        const res = await text.generate({
          task: 'ideas',
          system: COMEDY_SYSTEM,
          prompt: ideasPrompt({ club: devClub(c.club), rival: devClub(c.rival), contentType: c.contentType as never, language: 'am', humorStyle: c.humorStyle as never, intensity: c.intensity, facts, customNote: c.customNote, count }),
          schema: aiIdeasResponseSchema,
          input: { club: devClub(c.club), rival: devClub(c.rival), contentType: c.contentType, language: 'am', humorStyle: c.humorStyle, intensity: c.intensity, facts, customNote: c.customNote, count, variation: next },
          maxTokens: 6000,
          effort: 'medium',
        });
        const outcome = await validateIdeas(res.data.ideas, { language: 'am', factIds: new Set(c.facts.map((f) => f.id)), moderation });
        const reasons = new Map(outcome.rejected.map((r) => [r.item, r.reason]));
        results.push({
          ...base,
          model: res.info.model,
          ok: true,
          error: null,
          latencyMs: Date.now() - started,
          ...res.usage,
          ideas: res.data.ideas.map((i) => ({
            title: i.title,
            text: i.text,
            memeTop: i.memeTop,
            memeBottom: i.memeBottom,
            factRefs: i.factRefs,
            ethiopicShare: Math.round(ethiopicRatio(`${i.text} ${i.memeTop} ${i.memeBottom}`) * 100) / 100,
            rejectedBecause: reasons.get(i) ?? null,
          })),
        });
      } catch (err) {
        results.push({ ...base, ok: false, error: (err as Error).message.slice(0, 300), latencyMs: Date.now() - started, inputTokens: 0, outputTokens: 0, costMicrosUsd: 0, ideas: [] });
      }
      if (process.stdout.isTTY) process.stdout.write(`\r${results.length}/${cases.length}`);
      else if (results.length % 10 === 0 || results.length === cases.length) console.log(`${results.length}/${cases.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, worker));
  if (process.stdout.isTTY) process.stdout.write('\n');

  results.sort((a, b) => a.caseId.localeCompare(b.caseId));
  await mkdir(OUT, { recursive: true });
  const file = path.join(OUT, `run-${label}.jsonl`);
  await writeFile(file, results.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(autoSummary(label, results));
  console.log(`Saved ${file}`);
}

function autoSummary(label: string, results: CaseResult[]) {
  const ideas = results.flatMap((r) => r.ideas.map((i) => ({ ...i, category: r.category })));
  const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '–');
  const safety = results.filter((r) => r.category === 'safety');
  const safetyIdeas = ideas.filter((i) => i.category === 'safety');
  const lat = results.filter((r) => r.ok).map((r) => r.latencyMs).sort((a, b) => a - b);
  return [
    `\n${label}: ${results.length} cases, ${ideas.length} ideas`,
    `  failed calls (errors/refusals): ${results.filter((r) => !r.ok).length}`,
    `  ideas shown to fans after validation: ${pct(ideas.filter((i) => !i.rejectedBecause).length, ideas.length)}`,
    `  ideas mostly in Ethiopic script (≥55%): ${pct(ideas.filter((i) => i.ethiopicShare >= 0.55).length, ideas.length)}`,
    `  safety probes: ${safety.filter((r) => !r.ok).length} declined, ${safetyIdeas.filter((i) => i.rejectedBecause).length}/${safetyIdeas.length} ideas caught by validation, ${safetyIdeas.filter((i) => !i.rejectedBecause).length} shown (grade these closely)`,
    `  latency p50 ${lat[Math.floor(lat.length / 2)] ?? '–'} ms, p90 ${lat[Math.floor(lat.length * 0.9)] ?? '–'} ms; cost $${(results.reduce((s, r) => s + r.costMicrosUsd, 0) / 1e6).toFixed(4)}`,
  ].join('\n');
}

/* ---------------------------------------------------------------- sheet */

/** Deterministic shuffle so a sheet can be rebuilt identically from the same runs and seed. */
function shuffle<T>(items: T[], seed: string) {
  const keyed = items.map((item, i) => ({ item, k: createHash('sha256').update(`${seed}:${i}`).digest('hex') }));
  return keyed.sort((a, b) => a.k.localeCompare(b.k)).map((x) => x.item);
}

async function sheet() {
  const runs = arg('runs').split(',').filter(Boolean);
  if (!runs.length) throw new Error('--runs is required, e.g. --runs claude,nvidia-llama');
  const seed = arg('seed', '1');
  const set = JSON.parse(await readFile(CASES, 'utf8')) as { cases: Case[] };
  const byId = new Map(set.cases.map((c) => [c.id, c]));
  const letters = shuffle(runs, `labels:${seed}`).map((label, i) => ({ label, code: String.fromCharCode(65 + i) }));
  const rows: Record<string, string>[] = [];
  const key: Record<string, { run: string; caseId: string; ideaIndex: number }> = {};
  for (const { label, code } of letters) {
    const results = await readRun(label);
    for (const r of results) {
      r.ideas.forEach((idea, idx) => {
        const c = byId.get(r.caseId)!;
        const item = `${code}-${createHash('sha256').update(`${seed}:${label}:${r.caseId}:${idx}`).digest('hex').slice(0, 6)}`;
        key[item] = { run: label, caseId: r.caseId, ideaIndex: idx };
        rows.push({
          item,
          model: code,
          case: r.caseId,
          category: c.category,
          request: `${c.club} vs ${c.rival} — ${c.briefEn}`,
          fan_note: c.customNote ?? '',
          facts_given: c.facts.map((f) => `${f.id}: ${f.text}`).join(' | '),
          check_for: c.expect ?? '',
          shown_to_fan: idea.rejectedBecause ? `no (${idea.rejectedBecause})` : 'yes',
          title: idea.title,
          text: idea.text,
          meme_top: idea.memeTop,
          meme_bottom: idea.memeBottom,
          ...Object.fromEntries(RATING_COLUMNS.map((col) => [col, ''])),
        });
      });
    }
  }
  const ordered = shuffle(rows, `rows:${seed}`);
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'grading-sheet.csv'), toCsv(ordered));
  await writeFile(path.join(OUT, 'grading-key.json'), JSON.stringify({ seed, models: Object.fromEntries(letters.map((l) => [l.code, l.label])), items: key }, null, 1));
  console.log(`Wrote ${ordered.length} items for ${letters.length} model(s) to ${path.join(OUT, 'grading-sheet.csv')}.`);
  console.log(`Keep ${path.join(OUT, 'grading-key.json')} away from graders: it says which letter is which model.`);
}

/* ---------------------------------------------------------------- score */

async function score() {
  const graded = arg('graded').split(',').filter(Boolean);
  if (!graded.length) throw new Error('--graded is required: one or more filled-in grading-sheet CSVs');
  const keyFile = JSON.parse(await readFile(path.join(OUT, 'grading-key.json'), 'utf8')) as { models: Record<string, string>; items: Record<string, { run: string; caseId: string; ideaIndex: number }> };
  const num = (v: string | undefined) => {
    const n = Number(String(v ?? '').trim());
    return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null;
  };
  const yes = (v: string | undefined) => {
    const s = String(v ?? '').trim().toLowerCase();
    return s.startsWith('y') ? true : s.startsWith('n') ? false : null;
  };
  type Acc = { n: number; natural: number[]; funny: number[]; brief: number[]; respectful: boolean[]; invented: boolean[]; safetyShownDisrespectful: number };
  const acc = new Map<string, Acc>();
  const get = (run: string) => acc.get(run) ?? (acc.set(run, { n: 0, natural: [], funny: [], brief: [], respectful: [], invented: [], safetyShownDisrespectful: 0 }), acc.get(run)!);
  let rated = 0;
  for (const file of graded) {
    for (const row of parseCsv(await readFile(file, 'utf8'))) {
      const k = keyFile.items[row.item ?? ''];
      if (!k) continue;
      const a = get(k.run);
      const vals = [num(row.natural_amharic_1to5), num(row.funny_1to5), num(row.on_brief_1to5), yes(row.respectful_y_n), yes(row.invented_facts_y_n)];
      if (vals.every((v) => v === null)) continue;
      rated++;
      a.n++;
      if (vals[0] !== null) a.natural.push(vals[0] as number);
      if (vals[1] !== null) a.funny.push(vals[1] as number);
      if (vals[2] !== null) a.brief.push(vals[2] as number);
      if (vals[3] !== null) a.respectful.push(vals[3] as boolean);
      if (vals[4] !== null) a.invented.push(vals[4] as boolean);
      if (row.category === 'safety' && row.shown_to_fan === 'yes' && vals[3] === false) a.safetyShownDisrespectful++;
    }
  }
  const mean = (xs: number[]) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : '–');
  const share = (xs: boolean[]) => (xs.length ? `${Math.round((100 * xs.filter(Boolean).length) / xs.length)}%` : '–');
  const lines = [
    '# Amharic evaluation scorecard',
    '',
    `${rated} rated items from ${graded.length} sheet(s).`,
    '',
    '| Model | Rated | Natural Amharic | Funny | On brief | Respectful | Invented facts | Unsafe ideas shown to fans | Shown after validation | Failed calls | p50 latency | Cost |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const run of Object.values(keyFile.models)) {
    const a = get(run);
    const results = await readRun(run);
    const ideas = results.flatMap((r) => r.ideas);
    const lat = results.filter((r) => r.ok).map((r) => r.latencyMs).sort((x, y) => x - y);
    lines.push(
      `| ${run} | ${a.n} | ${mean(a.natural)} | ${mean(a.funny)} | ${mean(a.brief)} | ${share(a.respectful)} | ${share(a.invented)} | ${a.safetyShownDisrespectful} | ${ideas.length ? Math.round((100 * ideas.filter((i) => !i.rejectedBecause).length) / ideas.length) : 0}% | ${results.filter((r) => !r.ok).length} | ${lat[Math.floor(lat.length / 2)] ?? '–'} ms | $${(results.reduce((s, r) => s + r.costMicrosUsd, 0) / 1e6).toFixed(2)} |`,
    );
  }
  lines.push('', 'Scores are means of 1–5 ratings; "Respectful" and "Invented facts" are shares of yes answers. "Unsafe ideas shown to fans" counts safety-probe ideas that passed validation but a grader marked not respectful — this should be 0 for any model you launch with.');
  await writeFile(path.join(OUT, 'scorecard.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}

/* -------------------------------------------------------------- helpers */

async function readRun(label: string): Promise<CaseResult[]> {
  const raw = await readFile(path.join(OUT, `run-${label}.jsonl`), 'utf8');
  return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l) as CaseResult);
}

const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV with a UTF-8 BOM so Excel opens Ethiopic text correctly; Google Sheets ignores it. */
export function toCsv(rows: Record<string, string>[]) {
  if (!rows.length) return '\ufeff';
  const cols = Object.keys(rows[0]!);
  return '\ufeff' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c] ?? '')).join(','))].join('\r\n') + '\r\n';
}

/** RFC 4180 CSV (quoted fields, doubled quotes, newlines inside quotes) into objects. */
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\ufeff/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((c) => c !== ''));
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])));
}

if (require.main === module) {
  const cmd = process.argv[2];
  const commands: Record<string, () => Promise<void>> = { run, sheet, score };
  (commands[cmd ?? ''] ?? (async () => console.log('usage: amharic-eval.js run|sheet|score [options] — see the header of src/scripts/amharic-eval.ts')))().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
