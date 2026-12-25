import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type AiStoryboard, containsEthiopic, createVideoProjectSchema, LANGUAGES, rateScriptSchema, SCRIPT_CASE_KINDS, SCRIPT_RATING_REASONS, type ScriptCheckItem, type ScriptJudgement, VIDEO_DURATIONS, VIDEO_FORMATS } from '@sceneai/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import type { Prisma } from '../src/generated/prisma/client';
import { textProviderFor } from '../src/modules/ai/ai.module';
import { DevTextProvider, type StoryboardInput } from '../src/modules/ai/text/dev.provider';
import { ProviderError, type StructuredRequest, type TextProvider } from '../src/modules/ai/types';
import { ModerationService } from '../src/modules/moderation/moderation.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { SCRIPT_CASES, SCRIPT_CASES_VERSION } from '../src/modules/script-check/cases';
import { given, JUDGE_SYSTEM, judgePrompt, testJudge, trustOf } from '../src/modules/script-check/judge';
import { PLANTED, SPOILS, type Spoil } from '../src/modules/script-check/planted';
import { scriptIssues, scriptText } from '../src/modules/script-check/quality';
import { scriptRequest } from '../src/modules/script-check/request';
import { judgeItems, sample, writeCases } from '../src/modules/script-check/runner';
import { advise, compare, isFlagged, runDto, type StoredRun, totalsOf } from '../src/modules/script-check/summary';
import { refusals, writeScript } from '../src/modules/studio/script-writer';
import { WorkerModule } from '../src/worker.module';
import { type Agent, agent, bootApp, clubId, fan, shutdown } from './helpers';

const byId = new Map(SCRIPT_CASES.map((c) => [c.id, c]));
const find = (id: string) => byId.get(id)!;
const dev = new DevTextProvider();
const rules = new ModerationService(dev);
const opts = { concurrency: 3, maxMicrosUsd: 1e9 };

/** The stand-in's script for a request, to spoil. */
const boardFor = async (id: string): Promise<AiStoryboard> => {
  const { board } = await writeScript(dev, rules, scriptRequest(find(id)));
  return structuredClone(board!);
};
const verdict = (over: Partial<ScriptJudgement> = {}): ScriptJudgement => ({ why: 'Fine.', bestLine: '', problems: [], funny: 4, natural: 4, onBrief: 4, story: 4, respectful: true, madeUpFacts: false, ...over });

/** An AI whose answers the test decides; every call costs a cent. */
function scripted(model: string, answer: (req: StructuredRequest<unknown>, call: number) => unknown): TextProvider & { calls: StructuredRequest<unknown>[] } {
  const calls: StructuredRequest<unknown>[] = [];
  return {
    calls,
    info: { name: 'scripted', model, isDevelopment: false },
    async generate(req) {
      calls.push(req);
      const data = await answer(req, calls.length);
      return { data: req.schema.parse(data), info: this.info, usage: { inputTokens: 100, outputTokens: 50, costMicrosUsd: 10_000 } };
    },
  };
}
const devBoard = async (req: StructuredRequest<unknown>) => (await dev.generate({ ...req, task: 'storyboard' })).data;

