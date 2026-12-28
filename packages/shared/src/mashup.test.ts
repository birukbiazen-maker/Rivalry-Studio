import { describe, expect, it } from 'vitest';
import { scriptOf, VIDEO_LANGUAGE_META, VIDEO_LANGUAGES } from './languages';
import {
  clampClip, clipsTotalMs, MASHUP_MODES, type MashupMode, MAX_CLIP_CAPTION, MIN_CLIP_MS, type Moment, type MomentCategory, PLAIN_CLIP, sourceAtMs, sourceSpanMs, timelineClipSchema, timelineProblem, uploadExtension, youtubeId,
} from './mashup';
import { AGAIN_LINES, CATEGORY_LINES, CHAOS_ENDINGS, CHAOS_LINES, OPPOSITE_PAIRS, RECORDING_LINES, SIMILAR_PAIRS } from './mashup-captions';
import { contrast, similarity, windowIn } from './mashup-moments';
import { alternatives, planMashup } from './mashup-plan';
import type { PlanInput, PlanSource } from './mashup-slots';

let n = 0;
const moment = (sourceId: string, over: Partial<Moment> = {}, signals: Partial<Moment['signals']> = {}): Moment => {
  const at = 5000 + n++ * 6000;
  return {
    id: `m${n}`, sourceId, startMs: at, endMs: at + 5000, peakMs: at + 3000, focus: null, category: 'other', emotion: 'unknown', description: '', tags: [], participants: [], transcript: '',
    comedy: 50, confidence: 40, evidence: 'signals', hidden: false, ...over, signals: { loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0.3, cuts: 0, ...signals },
  };
};
const seen = (sourceId: string, category: MomentCategory, emotion: Moment['emotion'], comedy: number, signals: Partial<Moment['signals']> = {}) => moment(sourceId, { category, emotion, comedy, confidence: 85, evidence: 'ai' }, signals);
const film = (id: string): PlanSource => ({ id, type: 'upload', role: null, durationMs: 600_000 });
const LOUD = { loudness: 0.95, motion: 0.9, pitch: 0.8, burst: 0.8 };
const QUIET = { loudness: 0.1, motion: 0.1, pitch: 0.05, burst: 0.05 };

/** Two matches: each with goals, misses, celebrations, reactions. */
const library = () => {
  n = 0;
  return ['a', 'b'].flatMap((s) => [
    seen(s, 'goal', 'joy', 40, LOUD), seen(s, 'miss', 'despair', 75, { loudness: 0.6, motion: 0.7, pitch: 0.7 }), seen(s, 'celebration', 'joy', 60, { ...LOUD, pitch: 0.2 }),
    seen(s, 'coach_reaction', 'anger', 80, QUIET), seen(s, 'mistake', 'shock', 90, { loudness: 0.5, motion: 0.6, pitch: 0.8 }), seen(s, 'fan_reaction', 'despair', 70, QUIET),
  ]);
};
const plan = (mode: MashupMode, over: Partial<PlanInput> = {}) => planMashup({ moments: library(), sources: [film('a'), film('b')], mode, comedy: 2, targetMs: 20_000, language: 'en', seed: 7, ...over });

