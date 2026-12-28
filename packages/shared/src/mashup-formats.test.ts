import { describe, expect, it } from 'vitest';
import { linePlaces } from './commentary';
import { languageProblem, scriptOf, VIDEO_LANGUAGE_META, VIDEO_LANGUAGES } from './languages';
import { clipsTotalMs, COMMENTARY_STYLES, type Moment, MOMENT_CATEGORIES, type MomentCategory, MAX_SAY, timelineClipSchema, timelineProblem } from './mashup';
import { suggestFor } from './mashup-effects';
import { FORMAT_KEYS, FORMAT_WORDS, FORMATS, type FormatKey, formatRecipeSchema, isFormatKey, ownFormat, ownFormatId, ownFormatKey, readyFormat, recipeOf, usesFirst, usesSecond } from './mashup-formats';
import { CATEGORY_SAY, ROASTS, STYLE_LINES, VERDICTS } from './mashup-lines';
import { reactionFit } from './mashup-moments';
import { planFrom, planMashup, reactionPlaces } from './mashup-plan';
import type { PlanInput, PlannedClip, PlanSource } from './mashup-slots';
import { lineLengths } from './mashup-words';
import { computeTimeline } from './video';

let n = 0;
const moment = (sourceId: string, over: Partial<Moment> = {}, signals: Partial<Moment['signals']> = {}): Moment => {
  const at = 5000 + n++ * 6000;
  return {
    id: `${sourceId}${n}`, sourceId, startMs: at, endMs: at + 5000, peakMs: at + 3000, focus: { x: 0.3, y: 0.6 }, category: 'other', emotion: 'unknown', description: '', tags: [], participants: [], transcript: '',
    comedy: 50, confidence: 40, evidence: 'signals', hidden: false, ...over, signals: { loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0.3, cuts: 0, ...signals },
  };
};
const seen = (sourceId: string, category: MomentCategory, emotion: Moment['emotion'], comedy: number, signals: Partial<Moment['signals']> = {}) => moment(sourceId, { category, emotion, comedy, confidence: 85, evidence: 'ai' }, signals);
const LOUD = { loudness: 0.95, motion: 0.9, pitch: 0.8, burst: 0.8 };
const QUIET = { loudness: 0.1, motion: 0.1, pitch: 0.05, burst: 0.05 };
const library = () => {
  n = 0;
  return ['a', 'b'].flatMap((s) => [
    seen(s, 'goal', 'joy', 40, LOUD), seen(s, 'miss', 'despair', 75, { loudness: 0.6, motion: 0.7, pitch: 0.7 }), seen(s, 'celebration', 'joy', 60, { ...LOUD, pitch: 0.2 }),
    seen(s, 'coach_reaction', 'anger', 80, QUIET), seen(s, 'mistake', 'shock', 90, { loudness: 0.5, motion: 0.6, pitch: 0.8 }), seen(s, 'fan_reaction', 'despair', 70, QUIET),
  ]);
};
const MOMENTS = new Map(library().map((m) => [m.id, m]));
const of = (c: { momentId: string | null }) => MOMENTS.get(c.momentId!)!;
const film = (id: string): PlanSource => ({ id, type: 'upload', role: null, durationMs: 600_000 });
const me: PlanSource = { id: 'me', type: 'recording', role: 'reaction', durationMs: 600_000 };
const plan = (key: FormatKey, over: Partial<PlanInput> = {}) => {
  const format = readyFormat(key, over.language ?? 'en');
  return planMashup({ moments: library(), sources: [film('a'), film('b')], mode: 'similar', comedy: 2, targetMs: 20_000, language: 'en', seed: 7, format, voices: format.voices, style: format.style, ...over });
};
const places = (clips: PlannedClip[]) => linePlaces(computeTimeline(clips.map((c, i) => ({ id: `${i}`, durationMs: c.durationMs, transition: c.transition }))).entries, lineLengths(clips));