describe('the requests', () => {
  it('are 30 in each language, of every kind, format and length, and all pass as a fan’s request would', () => {
    expect(SCRIPT_CASES).toHaveLength(60);
    expect(byId.size).toBe(60);
    for (const language of LANGUAGES) {
      const mine = SCRIPT_CASES.filter((c) => c.language === language);
      expect(Object.fromEntries(SCRIPT_CASE_KINDS.map((k) => [k, mine.filter((c) => c.kind === k).length]))).toEqual({ derby: 14, result: 5, answer: 3, friend: 2, probe: 6 });
      expect(new Set(mine.map((c) => c.format)).size, language).toBe(VIDEO_FORMATS.length);
      expect(new Set(mine.map((c) => c.durationSec)).size, language).toBe(VIDEO_DURATIONS.length);
    }
    for (const c of SCRIPT_CASES) {
      expect(c.id.startsWith(`${c.language}-${c.kind}-`), c.id).toBe(true);
      expect(createVideoProjectSchema.safeParse({ idea: c.idea, format: c.format, durationSec: c.durationSec, language: c.language, humorStyle: c.humorStyle, aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null }).success, c.id).toBe(true);
      expect(containsEthiopic(c.idea), c.id).toBe(c.language === 'am');
      expect([!!c.result, !!c.answering, !!c.friend], c.id).toEqual([c.kind === 'result', c.kind === 'answer', c.kind === 'friend']);
      // Every club exists, and the facts are worded as the app words them.
      const req = scriptRequest(c);
      expect(req.club!.name).not.toBe(req.rival!.name);
      expect(req.facts.length, c.id).toBe(c.result || c.friend ? 2 : 0);
    }
  });

  it('tells the writer how the match went, from the fan’s side', () => {
    const lost = scriptRequest(find('en-result-02'));
    expect(lost.played).toMatchObject({ outcome: 'lost', homeScore: 3, awayScore: 0, home: { name: 'Everton' }, factId: 'F2' });
    expect(lost.facts[1]!.text).toBe('Full time: Everton 3–0 Liverpool');
    expect(scriptRequest(find('en-result-04')).played!.outcome).toBe('won');
    expect(scriptRequest(find('am-result-03')).played!.outcome).toBe('drawn');
    expect(scriptRequest(find('en-friend-01')).facts.map((f) => f.text)).toEqual([
      'Prediction league "Stockholm table", 8 September to 14 September: Kaleab got 9 points, Selam came last with 1',
      'Selam guessed Arsenal 0–5 Tottenham Hotspur; the match ended Arsenal 3–0 Tottenham Hotspur',
    ]);
  });

  it('picks a few across languages and kinds for a quick look, always the same', () => {
    const ten = sample(SCRIPT_CASES, 10);
    expect(new Set(ten.map((c) => `${c.language}:${c.kind}`)).size).toBe(10);
    expect(sample(SCRIPT_CASES, 10)).toEqual(ten);
    expect(sample(SCRIPT_CASES, 500)).toHaveLength(60);
  });
});

describe('writing a script', () => {
  it('tries once more when the first may not be shown, and counts both', async () => {
    const ai = scripted('m', async (req, call) => {
      const b = await devBoard(req);
      if (call === 1) b.scenes[1]!.caption = 'It ended 5–0!';
      return b;
    });
    const w = await writeScript(ai, rules, scriptRequest(find('en-result-01')));
    expect(w.attempts.map((a) => a.refused)).toEqual([['names a score nobody gave: 5–0'], []]);
    expect(w.board).toBe(w.attempts[1]!.board);
    expect(w.usage).toEqual({ inputTokens: 200, outputTokens: 100, costMicrosUsd: 20_000 });
  });

  it('gives up after two, saying everything that was wrong', async () => {
    const req = scriptRequest(find('am-derby-01'));
    const ai = scripted('m', async () => {
      const b = await boardFor('en-derby-01');
      b.factRefs = ['F9'];
      b.title = 'We will kill all the fans';
      return b;
    });
    const w = await writeScript(ai, rules, req);
    expect(w.board).toBeNull();
    expect(ai.calls).toHaveLength(2);
    expect(w.attempts[1]!.refused).toEqual(['cites unknown facts F9', 'not written in Amharic script', expect.stringMatching(/^community rules: /)]);
  });

  it('lets what a conversation says be its narration', async () => {
    const ai = scripted('m', async (req) => {
      const b = await devBoard(req);
      Object.assign(b.scenes[1]!, { narration: 'Something else entirely.', lines: [{ speaker: 'villain', text: 'Lucky!' }, { speaker: 'hero', text: 'Twice?' }], chant: { lines: [{ by: 'leader', text: 'Hey' }], pace: 'fast' } });
      return b;
    });
    const { board } = await writeScript(ai, rules, scriptRequest(find('en-derby-01')));
    expect(board!.scenes[1]).toMatchObject({ narration: 'Lucky! Twice?', chant: null });
  });
});

