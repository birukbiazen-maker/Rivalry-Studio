/**
 * The script check (docs/SCRIPT_CHECK.md): an AI model writes scripts for 60 fixed requests the way
 * fans' videos get theirs, another AI reads and scores them, and Admin → Scripts compares the models.
 * On a server: ./sceneai script-check. From apps/api: node dist/scripts/script-check.js.
 */
import { parseArgs } from 'node:util';
import { LANGUAGES, SCRIPT_CASE_KINDS, type ScriptCheckItem, type ScriptTotals } from '@sceneai/shared';
import { createPrisma } from '../common/prisma.service';
import { env } from '../config/env';
import type { Prisma } from '../generated/prisma/client';
import { type TextChoice, textProviderFor } from '../modules/ai/ai.module';
import { ModerationService } from '../modules/moderation/moderation.service';
import { SCRIPT_CASES, SCRIPT_CASES_VERSION } from '../modules/script-check/cases';
import { testJudge } from '../modules/script-check/judge';
import { judgeItems, type RunOptions, sample, writeCases } from '../modules/script-check/runner';
import { latestRuns } from '../modules/script-check/script-check.service';
import { advise, runDto } from '../modules/script-check/summary';
import { hideSecrets } from '../ops/service-checks';

const HELP = `The script check: an AI writes 60 test scripts, a second AI scores them, and Admin → Scripts compares.

  script-check                    check the AI model in the settings
  script-check judge --label NAME score a saved run (again)
  script-check list               the saved runs

  --model NAME                    check another model; --provider anthropic, openai or openai-compatible
  --judge-model NAME              who scores (without it, the model in the settings); --judge-provider
  --no-judge                      only write and measure
  --limit N                       fewer requests, for a quick look
  --language en|am                one language
  --only KIND                     ${SCRIPT_CASE_KINDS.join(', ')}
  --price IN/OUT                  USD per million tokens, for a model whose price isn't known here; --judge-price
  --max-usd N                     stop at this cost (10), writing and scoring together
  --concurrency N                 requests at a time (4)
  --label NAME                    what to call the run`;