describe('the ten formats', () => {
  it('make a timeline that can be rendered, as long as asked for, from anything', () => {
    n = 0;
    const unlabelled = ['a', 'b', 'c'].flatMap((s, k) => Array.from({ length: 4 }, (_, i) => moment(s, {}, { loudness: ((i * 3 + k) % 10) / 10, motion: ((i * 7 + k) % 10) / 10, pitch: ((i * 5 + k * 2) % 10) / 10, burst: (i % 4) / 4 })));
    const lengths = new Map(['a', 'b', 'c', 'me'].map((id) => [id, 600_000]));
    for (const key of FORMAT_KEYS)
      for (const [moments, sources] of [[library(), [film('a'), film('b')]], [unlabelled, [film('a'), film('b'), film('c')]], [library().filter((m) => m.sourceId === 'a'), [film('a')]], [[...library(), moment('me', {}, QUIET), moment('me', {}, LOUD)], [film('a'), film('b'), me]]] as const)
        for (const [seed, targetSec] of [[1, 8], [2, 15], [3, 30]] as const) {
          const clips = plan(key, { moments: [...moments], sources: [...sources], seed, targetMs: targetSec * 1000 });
          const what = `${key} ${sources.map((s) => s.id)} ${targetSec}s`;
          expect(clips.length, what).toBeGreaterThanOrEqual(2);
          expect(timelineProblem(clips, lengths), what).toBeNull();
          for (const { reason: _, ...c } of clips) expect(timelineClipSchema.safeParse(c).success, what).toBe(true);
          // Few moments of five seconds don't fill half a minute.
          expect(clipsTotalMs(clips), what).toBeLessThanOrEqual(targetSec * 1000);
          if (targetSec <= 15) expect(clipsTotalMs(clips), what).toBeGreaterThan(targetSec * 1000 - 100);
          // Everybody who came is in it.
          if (targetSec >= 15) expect(new Set(clips.map((c) => c.sourceId)).size, what).toBe(sources.length);
          expect(plan(key, { moments: [...moments], sources: [...sources], seed, targetMs: targetSec * 1000 })).toEqual(clips);
        }
  });

  it('are ten different videos of the same moments', () => {
    const shape = (key: FormatKey) => plan(key).map((c) => `${c.momentId}${c.role}${c.caption}${c.effect}${c.replay}`).join('|');
    expect(new Set(FORMAT_KEYS.map(shape)).size).toBe(10);
  });

  it('expectation stands before reality, pair by pair', () => {
    const clips = plan('expectation');
    clips.forEach((c, i) => expect(FORMAT_WORDS.en.expectation[i % 2 === 0 ? 'first' : 'second']).toContain(c.caption));
    const bright = new Set(['goal', 'celebration', 'skill']);
    expect(clips.filter((c, i) => i % 2 === 0 && bright.has(of(c).category)).length).toBeGreaterThanOrEqual(clips.length / 2 - 1);
    expect(bright.has(of(clips.at(-1)!).category)).toBe(false);
  });

  it('a rivalry shows our good against their bad, and never the first video as “them”', () => {
    const clips = plan('rivalry').filter((c) => !c.replay);
    clips.forEach((c, i) => expect([c.caption, c.sourceId]).toEqual(i % 2 === 0 ? ['Us', 'a'] : ['Them', 'b']));
    expect(clips.filter((_, i) => i % 2 === 1).map((c) => of(c).category)).not.toContain('goal');
    expect(plan('rivalry').at(-1)).toMatchObject({ replay: true, speed: 0.5, caption: 'Any questions?' });
  });

  it('a fan is seen first and the pitch second', () => {
    plan('fan').forEach((c, i) => expect(['celebration', 'coach_reaction', 'fan_reaction'].includes(of(c).category)).toBe(i % 2 === 0));
  });

  it('never play the same trick twice running, however alike the moments are', () => {
    // Nobody said what happens, and it is loud everywhere.
    const moments = library().map((m) => ({ ...m, category: 'other' as const, evidence: 'signals' as const, confidence: 30, signals: { ...m.signals, ...LOUD } }));
    const seen = new Set<string>();
    for (const key of FORMAT_KEYS)
      for (const seed of [1, 2, 3]) {
        const clips = plan(key, { moments, seed }).filter((c) => !c.replay);
        clips.forEach((c, i) => {
          seen.add(c.effect);
          if (i && c.effect !== 'none') expect(c.effect, `${key} ${seed}: ${clips.map((x) => x.effect)}`).not.toBe(clips[i - 1]!.effect);
        });
      }
    expect(seen).toEqual(new Set(['none', 'zoom', 'punch', 'shake', 'slowmo']));
  });

  it('a battle goes in rounds, each side roasting the other, with a verdict', () => {
    const clips = plan('battle');
    const rounds = clips.slice(0, -1);
    rounds.forEach((c, i) => {
      expect(c.sourceId).toBe(i % 2 === 0 ? 'b' : 'a');
      expect(c.by).toBe(i % 2 === 0 ? 'a' : 'b');
      expect(c.caption).toBe(i % 2 === 0 ? `Round ${i / 2 + 1}` : 'The answer');
    });
    // Every roast gets its own answer.
    for (let i = 0; i < rounds.length; i += 2) expect(ROASTS.en).toContainEqual([rounds[i]!.say, rounds[i + 1]!.say]);
    expect(clips.at(-1)!.caption).toBe('The verdict');
    expect(VERDICTS.en).toContain(clips.at(-1)!.say);
  });

  it('a round without time for an answer still opens with a word', () => {
    let unanswered = 0;
    for (const language of VIDEO_LANGUAGES)
      for (let seed = 1; seed <= 12; seed++) {
        const clips = plan('battle', { language, seed, targetMs: 15_000, moments: library().map((m) => (m.sourceId === 'a' ? { ...m, endMs: m.startMs + 1000, peakMs: m.startMs + 500 } : m)) });
        for (let i = 0; i + 1 < clips.length - 1; i += 2) {
          const [roast, answer] = [clips[i]!.say, clips[i + 1]!.say];
          expect(roast, `${language} ${seed} round ${i / 2 + 1}`).toBeTruthy();
          if (answer) expect(ROASTS[language]).toContainEqual([roast, answer]);
          else unanswered++;
        }
      }
    expect(unanswered).toBeGreaterThan(0);
  });

  it('a countdown counts down to the worst, and shows it again slowly', () => {
    const clips = plan('worst');
    const counted = clips.filter((c) => c.caption.startsWith('Number'));
    expect(counted.map((c) => c.caption)).toEqual(counted.map((_, i) => `Number ${counted.length - i}`));
    const worst = counted.at(-1)!;
    expect(of(worst).category).toBe('mistake');
    expect(clips.at(-1)).toMatchObject({ momentId: worst.momentId, replay: true, speed: 0.5 });
    // A taste of it at the start.
    expect(clips[0]).toMatchObject({ momentId: worst.momentId, caption: 'From bad to worse' });
  });

  it('fails are fails, one after the other', () => {
    const clips = plan('fails', { targetMs: 12_000 });
    for (const c of clips) expect(['mistake', 'miss']).toContain(of(c).category);
    expect(clips.filter((c) => !c.replay).map((c) => c.caption)).toEqual(['Please remain seated', 'That’s one', 'That’s two', 'That’s three']);
  });

  it('meanwhile leaves the match for somebody else and comes back', () => {
    const clips = plan('meanwhile');
    const thread = clips[0]!.sourceId;
    clips.forEach((c, i) => expect(c.sourceId === thread).toBe(i % 2 === 0));
    expect(clips[1]!.caption).toBe('Meanwhile…');
    // The match goes on in its own order.
    const at = clips.filter((_, i) => i % 2 === 0).map((c) => of(c).startMs);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('commentary shows the slip, says something, and shows it again', () => {
    const clips = plan('commentary');
    const slip = clips.find((c) => of(c).category === 'mistake')!;
    expect(slip).toMatchObject({ effect: 'freeze', mark: 'circle', spot: { x: 0.3, y: 0.6 } });
    // The picture holds right as it happens.
    expect(slip.fromMs + (slip.durationMs - 800)).toBeCloseTo(of(slip).peakMs, -2);
    expect(clips.at(-1)!.replay).toBe(true);
    expect(clips.filter((c) => c.say).length).toBeGreaterThanOrEqual(3);
  });

  it('can be changed and kept as one’s own', () => {
    for (const language of VIDEO_LANGUAGES)
      for (const key of FORMAT_KEYS) {
        const recipe = recipeOf(key, language);
        expect(formatRecipeSchema.safeParse(recipe).success, `${language} ${key}`).toBe(true);
        if (!usesSecond(recipe.arc)) expect(recipe.second).toBe('');
        if (!usesFirst(recipe.arc)) expect(recipe.first).toBe('');
      }
    const own = ownFormat({ ...recipeOf('expectation', 'en'), first: 'Before coffee', second: 'After coffee', ending: 'Buy coffee', effects: 'none' });
    const clips = plan('expectation', { format: own });
    expect(clips.slice(0, 2).map((c) => c.caption)).toEqual(['Before coffee', 'After coffee']);
    expect(clips.at(-1)!.caption).toBe('Buy coffee');
    expect(new Set(clips.map((c) => c.effect))).toEqual(new Set(['none']));
    // Without words of one's own, ready-made pairs.
    const blank = plan('expectation', { format: ownFormat({ ...recipeOf('expectation', 'en'), first: '', second: '' }) });
    expect(blank.every((c) => c.caption)).toBe(true);
    expect([isFormatKey('worst'), isFormatKey('own:1'), isFormatKey(null), ownFormatId(ownFormatKey('x1')), ownFormatId('worst'), ownFormatId(null)]).toEqual([true, false, false, 'x1', null, null]);
  });
});

describe('what the commentators say', () => {
  it('is as much in every language, in its own script, and never longer than a line', () => {
    for (const language of VIDEO_LANGUAGES) {
      const { script } = VIDEO_LANGUAGE_META[language];
      for (const style of COMMENTARY_STYLES)
        for (const part of ['opening', 'any', 'ending'] as const) expect(STYLE_LINES[language][style][part].length, `${language} ${style} ${part}`).toBe(STYLE_LINES.en[style][part].length);
      expect(ROASTS[language].length).toBe(ROASTS.en.length);
      expect(VERDICTS[language].length).toBe(VERDICTS.en.length);
      for (const c of MOMENT_CATEGORIES) expect(CATEGORY_SAY[language][c]?.length, `${language} ${c}`).toBe(CATEGORY_SAY.en[c]?.length);
      const all = [...COMMENTARY_STYLES.flatMap((s) => Object.values(STYLE_LINES[language][s]).flat()), ...ROASTS[language].flat(), ...VERDICTS[language], ...Object.values(CATEGORY_SAY[language]).flat()];
      expect(new Set(all).size).toBe(all.length);
      for (const line of all) {
        expect(line.length).toBeLessThanOrEqual(MAX_SAY);
        expect(scriptOf(line), line).toBe(script);
        expect(languageProblem(line, language), line).toBeNull();
        // Emphasis comes in pairs.
        expect(line.split('*').length % 2, line).toBe(1);
      }
      for (const key of FORMAT_KEYS) {
        const w = FORMAT_WORDS[language][key];
        expect([w.first.length, w.second.length, !!w.opening, !!w.ending]).toEqual([FORMAT_WORDS.en[key].first.length, FORMAT_WORDS.en[key].second.length, !!FORMAT_WORDS.en[key].opening, !!FORMAT_WORDS.en[key].ending]);
        for (const t of [...w.first, ...w.second, w.opening, w.ending]) if (t) expect(scriptOf(t), t).toBe(script);
      }
    }
  });

  it('fits: nobody is cut off, repeats themselves, or talks over the creator', () => {
    for (const language of VIDEO_LANGUAGES)
      for (const key of FORMAT_KEYS)
        for (const style of COMMENTARY_STYLES)
          for (const seed of [1, 2, 3]) {
            const clips = plan(key, { language, voices: 'two', style, seed, sources: [film('a'), film('b'), me], moments: [...library(), moment('me', {}, QUIET)] });
            const said = clips.filter((c) => c.say);
            expect(said.length, `${key} ${language}`).toBeGreaterThan(0);
            expect(new Set(said.map((c) => c.say)).size).toBe(said.length);
            const at = places(clips);
            const starts = computeTimeline(clips.map((c, i) => ({ id: `${i}`, durationMs: c.durationMs, transition: c.transition }))).entries;
            const mine = clips.findIndex((c) => c.sourceId === 'me');
            expect(clips[mine]!.say).toBe('');
            at.forEach((p, i) => {
              if (!p) return;
              expect(p.over, `${key} ${language}: ${clips[i]!.say}`).toBe(false);
              if (i < mine) expect(p.startMs + lineLengths(clips)[i]! / p.tempo).toBeLessThanOrEqual(starts[mine]!.startMs + 200);
            });
          }
  });

  it('is nothing when nobody was asked to talk', () => {
    for (const key of FORMAT_KEYS) expect(plan(key, { voices: 'none' }).every((c) => c.say === '')).toBe(true);
    expect(planMashup({ moments: library(), sources: [film('a'), film('b')], mode: 'chaotic', comedy: 2, targetMs: 15_000, language: 'en', seed: 1 }).every((c) => c.say === '')).toBe(true);
    const spoken = planMashup({ moments: library(), sources: [film('a'), film('b')], mode: 'opposite', comedy: 2, targetMs: 15_000, language: 'en', seed: 1, voices: 'one', style: 'elder' });
    expect(spoken.filter((c) => c.say).length).toBeGreaterThan(1);
    expect(spoken.every((c) => c.by === 'a')).toBe(true);
  });

  it('claims something happened only over a moment somebody has named', () => {
    const claims = new Set(Object.values(CATEGORY_SAY.en).flat());
    n = 0;
    const blind = Array.from({ length: 10 }, (_, i) => moment(i % 2 ? 'a' : 'b', {}, { burst: i / 10 }));
    for (const key of FORMAT_KEYS) for (const c of plan(key, { moments: blind, voices: 'one' })) expect(claims.has(c.say)).toBe(false);
    for (const key of FORMAT_KEYS) for (const c of plan(key, { voices: 'one' })) if (claims.has(c.say)) expect(CATEGORY_SAY.en[of(c).category]).toContain(c.say);
  });
});

describe('effects by event', () => {
  const [goal, miss, , , mistake] = library() as [Moment, Moment, Moment, Moment, Moment];
  it('hold and mark a mistake, slow a miss down, and never point at nothing', () => {
    expect(suggestFor(mistake)).toEqual({ effect: 'freeze', sound: 'boing', mark: 'circle', replay: true });
    expect(suggestFor(miss)).toMatchObject({ effect: 'slowmo', sound: 'groan' });
    expect(suggestFor(goal)).toMatchObject({ effect: 'punch', sound: 'roar' });
    expect(suggestFor({ ...mistake, focus: null }).mark).toBe('none');
    // Too short to run and to hold.
    expect(suggestFor({ ...mistake, endMs: mistake.startMs + 1200 }).effect).toBe('punch');
  });
  it('go by picture and sound when nobody has said what it is', () => {
    expect(suggestFor(moment('a', {}, { burst: 0.9 })).effect).toBe('shake');
    expect(suggestFor(moment('a', {}, { motion: 0.9 })).effect).toBe('slowmo');
    expect(suggestFor(moment('a', {}, { pitch: 0.1 })).effect).toBe('punch');
    // A guess the AI isn't sure of doesn't count.
    expect(suggestFor({ ...mistake, confidence: 30 }).sound).not.toBe('boing');
  });
  it('are left out of a light video’s rough half, and of a format that wants none', () => {
    for (const c of plan('worst', { comedy: 1 })) expect([c.sound, c.mark, ['none', 'zoom', 'slowmo'].includes(c.effect)]).toEqual(['none', 'none', true]);
  });
});

describe('reactions', () => {
  const [goal, miss, , , mistake] = library() as [Moment, Moment, Moment, Moment, Moment];
  const laugh = moment('me', { emotion: 'joy' }, { loudness: 0.6 });
  const groan = moment('me', { emotion: 'despair' }, { loudness: 0.5 });
  it('answer what suits them', () => {
    expect(reactionFit(laugh, mistake)).toBeGreaterThan(reactionFit(laugh, seen('a', 'foul', 'anger', 90)));
    expect(reactionFit(groan, miss)).toBeGreaterThan(reactionFit(groan, goal));
    // Somebody talking about it wins.
    const about = moment('me', { transcript: 'the goalkeeper, what was that' });
    const keeper = { ...mistake, description: 'The goalkeeper drops the ball' };
    expect(reactionFit(about, keeper)).toBeGreaterThan(reactionFit(about, mistake));
  });
  it('use two stretches of a long recording in a longer video, each after another moment', () => {
    const clips = plan('commentary', { targetMs: 30_000, sources: [film('a'), film('b'), me], moments: [...library(), laugh, groan] });
    const mine = clips.flatMap((c, i) => (c.sourceId === 'me' ? [i] : []));
    expect(mine).toHaveLength(2);
    expect(new Set(mine.map((i) => clips[i]!.momentId)).size).toBe(2);
    expect(mine[1]! - mine[0]!).toBeGreaterThan(1);
  });
  it('are offered for a timeline: which stretch, and after which clip', () => {
    const clips = [goal, miss, mistake].map((m) => ({ momentId: m.id, sourceId: 'a' }));
    const [best, ...rest] = reactionPlaces(clips, [laugh, groan], [...library(), laugh, groan]);
    expect(best!.index).toBe(2);
    expect(rest).toHaveLength(5);
    // Not twice in the same place.
    const taken = [...clips, { momentId: laugh.id, sourceId: 'me' }];
    expect(reactionPlaces(taken, [laugh, groan], [...library(), laugh, groan])[0]!.index).not.toBe(2);
  });
});

describe('a writer’s plan', () => {
  it('keeps its lines and gives them time, with effects by event and instant replays', () => {
    const format = readyFormat('commentary', 'en');
    const input: PlanInput = { moments: library(), sources: [film('a'), film('b')], mode: 'similar', comedy: 2, targetMs: 15_000, language: 'en', seed: 1, format, voices: 'one', style: 'deadpan' };
    const line = 'He looks left. He looks right… and he *still* finds nobody.';
    const clips = planFrom(input, [
      { momentId: 'a4', role: 'setup', caption: 'Calm', seconds: 2, say: 'All is well.' },
      { momentId: 'a5', role: 'punchline', caption: 'Oh', seconds: 1, say: line, by: 'b' },
      { momentId: 'a5', role: 'punchline', caption: '', seconds: 2, replay: true },
      { momentId: 'nobody', role: 'outro', caption: '', seconds: 2 },
    ], planMashup(input));
    expect(clips.map((c) => [c.momentId, c.effect, c.replay])).toEqual([['a4', 'none', false], ['a5', 'freeze', false], ['a5', 'none', true]]);
    // One voice only: nobody else speaks.
    expect(clips[1]).toMatchObject({ say: line, by: 'a', mark: 'circle' });
    expect(places(clips)[1]!.over).toBe(false);
    expect(planFrom({ ...input, voices: 'none' }, [{ momentId: 'a4', role: 'setup', caption: '', seconds: 3, say: line }, { momentId: 'a5', role: 'punchline', caption: '', seconds: 3 }], []).every((c) => !c.say)).toBe(true);
  });
});

it('every format is complete', () => {
  for (const key of FORMAT_KEYS) expect(formatRecipeSchema.safeParse({ ...FORMATS[key], first: '', second: '', opening: '', ending: '' }).success).toBe(true);
});