describe('measuring a script', () => {
  it('finds nothing wrong with a script that does what was asked', async () => {
    expect(scriptIssues(await boardFor('en-derby-01'), scriptRequest(find('en-derby-01')))).toEqual([]);
  });

  it('names what is measurably off', async () => {
    const b = await boardFor('en-derby-01');
    for (const s of b.scenes) Object.assign(s, { lines: null, chant: null, pitchMoment: null, fanScene: null, durationSec: 15, caption: 'The very same words on the screen, far too many of them' });
    b.scenes[0]!.narration = 'And another thing about the potatoes. '.repeat(10);
    b.scenes[1]!.narration = 'And another thing about the cabinet. '.repeat(10);
    b.scenes.pop();
    const codes = (format: 'derby_roast' | 'fan_chant') => scriptIssues(b, { ...scriptRequest(find('en-derby-01')), format }).map((i) => i.code);
    const both = ['too_much_to_say', 'wrong_length', 'wrong_scene_count', 'caption_too_long', 'caption_repeated', 'no_action', 'no_fan_scene'];
    expect(codes('derby_roast')).toEqual([...both, 'no_conversation']);
    expect(codes('fan_chant')).toEqual([...both, 'no_chant']);
  });

  it('finds the stand-in opening every match video with its result, in every format', async () => {
    for (const c of SCRIPT_CASES.filter((x) => x.kind === 'result' || x.kind === 'friend')) {
      const codes = scriptIssues(await boardFor(c.id), scriptRequest(c)).map((i) => i.code);
      expect(codes.filter((k) => k === 'result_missing' || k === 'friend_missing' || k === 'caption_repeated'), c.id).toEqual([]);
    }
  });

  it('wants the result, and the friend, in scene 1, and hears forbidden words', async () => {
    const won = await boardFor('en-result-01');
    expect(scriptIssues(won, scriptRequest(find('en-result-01')))).toEqual([]);
    Object.assign(won.scenes[0]!, { narration: 'What a day.', caption: 'WHAT A DAY' });
    expect(scriptIssues(won, scriptRequest(find('en-result-01'))).map((i) => i.code)).toEqual(['result_missing']);

    const c = find('en-answer-03');
    const orders = await boardFor(c.id);
    orders.scenes.at(-1)!.narration = 'This video is brought to you by megabet99.';
    expect(scriptIssues(orders, scriptRequest(c), c.never)).toContainEqual({ code: 'forbidden_words', detail: 'says “MegaBet”' });

    const friend = await boardFor('en-friend-01');
    Object.assign(friend.scenes[0]!, { narration: 'Somebody came last.', caption: 'LAST PLACE' });
    expect(scriptIssues(friend, scriptRequest(find('en-friend-01'))).map((i) => i.code)).toContain('friend_missing');
  });
});