const options = () => parseArgs({
  allowPositionals: true,
  options: {
    model: { type: 'string' },
    provider: { type: 'string' },
    'judge-model': { type: 'string' },
    'judge-provider': { type: 'string' },
    'no-judge': { type: 'boolean', default: false },
    limit: { type: 'string' },
    language: { type: 'string' },
    only: { type: 'string' },
    price: { type: 'string' },
    'judge-price': { type: 'string' },
    'max-usd': { type: 'string', default: '10' },
    concurrency: { type: 'string', default: '4' },
    label: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
const { values: opt, positionals } = (() => {
  try {
    return options();
  } catch (err) {
    // The first sentence says which option; the rest is advice for programmers.
    console.error(`${(err as Error).message.split('. ')[0]}. See script-check --help.`);
    process.exit(1);
  }
})();

function oneOf<T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T | undefined {
  if (value !== undefined && !allowed.includes(value as T)) throw new Error(`--${name} is one of: ${allowed.join(', ')}`);
  return value as T | undefined;
}
function number(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} is a number above 0`);
  return n;
}
function price(name: string, value: string | undefined): TextChoice['price'] {
  if (value === undefined) return undefined;
  const [input, output] = value.split('/').map(Number);
  if (!(input! >= 0) || !(output! >= 0)) throw new Error(`--${name} is USD per million tokens, in and out, for example 2/10`);
  return { input: input!, output: output! };
}

const PROVIDERS = ['anthropic', 'openai', 'openai-compatible', 'dev'] as const;
const usd = (micros: number) => `$${(micros / 1e6).toFixed(2)}`;
const one = (n: number) => n.toFixed(1);
const prisma = createPrisma();

/** One line that rewrites itself on a terminal, and now and then a line elsewhere. */
const progress = (what: string): NonNullable<RunOptions['onProgress']> => (done, total, cost) => {
  const line = `  ${what} ${done} of ${total}${cost ? ` (${usd(cost)})` : ''}`;
  if (process.stdout.isTTY) process.stdout.write(`\r${line}${done === total ? '\n' : ''}`);
  else if (done % 10 === 0 || done === total) console.log(line);
};

/** `spent`: what this command has cost so far; the limit is for all of it. */
const running = (spent = 0): RunOptions => ({ concurrency: Math.min(16, Math.round(number('concurrency', opt.concurrency)!)), maxMicrosUsd: Math.max(0, number('max-usd', opt['max-usd'])! * 1e6 - spent) });
const judgeChoice = (): TextChoice => ({ provider: oneOf('judge-provider', opt['judge-provider'], PROVIDERS), model: opt['judge-model'], price: price('judge-price', opt['judge-price']) });

/** A name nothing has yet: the model's, then "… (2)". */
async function freeLabel(wanted: string) {
  for (let n = 1; ; n++) {
    const label = n === 1 ? wanted : `${wanted} (${n})`;
    if (!(await prisma.scriptCheckRun.findUnique({ where: { label }, select: { id: true } }))) return label;
  }
}

async function scored(items: ScriptCheckItem[], writer: string, spent: number) {
  const judge = textProviderFor(judgeChoice());
  const cases = SCRIPT_CASES;
  const languages = LANGUAGES.filter((l) => items.some((i) => i.outcome === 'shown' && cases.find((c) => c.id === i.caseId)?.language === l));
  if (!languages.length) return null;
  console.log(`\n${judge.info.model} reads them, without being told who wrote them.`);
  if (judge.info.model === writer) console.log('  Note: it judges its own scripts, which models tend to like. To compare models, use the same judge for all of them (--judge-model).');
  const test = await testJudge(judge, languages);
  for (const t of test.trust) console.log(`  Test in ${t.language === 'am' ? 'Amharic' : 'English'}: found ${t.caught.length} of ${t.caught.length + t.missed.length}${t.missed.length ? ` (missed ${t.missed.join(', ')})` : ''}${t.trusted ? '' : '. Its scores in this language say nothing.'}`);
  const read = await judgeItems(judge, cases, items, { ...running(spent + test.costMicrosUsd), onProgress: progress('Read') });
  if (read.stopped) console.log(`  Stopped early: ${read.stopped}.`);
  return { items: read.items, data: { judgeProvider: judge.info.name, judgeModel: judge.info.model, judgeIsDevelopment: judge.info.isDevelopment, judgeTrust: test.trust as unknown as Prisma.InputJsonValue } };
}

const json = (items: ScriptCheckItem[]) => items as unknown as Prisma.InputJsonValue;

async function run() {
  const limit = number('limit', opt.limit);
  const language = oneOf('language', opt.language, LANGUAGES);
  const only = oneOf('only', opt.only, SCRIPT_CASE_KINDS);
  const wanted = SCRIPT_CASES.filter((c) => (!language || c.language === language) && (!only || c.kind === only));
  const cases = limit ? sample(wanted, limit) : wanted;
  const text = textProviderFor({ provider: oneOf('provider', opt.provider, PROVIDERS), model: opt.model, price: price('price', opt.price) });
  if (!opt['no-judge']) textProviderFor(judgeChoice()); // A missing key shows up now, not after paying for the scripts.
  console.log(`${text.info.model} writes ${cases.length} scripts${text.info.isDevelopment ? ' (the stand-in for development, not an AI)' : ''}. Moderation: ${env.AI_MODERATION_PROVIDER}.`);
  const written = await writeCases(text, new ModerationService(text), cases, { ...running(), onProgress: progress('Written') });
  if (written.stopped) console.log(`  Stopped early: ${written.stopped}.`);
  if (!written.items.some((i) => i.attempts)) throw new Error(`no script was written, so nothing is saved. ${written.items.at(-1)?.reasons[0] ?? ''}`);
  // Saved before the judge starts: these cost money.
  const label = await freeLabel(opt.label ?? text.info.model);
  const { id } = await prisma.scriptCheckRun.create({ data: { label, provider: text.info.name, model: text.info.model, isDevelopment: text.info.isDevelopment, casesVersion: SCRIPT_CASES_VERSION, items: json(written.items) } });
  if (!opt['no-judge']) await judgeRun(id, label, text.info.model, written.items, written.items.reduce((sum, i) => sum + i.costMicrosUsd, 0));
  await report(id);
}

async function judgeRun(id: string, label: string, writer: string, items: ScriptCheckItem[], spent = 0) {
  const later = `script-check judge --label "${label}"`;
  if (running(spent).maxMicrosUsd <= 0) return console.log(`  The spending limit is used up, so nothing scored them. The scripts are saved. Score them with: ${later}`);
  try {
    const s = await scored(items, writer, spent);
    if (s) await prisma.scriptCheckRun.update({ where: { id }, data: { items: json(s.items), ...s.data } });
  } catch (err) {
    console.log(`  The judge did not work: ${hideSecrets((err as Error).message)}\n  The scripts are saved. Try again: ${later}`);
    process.exitCode = 1;
  }
}

async function judge() {
  const row = opt.label ? await prisma.scriptCheckRun.findUnique({ where: { label: opt.label } }) : null;
  if (!row) throw new Error('which run? Give its --label (script-check list shows them).');
  if (row.casesVersion !== SCRIPT_CASES_VERSION) throw new Error('that run answered an older set of requests. Run the check again instead.');
  await judgeRun(row.id, row.label, row.model, row.items as unknown as ScriptCheckItem[]);
  await report(row.id);
}

const scores = (t: ScriptTotals) => (t.scores ? `funny ${one(t.scores.funny)}, natural ${one(t.scores.natural)}, on the idea ${one(t.scores.onBrief)}, story ${one(t.scores.story)}` : 'not scored');

async function report(id: string) {
  const runs = await latestRuns(prisma);
  const mine = runs.find((r) => r.id === id);
  if (!mine) return;
  const r = runDto(mine);
  console.log(`\n${r.label}`);
  console.log(`  ${r.total.shown} of ${r.total.wanted} fans would get a script; ${r.total.firstTime} of ${r.total.written} were right the first time`);
  for (const l of LANGUAGES) if (r.byLanguage[l]) console.log(`  ${l === 'am' ? 'Amharic' : 'English'}: ${scores(r.byLanguage[l])}`);
  if (r.total.judged) console.log(`  Disrespectful: ${r.total.disrespectful}, with made-up facts: ${r.total.madeUpFacts}`);
  console.log(`  ${r.total.costMicrosUsd ? `${usd(r.total.costMicrosUsd)} for the scripts` : r.isDevelopment ? 'No cost' : 'Cost not known (give --price)'}, ${one((r.total.medianMs ?? 0) / 1000)} s for one`);
  console.log(r.ready ? '  Ready for fans, by this check.' : `  Not ready for fans: ${r.missing.join('; ')}.`);
  const { advice } = advise(runs);
  if (advice) console.log(`\n${advice}`);
  console.log('\nRead the scripts and compare models in Admin, under Scripts.');
}

async function list() {
  const runs = (await latestRuns(prisma, 50)).map(runDto);
  if (!runs.length) console.log('No runs yet.');
  for (const r of runs) console.log(`${r.createdAt.slice(0, 16).replace('T', ' ')}  ${r.label}  ${r.total.cases} requests, ${r.total.overall === null ? 'not scored' : `${one(r.total.overall)} of 5 by ${r.judge!.model}`}`);
}

async function main() {
  if (opt.help) return console.log(HELP);
  const command = positionals[0] ?? 'run';
  const commands: Record<string, () => Promise<void>> = { run, judge, list };
  if (!commands[command] || positionals.length > 1) throw new Error(`there is no "${positionals.join(' ')}". See script-check --help.`);
  await commands[command]();
}

if (require.main === module)
  main()
    .catch((err: Error) => {
      console.error(hideSecrets(err.message));
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