describe('links and files', () => {
  it('finds the video in YouTube’s own links and nothing else', () => {
    for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=5', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ?feature=share', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'])
      expect(youtubeId(url), url).toBe('dQw4w9WgXcQ');
    for (const url of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'https://youtube.com@evil.example/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/@channel', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/playlist?list=PL123', 'javascript:alert(1)', 'dQw4w9WgXcQ', ''])
      expect(youtubeId(url), url).toBeNull();
  });
  it('knows which files it takes', () => {
    expect(['Derby.MP4', 'phone.mov', 'x.webm', 'old.avi', 'clip.final.m4v'].map(uploadExtension)).toEqual(['mp4', 'mov', 'webm', 'avi', 'm4v']);
    expect(['song.mp3', 'list.m3u8', 'photo.jpg', 'mp4', 'movie.mp4.exe'].map(uploadExtension)).toEqual([null, null, null, null, null]);
  });
});

describe('clips on the timeline', () => {
  const clip = { fromMs: 1000, durationMs: 4000, speed: 1, effect: 'none' } as const;
  it('use up as much of their source as speed and freeze say', () => {
    expect(sourceSpanMs(clip)).toBe(4000);
    expect(sourceSpanMs({ ...clip, speed: 0.5 })).toBe(2000);
    expect(sourceSpanMs({ ...clip, speed: 2 })).toBe(8000);
    expect(sourceSpanMs({ ...clip, effect: 'freeze' })).toBe(3200);
    expect(sourceAtMs({ ...clip, speed: 0.5 }, 1000)).toBe(1500);
    // Frozen: the last moving frame holds.
    expect(sourceAtMs({ ...clip, effect: 'freeze' }, 3900)).toBe(4200);
  });
  it('stay inside their source', () => {
    expect(clampClip(clip, 10_000)).toEqual(clip);
    expect(clampClip(clip, 4500)).toEqual({ ...clip, fromMs: 500 });
    expect(clampClip(clip, 3000)).toEqual({ ...clip, fromMs: 0, durationMs: 3000 });
    const c = { ...PLAIN_CLIP, sourceId: 'a', momentId: null, ...clip };
    expect(timelineProblem([c], new Map([['a', 5000]]))).toBeNull();
    expect(timelineProblem([c], new Map([['a', 4000]]))).toBe('outside_source');
    expect(timelineProblem([c], new Map([['b', 9000]]))).toBe('unknown_source');
    expect(timelineProblem(Array(31).fill(c), new Map([['a', 5000]]))).toBe('too_many');
  });
});

describe('how moments relate', () => {
  it('puts like with like, and opposites apart', () => {
    const [goal, goal2, miss, joy] = [seen('a', 'goal', 'joy', 50, LOUD), seen('b', 'goal', 'joy', 50, LOUD), seen('b', 'miss', 'despair', 50, QUIET), seen('b', 'celebration', 'joy', 50, LOUD)];
    expect(similarity(goal, goal2)).toBeGreaterThan(similarity(goal, joy));
    expect(similarity(goal, joy)).toBeGreaterThan(similarity(goal, miss));
    expect(contrast(goal, miss)).toBeGreaterThan(0.85);
    expect(contrast(goal, goal2)).toBeLessThan(0.1);
  });
  it('works from picture and sound alone when nobody has said what happens', () => {
    const [loud, loud2, quiet] = [moment('a', {}, LOUD), moment('b', {}, LOUD), moment('b', {}, QUIET)];
    expect(similarity(loud, loud2)).toBeGreaterThan(similarity(loud, quiet) + 0.4);
    expect(contrast(loud, quiet)).toBeGreaterThan(contrast(loud, loud2) + 0.4);
  });
});

describe('the plan', () => {
  const byId = new Map(library().map((m) => [m.id, m]));
  const neighbours = (clips: { momentId: string }[], relation: typeof similarity) => {
    const v = clips.slice(1).flatMap((c, i) => (i % 2 === 0 ? [relation(byId.get(clips[i]!.momentId)!, byId.get(c.momentId)!)] : []));
    return v.reduce((a, b) => a + b, 0) / v.length;
  };

  it('is a different video in each mode, from the same moments', () => {
    const [similar, opposite, chaotic] = MASHUP_MODES.map((m) => plan(m));
    expect(neighbours(similar!, similarity)).toBeGreaterThan(neighbours(opposite!, similarity) + 0.3);
    expect(neighbours(opposite!, contrast)).toBeGreaterThan(neighbours(similar!, contrast) + 0.3);
    // Chaos is made of more, shorter clips.
    expect(chaotic!.length).toBeGreaterThan(similar!.length);
    const average = (c: { durationMs: number }[]) => c.reduce((s, x) => s + x.durationMs, 0) / c.length;
    expect(average(chaotic!)).toBeLessThan(average(similar!) * 0.75);
    const orders = [similar!, opposite!, chaotic!].map((c) => c.map((x) => x.momentId).join());
    expect(new Set(orders).size).toBe(3);
  });

  it('holds in every mode, length, level and language: valid clips, on time, every video used', () => {
    for (const mode of MASHUP_MODES)
      for (const comedy of [1, 2, 3] as const)
        for (const targetMs of [8000, 15_000, 30_000])
          for (const language of VIDEO_LANGUAGES)
            for (const seed of [1, 2, 3]) {
              const clips = plan(mode, { comedy, targetMs, language, seed });
              const name = `${mode} ${comedy} ${targetMs} ${language} ${seed}`;
              expect(clips.length, name).toBeGreaterThanOrEqual(2);
              expect(clipsTotalMs(clips), name).toBeGreaterThan(targetMs - 600);
              // The length asked for can be all a plan allows: one millisecond more, and it can't be made.
              expect(clipsTotalMs(clips), name).toBeLessThanOrEqual(targetMs);
              expect(new Set(clips.map((c) => c.sourceId)).size, name).toBe(2);
              for (const { reason: _, ...c } of clips) {
                timelineClipSchema.parse(c);
                const m = byId.get(c.momentId)!;
                expect(c.fromMs, name).toBeGreaterThanOrEqual(m.startMs);
                expect(c.fromMs + sourceSpanMs(c), name).toBeLessThanOrEqual(m.endMs + 1);
                if (c.caption) expect(scriptOf(c.caption), `${name} "${c.caption}"`).toBe(VIDEO_LANGUAGE_META[language].script);
              }
              const captions = clips.map((c) => c.caption).filter(Boolean);
              expect(new Set(captions).size, name).toBe(captions.length);
              expect(captions.length, name).toBeGreaterThanOrEqual(2);
            }
  });

  it('says hope first and reality second when it goes for opposites', () => {
    const clips = plan('opposite');
    for (let i = 0; i + 1 < clips.length; i += 2) {
      const [a, b] = [byId.get(clips[i]!.momentId)!, byId.get(clips[i + 1]!.momentId)!];
      expect(['goal', 'celebration', 'miss', 'fan_reaction', 'coach_reaction', 'mistake']).toContain(a.category);
      expect(contrast(a, b)).toBeGreaterThan(0.5);
    }
    expect(['goal', 'celebration']).toContain(byId.get(clips[0]!.momentId)!.category);
  });

  it('comes back to a running joke in a longer chaotic video', () => {
    const clips = plan('chaotic', { targetMs: 20_000 });
    const joke = clips.findIndex((c) => c.reason === 'running_joke');
    expect(joke).toBeGreaterThan(1);
    expect(clips[joke]!.momentId).toBe(clips[0]!.momentId);
  });

  it('gives another arrangement for another seed, and the same one for the same', () => {
    expect(plan('chaotic', { seed: 1 })).toEqual(plan('chaotic', { seed: 1 }));
    const orders = new Set([1, 2, 3, 4, 5].map((seed) => JSON.stringify(plan('chaotic', { seed }).map((c) => [c.momentId, c.caption]))));
    expect(orders.size).toBeGreaterThan(2);
  });

  it('puts the creator’s own recordings where they do their job', () => {
    const talk = (id: string) => moment(id, { category: 'talking', startMs: 0, endMs: 4000, peakMs: 1500, transcript: id === 'me' ? 'No. Just no.' : '' });
    const sources: PlanSource[] = [film('a'), film('b'), ...(['reaction', 'intro', 'outro'] as const).map((role, i) => ({ id: ['me', 'hello', 'bye'][i]!, type: 'recording' as const, role, durationMs: 4000 }))];
    for (const mode of MASHUP_MODES) {
      const clips = plan(mode, { sources, moments: [...library(), talk('me'), talk('hello'), talk('bye')], targetMs: 24_000 });
      expect(clips[0]!.sourceId, mode).toBe('hello');
      expect(clips.at(-1)!.sourceId, mode).toBe('bye');
      const at = clips.findIndex((c) => c.sourceId === 'me');
      // Right after the most embarrassing thing in the video.
      const before = byId.get(clips[at - 1]!.momentId)!;
      expect(before.category, mode).toMatch(/mistake|miss/);
      // What was said is what it reads.
      expect(clips[at]!.caption).toBe('No. Just no.');
    }
  });

  it('makes something of very little: one moment, one source, only recordings, or nothing', () => {
    const one = moment('a');
    const twice = planMashup({ moments: [one], sources: [film('a')], mode: 'similar', comedy: 2, targetMs: 15_000, language: 'en', seed: 1 });
    expect(twice.map((c) => [c.momentId, c.speed])).toEqual([[one.id, 1], [one.id, 0.5]]);
    const single = library().filter((m) => m.sourceId === 'a');
    expect(plan('opposite', { moments: single, sources: [film('a')] }).length).toBeGreaterThanOrEqual(2);
    const mine = [moment('me'), moment('me')];
    expect(plan('chaotic', { moments: mine, sources: [{ ...film('me'), type: 'recording', role: 'reaction' }] })).toHaveLength(2);
    expect(plan('similar', { moments: [] })).toEqual([]);
    expect(plan('similar', { moments: library().map((m) => ({ ...m, hidden: true })) })).toEqual([]);
  });

  it('only captions what is known: no "miss" jokes about a moment nobody has labelled', () => {
    const labelled = new Set(Object.values(CATEGORY_LINES.en).flatMap((l) => l!.map(([, t]) => t)));
    const blind = library().map((m) => ({ ...m, evidence: 'signals' as const, category: 'other' as const, emotion: 'unknown' as const }));
    for (const seed of [1, 2, 3, 4, 5, 6]) for (const mode of MASHUP_MODES) for (const c of plan(mode, { moments: blind, seed, comedy: 3 })) expect(labelled.has(c.caption)).toBe(false);
    expect([1, 2, 3, 4, 5, 6].flatMap((seed) => plan('chaotic', { seed, comedy: 3 })).some((c) => labelled.has(c.caption))).toBe(true);
  });

  it('cuts around the heart of a moment', () => {
    expect(windowIn({ startMs: 1000, endMs: 9000, peakMs: 5000 }, 2000)).toBe(3800);
    expect(windowIn({ startMs: 1000, endMs: 9000, peakMs: 1200 }, 2000)).toBe(1000);
    expect(windowIn({ startMs: 1000, endMs: 9000, peakMs: 8900 }, 2000)).toBe(7000);
  });
});

describe('other moments for a place', () => {
  it('fit the clip before, by the mode; ones already used come last', () => {
    const moments = library();
    const goalA = moments.find((m) => m.sourceId === 'a' && m.category === 'goal')!;
    const clips = [{ momentId: goalA.id }, { momentId: moments[1]!.id }, { momentId: moments[2]!.id }];
    expect(alternatives(clips, 1, moments, 'similar')[0]).toMatchObject({ sourceId: 'b', category: 'goal' });
    expect(['miss', 'mistake']).toContain(alternatives(clips, 1, moments, 'opposite')[0]!.category);
    const last = alternatives(clips, 1, moments, 'similar').slice(-2).map((m) => m.id);
    expect(new Set(last)).toEqual(new Set([goalA.id, moments[2]!.id]));
  });
});

describe('ready-made captions', () => {
  it('fit, and are there in every language alike', () => {
    for (const lang of VIDEO_LANGUAGES) {
      const { script } = VIDEO_LANGUAGE_META[lang];
      const levels = (list: readonly (readonly [number, ...string[]])[] | undefined) => list?.map(([l]) => l);
      for (const all of [SIMILAR_PAIRS, OPPOSITE_PAIRS, CHAOS_LINES, CHAOS_ENDINGS]) {
        expect(levels(all[lang]), lang).toEqual(levels(all.en));
        for (const [, ...texts] of all[lang] as [number, ...string[]][]) for (const t of texts) {
          expect(t.length).toBeLessThanOrEqual(MAX_CLIP_CAPTION);
          expect(scriptOf(t), t).toBe(script);
        }
      }
      for (const c of Object.keys(CATEGORY_LINES.en) as MomentCategory[]) expect(levels(CATEGORY_LINES[lang][c]), `${lang} ${c}`).toEqual(levels(CATEGORY_LINES.en[c]));
      expect(levels(RECORDING_LINES[lang].reaction)).toEqual(levels(RECORDING_LINES.en.reaction));
      expect(AGAIN_LINES[lang].map(scriptOf)).toEqual([script, script]);
    }
    expect(MIN_CLIP_MS).toBe(1000);
  });
});