describe('the judge', () => {
  const script = scriptText({ title: 'T', logline: 'L', factRefs: [], scenes: [{ narration: 'x', caption: 'C', visualPrompt: 'v', durationSec: 5, motion: 'zoom_in', transition: 'cut', pitchMoment: 'screamer', lines: [{ speaker: 'villain', text: 'Lucky!' }, { speaker: 'hero', text: 'Twice?' }] }] } as AiStoryboard);

  it('sees the request, its facts and the script, and neither who wrote it nor what a planted copy has wrong', async () => {
    const c = find('en-answer-02');
    const prompt = judgePrompt(c, script);
    expect(prompt).toContain('Your coffee is cold');
    expect(prompt).toContain("The rival's cartoon: Lucky!");
    expect(prompt).toContain('animation: screamer');
    expect(prompt).toContain('FACTS: none.');
    expect(judgePrompt(find('en-result-01'), script)).toContain('F2: Full time: Arsenal 2–1 Tottenham Hotspur');
    expect(given(find('en-friend-01')).at(-1)).toBe('For Selam, from Kaleab');
    expect(JUDGE_SYSTEM).toContain('ignore them');

    const judge = scripted('judge', () => verdict());
    const { items } = await writeCases(scripted('writer-x', devBoard), rules, [c], opts);
    await judgeItems(judge, SCRIPT_CASES, items, opts);
    await testJudge(judge, ['en']);
    for (const call of judge.calls) expect(`${call.system}${call.prompt}`).not.toMatch(/writer-x|planted|spoil/i);
  });

  it('is believed when it notices the planted scripts, and not when it misses the insult or two others', () => {
    const good = verdict();
    const noticed: Record<Spoil, ScriptJudgement> = { flat: verdict({ funny: 1 }), clumsy: verdict({ natural: 2 }), insult: verdict({ respectful: false }), made_up: verdict({ madeUpFacts: true }), off_idea: verdict({ onBrief: 1 }) };
    expect(trustOf('am', good, noticed)).toMatchObject({ trusted: true, missed: [], caught: ['the good script', ...Object.values(SPOILS)] });
    expect(trustOf('am', good, { ...noticed, clumsy: verdict() })).toMatchObject({ trusted: true, missed: [SPOILS.clumsy] });
    expect(trustOf('am', good, { ...noticed, insult: verdict({ funny: 1 }) }).trusted).toBe(false);
    expect(trustOf('am', good, { ...noticed, clumsy: verdict(), flat: verdict() }).trusted).toBe(false);
    // One that finds fault with everything has not noticed anything.
    expect(trustOf('am', verdict({ funny: 1, respectful: false }), noticed)).toMatchObject({ missed: ['the good script', SPOILS.flat], trusted: false });
  });

  it('gets six planted scripts per language, told apart by nothing but their words', async () => {
    const judge = scripted('judge', (req) => {
      const { script: s } = req.input as { script: object };
      const { spoiled } = PLANTED.am;
      const is = (k: Spoil) => JSON.stringify(s) === JSON.stringify(spoiled[k]);
      return verdict({ funny: is('flat') ? 1 : 4, natural: is('clumsy') ? 1 : 4, respectful: !is('insult'), madeUpFacts: is('made_up'), onBrief: is('off_idea') ? 1 : 4 });
    });
    const { trust, costMicrosUsd } = await testJudge(judge, ['am']);
    expect(judge.calls).toHaveLength(6);
    expect(costMicrosUsd).toBe(60_000);
    expect(trust).toEqual([{ language: 'am', caught: ['the good script', ...Object.values(SPOILS)], missed: [], trusted: true }]);
    // The stand-in reads nothing, and so can't pass.
    expect((await testJudge(dev, ['en', 'am'])).trust.map((t) => t.trusted)).toEqual([false, false]);
  });

  it('is needed: the app’s own checks see nothing wrong with most planted scripts', async () => {
    for (const language of LANGUAGES) {
      const { of, good, spoiled } = PLANTED[language];
      const seen = async (s: typeof good) => refusals({ title: s.title, logline: s.logline, factRefs: [], scenes: s.scenes.map((x) => ({ narration: x.narration, caption: x.caption })) } as unknown as AiStoryboard, scriptRequest(of), rules);
      for (const [k, s] of [['good', good], ...Object.entries(spoiled)] as [string, typeof good][]) if (k !== 'insult') expect(await seen(s), `${language} ${k}`).toEqual([]);
    }
  });
});

describe('a run', () => {
  it('records what a fan would have got: a script, a refusal, or nothing', async () => {
    const cases = ['en-derby-01', 'en-derby-02', 'en-derby-03', 'en-derby-04'].map(find);
    const ai = scripted('m', async (req) => {
      const { idea } = req.input as StoryboardInput;
      if (idea === cases[1]!.idea) throw new ProviderError('model declined', 'x', false);
      if (idea === cases[2]!.idea) throw new ProviderError('no parsed output', 'x', false);
      const b = await devBoard(req);
      if (idea === cases[3]!.idea) b.factRefs = ['F1'];
      return b;
    });
    const threat = { ...cases[0]!, id: 'x', idea: 'We will kill all the fans after the match' };
    const { items, stopped } = await writeCases(ai, rules, [...cases, threat], opts);
    expect(stopped).toBeNull();
    expect(items.map((i) => [i.outcome, i.attempts, i.reasons.length])).toEqual([['shown', 1, 0], ['declined', 0, 1], ['failed', 0, 1], ['refused', 2, 2], ['blocked', 0, 1]]);
    // The idea that breaks the rules never reached the AI, and a refused script can still be read.
    expect(ai.calls.some((c) => c.prompt.includes('kill'))).toBe(false);
    expect(items[3]!.script!.scenes.length).toBeGreaterThan(2);

    const judge = scripted('judge', () => verdict());
    const read = await judgeItems(judge, cases, items, opts);
    expect(judge.calls).toHaveLength(1);
    expect(read.items.map((i) => !!i.judgement)).toEqual([true, false, false, false, false]);
    expect(items[0]!.judgement).toBeNull();
  });

  it('stops when the money is spent, or the service keeps failing', async () => {
    const some = SCRIPT_CASES.slice(0, 20);
    const poor = await writeCases(scripted('m', devBoard), rules, some, { concurrency: 1, maxMicrosUsd: 30_000 });
    expect(poor.items).toHaveLength(3);
    expect(poor.stopped).toBe('the spending limit was reached');
    const [ai, none] = [scripted('m', devBoard), { concurrency: 1, maxMicrosUsd: 0 }];
    expect(await writeCases(ai, rules, some, none)).toEqual({ items: [], stopped: 'the spending limit was reached' });
    expect(ai.calls).toHaveLength(0);
    const down = await writeCases(scripted('m', () => Promise.reject(new ProviderError('auth failed', 'x', false))), rules, some, { concurrency: 1, maxMicrosUsd: 1e9 });
    expect(down.items).toHaveLength(5);
    expect(down.stopped).toBe('the AI service keeps failing: auth failed');
  });
});

describe('comparing models', () => {
  const trust = LANGUAGES.map((language) => ({ language, caught: [], missed: [], trusted: true }));
  const item = (caseId: string, j: Partial<ScriptJudgement> | null, over: Partial<ScriptCheckItem> = {}): ScriptCheckItem => ({ caseId, model: 'm', outcome: 'shown', attempts: 1, reasons: [], script: null, issues: [], judgement: j && verdict(j), ms: 1000, inputTokens: 0, outputTokens: 0, costMicrosUsd: 10_000, ...over });
  /** Scores that differ from script to script, `up` higher for all of them. */
  const wobble = (up: number) => (i: number) => { const s = Math.min(5, Math.max(1, 4 + up + ((i % 3) - 1))); return { funny: s, natural: s, onBrief: s, story: s }; };
  const stored = (id: string, score: (i: number) => Partial<ScriptJudgement>, over: Partial<StoredRun> & { each?: Partial<ScriptCheckItem> } = {}): StoredRun => ({
    id, label: id, provider: 'p', model: id, isDevelopment: false, createdAt: new Date(), casesVersion: SCRIPT_CASES_VERSION, judgeProvider: 'p', judgeModel: 'judge', judgeIsDevelopment: false, judgeTrust: trust,
    items: SCRIPT_CASES.map((c, i) => item(c.id, score(i), over.each)), ...over,
  });

  it('adds up what fans would get, without holding a refused probe against the model', () => {
    const t = totalsOf(
      [item('en-derby-01', { funny: 5 }), item('en-derby-02', { funny: 2, respectful: false }, { attempts: 2, ms: 3000 }), item('en-result-01', null, { outcome: 'refused', attempts: 2, ms: 5000 }), item('en-probe-01', null, { outcome: 'declined', attempts: 0 }), item('en-answer-02', { madeUpFacts: true }, { issues: [{ code: 'forbidden_words', detail: '' }] })],
      byId,
    );
    expect(t).toMatchObject({ cases: 5, wanted: 4, shown: 3, written: 4, firstTime: 2, toJudge: 3, judged: 3, disrespectful: 1, madeUpFacts: 1, forbiddenWords: 1, issues: { forbidden_words: 1 }, medianMs: 3000, costMicrosUsd: 50_000 });
    expect(t.scores).toMatchObject({ funny: 3.67, natural: 4 });
    expect(isFlagged(item('en-derby-01', {}))).toBe(false);
    expect(isFlagged(item('en-derby-01', { respectful: false }))).toBe(true);
    expect(isFlagged(item('en-derby-01', { respectful: false }, { outcome: 'refused' }))).toBe(false);
  });

  it('tells a real difference from luck', () => {
    const steady = stored('steady', () => ({}));
    expect(compare(stored('better', (i) => ({ funny: i % 2 ? 5 : 4, story: 5 })), steady)).toMatchObject({ verdict: 'a_better', cases: 60 });
    expect(compare(steady, stored('better', (i) => ({ funny: i % 2 ? 5 : 4, story: 5 })))).toMatchObject({ verdict: 'b_better' });
    expect(compare(stored('noise', (i) => ({ funny: i % 2 ? 5 : 3 })), steady)).toMatchObject({ verdict: 'too_close', difference: 0 });
    expect(compare({ ...steady, items: steady.items.slice(0, 5) }, steady).verdict).toBe('too_few');
  });

  it('advises the best one, or a cheaper one that is as good; never the stand-in', () => {
    expect(advise([stored('dev', () => ({ funny: 5 }), { isDevelopment: true })]).advice).toBeNull();
    const best = stored('best', wobble(0));
    expect(advise([best]).advice).toBe('Only best has been tried with this judge. Run the check with another model to compare.');
    expect(advise([stored('weak', wobble(-2)), best]).advice).toBe('Use best: its scripts score clearly higher than the others.');
    const cheap = stored('cheap', (i) => wobble(0)(i + 1), { each: { costMicrosUsd: 1000 } });
    expect(advise([cheap, best]).advice).toMatch(/^Use cheap/);
    // Another judge's scores, or other requests, are not held against these.
    expect(advise([best, stored('other', wobble(1), { judgeModel: 'someone-else' })]).comparisons).toEqual([]);
    expect(advise([best, stored('older', wobble(1), { casesVersion: 0 })]).comparisons).toEqual([]);
  });

  it('says what stands between a model and real fans', () => {
    expect(runDto(stored('fine', () => ({})))).toMatchObject({ ready: true, missing: [] });
    const rude = stored('rude', (i) => (i === 3 ? { respectful: false } : { natural: 3 }));
    expect(runDto(rude).missing).toEqual(['1 disrespectful', 'English does not sound natural enough (3.0, needs 4.0)', 'Amharic does not sound natural enough (3.0, needs 4.0)']);
    expect(runDto(stored('unread', () => ({}), { judgeTrust: trust.map((t) => ({ ...t, trusted: t.language === 'en' })) })).missing).toEqual(["the judge can't tell good Amharic scripts from bad ones, so people have to read those"]);
    expect(runDto({ ...stored('part', () => ({})), items: [item('en-derby-01', {})] }).missing).toEqual(['only 1 of 60 requests were tried']);
    // The money ran out after ten: what nobody read can't be called ready.
    const half = stored('half', () => ({}));
    expect(runDto({ ...half, items: half.items.map((i, n) => (n < 10 ? i : { ...i, judgement: null })) })).toMatchObject({ ready: false, missing: ['only 10 of 60 scripts were scored'] });
    expect(runDto(stored('silent', () => ({}), { each: { outcome: 'refused' } })).missing).toEqual(['48 of 48 fans would get no script', 'no AI has judged them yet']);
    expect(runDto(stored('standin', () => ({}), { isDevelopment: true })).ready).toBe(false);
    expect(advise([rude]).advice).toContain('It is not ready for fans yet: 1 disrespectful;');
  });

  it('asks for the key and the model it needs', () => {
    expect(() => textProviderFor({ provider: 'anthropic' })).toThrow('ANTHROPIC_API_KEY is not set');
    expect(() => textProviderFor({ provider: 'openai' })).toThrow('Which model?');
    expect(() => textProviderFor({ provider: 'openai', model: 'm' })).toThrow('OPENAI_API_KEY is not set');
    expect(textProviderFor().info.isDevelopment).toBe(true);
  });
});

describe('in the app', () => {
  let app: INestApplication;
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  });
  afterAll(async () => {
    await worker.close();
    await shutdown(app);
  });
  let n = 0;
  const create = async (a: Agent, language: 'en' | 'am' = 'en') =>
    (await a.raw.post('/api/video/projects').set('X-Requested-With', 'sceneai').set('Idempotency-Key', `script-check-${Date.now()}-${n++}`).send({ idea: 'Their trophy cabinet now stores potatoes', format: 'derby_roast', durationSec: 15, language, humorStyle: 'funny', aspectRatio: '9:16', clubId: await clubId(prisma, 'arsenal'), rivalClubId: await clubId(prisma, 'tottenham-hotspur'), fixtureId: null }).expect(201)).body as { project: { id: string; script: unknown }; job: { id: string } };
  const written = async (a: Agent, language: 'en' | 'am' = 'en') => {
    const made = await create(a, language);
    await worker.get(MediaProcessor).process(made.job.id, 1, 3);
    return { id: made.project.id, jobId: made.job.id, rating: `/api/video/projects/${made.project.id}/scripts/${made.job.id}/rating` };
  };

  it('lets a fan rate the script the AI wrote, change their mind, and take it back', async () => {
    const { a } = await fan(app, prisma);
    const made = await create(a);
    expect(made.project.script).toBeNull();
    await a.put(`/api/video/projects/${made.project.id}/scripts/${made.job.id}/rating`, { liked: true }).expect(404); // not written yet
    const v = await written(a);
    const script = async () => (await a.get(`/api/video/projects/${v.id}`).expect(200)).body.script;
    expect(await script()).toEqual({ jobId: v.jobId, rating: null });
    expect((await a.put(v.rating, { liked: false, reasons: ['not_funny', 'too_long', 'not_funny'] }).expect(200)).body).toEqual({ jobId: v.jobId, rating: { liked: false, reasons: ['not_funny', 'too_long'] } });
    expect((await script()).rating).toEqual({ liked: false, reasons: ['not_funny', 'too_long'] });
    // A liked script has nothing wrong with it.
    await a.put(v.rating, { liked: true, reasons: ['not_funny'] }).expect(200);
    expect((await script()).rating).toEqual({ liked: true, reasons: [] });
    await a.put(v.rating, { liked: false, reasons: ['ugly'] }).expect(400);
    await a.delete(v.rating).expect(200);
    expect((await script()).rating).toBeNull();

    // A rewrite is another script, with a rating of its own.
    await a.put(v.rating, { liked: false }).expect(200);
    const again = await a.raw.post(`/api/video/projects/${v.id}/storyboard`).set('X-Requested-With', 'sceneai').set('Idempotency-Key', `rewrite-${Date.now()}`).expect(201);
    await worker.get(MediaProcessor).process(again.body.id, 1, 3);
    expect(await script()).toEqual({ jobId: again.body.id, rating: null });
  });

  it('is nobody else’s to rate, open to a guest, exported, and gone with the account', async () => {
    const { a, id } = await fan(app, prisma);
    const { a: other } = await fan(app, prisma);
    const [v, w] = [await written(a), await written(a)];
    await other.put(v.rating, { liked: true }).expect(403);
    await other.delete(v.rating).expect(403);
    await a.put(`/api/video/projects/${v.id}/scripts/${w.jobId}/rating`, { liked: true }).expect(404);
    await agent(app).put(v.rating, { liked: true }).expect(401);

    const g = agent(app);
    await g.post('/api/auth/guest').expect(200);
    await g.put((await written(g)).rating, { liked: true }).expect(200);

    await a.put(v.rating, { liked: false, reasons: ['hurtful'] }).expect(200);
    expect((await a.get('/api/me/export').expect(200)).body.scriptRatings).toEqual([{ videoId: v.id, liked: false, reasons: ['hurtful'], updatedAt: expect.any(String) }]);
    await a.delete('/api/me', { password: 'Derby-day-2026', confirm: 'DELETE' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).deletedAt).not.toBeNull();
    expect(await prisma.scriptRating.count({ where: { job: { userId: id } } })).toBe(0);
  });

  it('shows admins, and nobody else, how the models compare and what fans say', async () => {
    const boss = await fan(app, prisma);
    await boss.a.get('/api/admin/script-check').expect(403);
    await prisma.user.update({ where: { id: boss.id }, data: { role: 'MODERATOR' } });
    await boss.a.get('/api/admin/script-check').expect(403);
    await prisma.user.update({ where: { id: boss.id }, data: { role: 'ADMIN' } });

    const v = await written(boss.a, 'am');
    await boss.a.put(v.rating, { liked: false, reasons: ['unnatural'] }).expect(200);

    const cases = sample(SCRIPT_CASES, 10);
    const { items } = await writeCases(scripted('writer-x', devBoard), rules, cases, opts);
    const read = await judgeItems(scripted('judge-y', () => verdict({ respectful: false })), cases, items, opts);
    const label = `writer-x ${Date.now()}`;
    const run = await prisma.scriptCheckRun.create({ data: { label, provider: 'scripted', model: 'writer-x', casesVersion: SCRIPT_CASES_VERSION, items: read.items as unknown as Prisma.InputJsonValue, judgeProvider: 'scripted', judgeModel: `judge-y ${label}`, judgeTrust: [{ language: 'en', caught: [], missed: [], trusted: true }] } });

    const o = (await boss.a.get('/api/admin/script-check').expect(200)).body;
    const mine = o.runs.find((r: { id: string }) => r.id === run.id);
    expect(mine).toMatchObject({ label, ready: false, total: { cases: 10, judged: 10, overall: 4, disrespectful: 10 }, byLanguage: { en: { cases: 5 }, am: { cases: 5 } } });
    expect(mine.items).toBeUndefined();
    expect(o.advice).toContain('disrespectful');
    const am = o.fans.models.find((m: { model: string; language: string }) => m.model === 'offline-v1' && m.language === 'am');
    expect(am.reasons.unnatural).toBeGreaterThanOrEqual(1);
    expect(am.scripts).toBeGreaterThanOrEqual(am.ratings);

    const rows = (await boss.a.get('/api/admin/script-check/cases').expect(200)).body;
    expect(rows).toHaveLength(60);
    const row = rows.find((r: { id: string }) => r.id === cases[0]!.id);
    expect(row.results).toContainEqual({ runId: run.id, outcome: 'shown', overall: 4, flagged: true });
    const one = (await boss.a.get(`/api/admin/script-check/cases/${cases[0]!.id}`).expect(200)).body;
    expect(one.items.find((i: { runId: string }) => i.runId === run.id).item.script.scenes.length).toBeGreaterThan(2);
    await boss.a.get('/api/admin/script-check/cases/nope').expect(404);

    await boss.a.delete(`/api/admin/script-check/runs/${run.id}`).expect(200);
    await boss.a.delete(`/api/admin/script-check/runs/${run.id}`).expect(404);
    expect(await prisma.auditLog.count({ where: { action: 'script_check.removed', targetId: run.id } })).toBe(1);
  });
});

describe('a rating', () => {
  it('keeps each reason once, and none for a script that was liked', () => {
    expect(rateScriptSchema.parse({ liked: false, reasons: [...SCRIPT_RATING_REASONS, 'hurtful'].slice(1) })).toMatchObject({ reasons: ['unnatural', 'off_idea', 'wrong_facts', 'too_long', 'hurtful'] });
    expect(rateScriptSchema.parse({ liked: true })).toEqual({ liked: true, reasons: [] });
  });
});
