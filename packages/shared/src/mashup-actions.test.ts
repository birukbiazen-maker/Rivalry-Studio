import { describe, expect, it } from 'vitest';
import { linePlaces } from './commentary';
import { languageProblem, scriptOf, VIDEO_LANGUAGE_META, VIDEO_LANGUAGES } from './languages';
import { clipsTotalMs, MAX_CLIPS, type Moment, type MomentCategory, PLAIN_CLIP, type TimelineClip, timelineClipSchema, timelineProblem } from './mashup';
import { type EditContext, editMashup, ENDINGS, isDone, type MashupEdit } from './mashup-actions';
import { FORMAT_KEYS, readyFormat } from './mashup-formats';
import { ROASTS } from './mashup-lines';
import { planMashup } from './mashup-plan';
import type { PlanSource } from './mashup-slots';
import { lineLengths, readyMade } from './mashup-words';
import { ethiopicRatio } from './text';
import { computeTimeline } from './video';

let n = 0;
const moment = (sourceId: string, over: Partial<Moment> = {}, signals: Partial<Moment['signals']> = {}): Moment => {
  const at = 5000 + n++ * 6000;
  return {
    id: `${sourceId}${n}`, sourceId, startMs: at, endMs: at + 5000, peakMs: at + 3000, focus: { x: 0.3, y: 0.6 }, category: 'other', emotion: 'unknown', description: '', tags: [], participants: [], transcript: '',
    comedy: 50, confidence: 40, evidence: 'signals', hidden: false, ...over, signals: { loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0.3, cuts: 0, ...signals },
  };
};
const seen = (sourceId: string, category: MomentCategory, comedy: number) => moment(sourceId, { category, comedy, confidence: 85, evidence: 'ai' });
const labelled = () => {
  n = 0;
  return ['a', 'b'].flatMap((s) => [seen(s, 'goal', 40), seen(s, 'miss', 75), seen(s, 'celebration', 60), seen(s, 'coach_reaction', 80), seen(s, 'mistake', 90), seen(s, 'fan_reaction', 70), seen(s, 'referee', 30)]);
};
const measured = () => {
  n = 0;
  return ['a', 'b'].flatMap((s, k) => Array.from({ length: 5 }, (_, i) => moment(s, {}, { loudness: ((i * 3 + k) % 10) / 10, motion: ((i * 7 + k) % 10) / 10, pitch: ((i * 5 + k * 2) % 10) / 10, burst: (i % 4) / 4 })));
};
const film = (id: string): PlanSource => ({ id, type: 'upload', role: null, durationMs: 600_000 });
const me: PlanSource = { id: 'me', type: 'recording', role: 'reaction', durationMs: 600_000 };
const SOURCES = [film('a'), film('b')];

const ids = (clips: object[]) => clips.map((c, i) => ({ ...c, id: `c${i + 1}` }) as TimelineClip);
const start = (over: Partial<EditContext> & { targetMs?: number; planned?: 1 | 2 | 3 } = {}): EditContext => {
  const { targetMs = 15_000, planned = 1, ...o } = over;
  const moments = o.moments ?? labelled();
  const sources = o.sources ?? SOURCES;
  const base = { mode: 'similar', comedy: planned, voices: 'none', style: 'sarcastic', language: 'en', seed: 3, maxMs: 60_000, ...o, moments, sources } as const;
  const clips = o.clips ?? ids(planMashup({ ...base, targetMs }).map(({ reason: _, ...c }) => c));
  return { ...base, clips };
};
const plain = (clips: object[]) => JSON.stringify(clips.map((c) => Object.entries(c).sort(([a], [b]) => (a < b ? -1 : 1))));
const total = (clips: Parameters<typeof clipsTotalMs>[0]) => clipsTotalMs(clips) / 1000;
const kinds = (r: { notes: { what: string }[] }) => r.notes.map((x) => x.what);
const clip = (momentId: string, over: Partial<TimelineClip> = {}): TimelineClip => {
  const m = labelled().find((x) => x.id === momentId)!;
  return { ...PLAIN_CLIP, id: momentId, sourceId: m.sourceId, momentId, fromMs: m.startMs + 500, durationMs: 3000, ...over };
};

describe('changes asked for in a word', () => {
  it('always leave a timeline that can be made, and tell the truth about it', () => {
    const lengths = new Map([...SOURCES, me].map((s) => [s.id, s.durationMs]));
    const own = () => [moment('me', {}, { loudness: 0.9 }), moment('me')];
    for (const moments of [labelled(), measured(), [...labelled(), ...own()], [...measured(), ...own()]])
      for (const format of [null, ...FORMAT_KEYS])
        for (const seed of [1, 2]) {
          const sources = moments.some((m) => m.sourceId === 'me') ? [...SOURCES, me] : SOURCES;
          const f = format && readyFormat(format, 'en');
          const clips = ids(planMashup({ moments, sources, mode: 'opposite', comedy: 2, targetMs: 16_000, language: 'en', seed, format: f, voices: f?.voices ?? 'two', style: 'hype' }).map(({ reason: _, ...c }) => c));
          const o = start({ clips, moments, sources, planned: 2, voices: f?.voices ?? 'two', mode: 'opposite', seed });
          const one = clips[1]!.id;
          const all: MashupEdit[] = [
            { do: 'funnier', clip: null }, { do: 'funnier', clip: one }, { do: 'tone', comedy: 3 }, { do: 'tone', comedy: 1 }, ...ENDINGS.map((want) => ({ do: 'ending' as const, want })), { do: 'replace', clip: null }, { do: 'replace', clip: one },
            { do: 'react', after: null }, { do: 'react', after: one }, { do: 'shorten', clip: null }, { do: 'shorten', clip: one }, { do: 'length', seconds: 8 }, { do: 'length', seconds: 45 }, { do: 'remove', clip: one }, { do: 'move', clip: one, to: 0 },
            { do: 'replay', clip: one }, { do: 'add', moment: moments[0]!.id, to: 1 }, { do: 'change', clip: one, set: { effect: 'freeze', seconds: 2, speed: 0.5, mark: 'circle' } }, { do: 'remove', clip: 'nobody' },
            { do: 'lengthen', clip: null }, { do: 'lengthen', clip: one }, { do: 'voices', voices: 'none' }, { do: 'voices', voices: 'one' }, { do: 'voices', voices: 'two' }, { do: 'style', style: 'elder' }, { do: 'replay', clip: null }, { do: 'add', moment: null, want: 'goal', to: 0 },
          ];
          for (const edits of [...all.map((e) => [e]), [all[0]!, all[2]!, { do: 'ending', want: 'reaction' } as const, { do: 'length', seconds: 30 } as const]]) {
            const what = `${format} ${JSON.stringify(edits)}`;
            const r = editMashup(o, edits);
            expect(timelineProblem(r.clips, lengths), what).toBeNull();
            for (const c of r.clips) expect(timelineClipSchema.safeParse(c).success, `${what} ${JSON.stringify(timelineClipSchema.safeParse(c).error)}`).toBe(true);
            expect(r.clips.length, what).toBeGreaterThanOrEqual(2);
            expect(r.notes.length, what).toBeGreaterThan(0);
            // Something is said to be done exactly when something is different.
            const changed = plain(clips) !== plain(r.clips);
            expect(r.changed, what).toBe(changed);
            if (edits.length === 1 && !['tone', 'length', 'lengthen', 'shorten', 'move', 'voices', 'style'].includes(edits[0]!.do)) expect(r.notes.some(isDone), `${what} ${JSON.stringify(r.notes)}`).toBe(changed);
            for (const note of r.notes) if (note.n !== undefined && ['ending', 'replaced', 'reaction', 'replay', 'shortened'].includes(note.what)) expect(note.n, what).toBeLessThanOrEqual(r.clips.length);
          }
        }
  });

  it('gives another answer to the same question with another number, and the same with the same', () => {
    const o = start({ targetMs: 9000 });
    const swap = (seed: number) => editMashup({ ...o, seed }, [{ do: 'replace', clip: o.clips[1]!.id }]).clips[1]!.momentId;
    expect(swap(5)).toBe(swap(5));
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(swap)).size).toBeGreaterThan(1);
  });
});

describe('funnier', () => {
  it('sharpens a mild cut: effects, words and an instant replay', () => {
    const o = start({ planned: 1 });
    expect(o.clips.every((c) => c.effect === 'none')).toBe(true);
    const r = editMashup(o, [{ do: 'funnier', clip: null }]);
    expect(r.comedy).toBe(2);
    expect(kinds(r)).toEqual(expect.arrayContaining(['effects', 'replay']));
    expect(r.clips.filter((c) => c.effect !== 'none').length).toBeGreaterThan(o.clips.length / 2);
    expect(r.clips.filter((c) => c.replay)).toHaveLength(1);
  });
  it('leaves what somebody wrote alone', () => {
    const o = start({ clips: [clip('a2', { caption: 'My own words' }), clip('b9', { caption: 'Same energy' }), clip('a5', { caption: 'Told you', say: 'I said it myself.' })] });
    const r = editMashup(o, [{ do: 'funnier', clip: null }, { do: 'tone', comedy: 3 }]);
    expect(r.clips.find((c) => c.id === 'a2')!.caption).toBe('My own words');
    expect(r.clips.find((c) => c.id === 'a5')!.say).toBe('I said it myself.');
    expect(r.clips.find((c) => c.id === 'b9')!.caption).not.toBe('Same energy');
  });
  it('changes only the clip that was pointed at', () => {
    const o = start({ clips: [clip('a2'), clip('b9'), clip('a4')] });
    const r = editMashup(o, [{ do: 'funnier', clip: 'b9' }]);
    expect(r.clips.filter((c) => c.id === 'a2' || c.id === 'a4')).toEqual([o.clips[0], o.clips[2]]);
    const mine = r.clips.find((c) => c.id === 'b9')!;
    expect(mine.effect).not.toBe('none');
    expect(mine.caption).not.toBe('');
  });
});

describe('no mercy', () => {
  it('has somebody say it out loud, where there is room to', () => {
    const o = start({ targetMs: 20_000 });
    const r = editMashup(o, [{ do: 'tone', comedy: 3 }]);
    expect(r).toMatchObject({ comedy: 3, voices: 'one' });
    expect(r.clips.filter((c) => c.say).length).toBeGreaterThan(1);
    expect(r.notes.find((x) => x.what === 'lines')!.n).toBe(r.clips.filter((c) => c.say).length);
  });
  it('and back: light words again', () => {
    const o = start({ clips: [clip('a2', { caption: 'Homework' }), clip('b9', { caption: 'Copied homework' })], comedy: 3 });
    const r = editMashup(o, [{ do: 'tone', comedy: 1 }]);
    expect(r.clips.every((c) => readyMade(c.caption)?.level === 1)).toBe(true);
  });
});

describe('a better ending', () => {
  it('ends on the reaction that was asked for', () => {
    const o = start({ targetMs: 12_000 });
    const moments = new Map(o.moments.map((m) => [m.id, m]));
    const r = editMashup(o, [{ do: 'ending', want: 'reaction' }]);
    expect(moments.get(r.clips.at(-1)!.momentId!)!.category).toMatch(/reaction|celebration/);
    expect(r.notes.at(-1)).toMatchObject({ what: 'ending', n: r.clips.length });
  });
  it('ends on the creator’s own reaction when there is one', () => {
    const o = start({ moments: [...labelled(), moment('me', {}, { loudness: 0.9 })], sources: [...SOURCES, me], clips: [clip('a2'), clip('b9'), clip('a5', { role: 'punchline' })] });
    const r = editMashup(o, [{ do: 'ending', want: 'reaction' }]);
    expect(r.clips.at(-1)!.sourceId).toBe('me');
    expect(r.notes.at(-1)!.key).toBe('recording');
  });
  it('is another one every time it is asked', () => {
    let o = start({ targetMs: 12_000 });
    const ends = [o.clips.at(-1)!.momentId];
    for (const seed of [1, 2, 3]) {
      const r = editMashup({ ...o, seed }, [{ do: 'ending', want: 'funny' }]);
      expect(r.clips.at(-1)!.momentId).not.toBe(ends.at(-1));
      ends.push(r.clips.at(-1)!.momentId);
      o = { ...o, clips: ids(r.clips) };
    }
    expect(o.clips.filter((c) => c.role === 'punchline').length).toBe(1);
  });
  it('says so when nothing in the videos is what was asked for', () => {
    expect(kinds(editMashup(start({ moments: measured() }), [{ do: 'ending', want: 'penalty' }]))).toContain('no_match');
  });
});

describe('another moment for a clip', () => {
  it('puts words about it on it, not about the one before', () => {
    const o = start({ clips: [clip('a2'), clip('a1', { caption: 'Cancel the bus, we’re celebrating', say: 'A goal! They remembered how it works.' }), clip('b9')] });
    for (const seed of [1, 2, 3, 4, 5]) {
      const c = editMashup({ ...o, seed }, [{ do: 'replace', clip: 'a1' }]).clips[1]!;
      const about = [readyMade(c.caption)?.about, readyMade(c.say)?.about].filter((x) => x);
      const m = o.moments.find((x) => x.id === c.momentId)!;
      expect(m.id).not.toBe('a1');
      for (const a of about) expect(a).toBe(m.category);
    }
  });
  it('says when there is none', () => {
    const moments = labelled().filter((m) => ['a2', 'a5'].includes(m.id));
    expect(kinds(editMashup(start({ moments, clips: [clip('a2'), clip('a5')] }), [{ do: 'replace', clip: 'a2' }]))).toEqual(['no_other_moment']);
  });
});

describe('my reaction here', () => {
  const recorded = () => [...labelled(), moment('me', { transcript: 'No way' }, { loudness: 0.9 })];
  it('goes right after the clip that was pointed at, with what is said in it', () => {
    const r = editMashup(start({ moments: recorded(), sources: [...SOURCES, me], clips: [clip('a2'), clip('b9'), clip('a5')] }), [{ do: 'react', after: 'b9' }]);
    expect(r.clips.map((c) => c.sourceId)).toEqual(['a', 'b', 'me', 'a']);
    expect(r.clips[2]!.caption).toBe('No way');
    expect(r.notes).toEqual([{ what: 'reaction', n: 3 }]);
  });
  it('asks for a recording when there is none', () => {
    expect(kinds(editMashup(start(), [{ do: 'react', after: null }]))).toEqual(['no_recording']);
  });
});

describe('length', () => {
  it('gets as long as was asked for, up and down', () => {
    for (const from of [10_000, 20_000])
      for (const seconds of [8, 14, 24]) {
        const r = editMashup(start({ targetMs: from }), [{ do: 'length', seconds }]);
        expect(total(r.clips), `${from} → ${seconds}`).toBeGreaterThan(seconds - 0.3);
        expect(total(r.clips), `${from} → ${seconds}`).toBeLessThan(seconds + 0.3);
        expect(r.notes.at(-1)).toEqual({ what: 'length', n: seconds });
      }
  });
  it('stays inside what the plan allows, and says so', () => {
    const r = editMashup(start({ maxMs: 12_000 }), [{ do: 'length', seconds: 40 }]);
    expect(total(r.clips)).toBeLessThanOrEqual(12);
    expect(total(r.clips)).toBeGreaterThan(11.9);
    // Every length, from any cut.
    for (const targetMs of [6000, 9000, 15_000, 24_000]) for (const seconds of [5, 8, 10, 12, 15]) expect(total(editMashup(start({ targetMs, maxMs: 15_000 }), [{ do: 'length', seconds }]).clips), `${targetMs} to ${seconds}s`).toBeLessThanOrEqual(seconds);
    expect(r.notes[0]).toEqual({ what: 'plan_limit', n: 12 });
  });
  it('says how far the footage goes when it isn’t enough', () => {
    const moments = labelled().slice(0, 3);
    const r = editMashup(start({ moments, targetMs: 8000 }), [{ do: 'length', seconds: 60 }]);
    expect(kinds(r)).toContain('not_enough');
    expect(r.notes.find((x) => x.what === 'not_enough')!.n).toBe(Math.round(total(r.clips)));
  });
  it('one shorter clip keeps the heart of its moment', () => {
    const o = start({ clips: [clip('a2', { durationMs: 4500, fromMs: 11_100 }), clip('b9')] });
    const [c] = editMashup(o, [{ do: 'shorten', clip: 'a2' }]).clips;
    const m = o.moments.find((x) => x.id === 'a2')!;
    expect(c!.durationMs).toBe(2925);
    expect(c!.fromMs).toBeLessThan(m.peakMs);
    expect(c!.fromMs + c!.durationMs).toBeGreaterThan(m.peakMs);
  });
});

describe('who talks', () => {
  const said = (r: { clips: { say: string }[] }) => r.clips.filter((c) => c.say).length;
  it('brings in two who answer each other, one alone, and silence', () => {
    const o = start({ targetMs: 20_000 });
    const two = editMashup(o, [{ do: 'voices', voices: 'two' }]);
    expect(new Set(two.clips.filter((c) => c.say).map((c) => c.by))).toEqual(new Set(['a', 'b']));
    const next = { ...o, clips: ids(two.clips), voices: two.voices };
    const one = editMashup(next, [{ do: 'voices', voices: 'one' }]);
    expect(one.clips.every((c) => c.by === 'a')).toBe(true);
    expect(said(editMashup(next, [{ do: 'voices', voices: 'none' }]))).toBe(0);
  });
  it('has the ready-made lines said another way, and keeps written ones', () => {
    const o = start({ voices: 'one', clips: [clip('a2', { say: 'Very nice. Which team was that for?', durationMs: 4500 }), clip('b9', { say: 'Mine stays.', durationMs: 4500 })] });
    const r = editMashup(o, [{ do: 'style', style: 'elder' }]);
    expect(r.style).toBe('elder');
    expect(r.clips[0]!.say).not.toBe(o.clips[0]!.say);
    expect(r.clips[1]!.say).toBe('Mine stays.');
  });
});

describe('small changes', () => {
  it('refuses to leave fewer than two clips', () => {
    expect(kinds(editMashup(start({ clips: [clip('a2'), clip('b9')] }), [{ do: 'remove', clip: 'a2' }]))).toEqual(['too_few_clips']);
  });
  it('refuses more clips than a mashup can have', () => {
    const clips = Array.from({ length: MAX_CLIPS }, (_, i) => clip('a2', { id: `x${i}`, durationMs: 1000 }));
    expect(kinds(editMashup(start({ clips }), [{ do: 'replay', clip: 'x3' }]))).toEqual(['too_many_clips']);
  });
  it('calls clips by where they are in the end', () => {
    const o = start({ clips: [clip('a2'), clip('b9'), clip('a5')] });
    const r = editMashup(o, [{ do: 'replay', clip: 'a2' }, { do: 'shorten', clip: 'a5' }, { do: 'remove', clip: 'b9' }]);
    expect(r.notes).toEqual([{ what: 'replay', n: 2 }, { what: 'shortened', n: 3 }, { what: 'removed', n: 2 }]);
  });
  it('says the app’s own words in another language, and leaves a creator’s alone', () => {
    const before = [clip('a2', { caption: 'Expectation', say: ROASTS.en[0]![0] }), clip('b9', { caption: 'Round 2' }), clip('a5', { caption: 'My cousin did this' })];
    const r = editMashup(start({ clips: before, voices: 'one' }), [{ do: 'language', to: 'fr' }]);
    expect(r.clips.map((c) => c.caption)).toEqual(['L’attente', 'Round 2', 'My cousin did this']);
    expect(r.clips[0]!.say).toBe(ROASTS.fr[0]![0]);
    expect(r.notes).toEqual([{ what: 'language', key: 'fr' }, { what: 'own_words', n: 1 }]);
    // Nothing else about the clips is different, and going back gives the same words.
    expect(r.clips.map(({ caption: _, say: __, ...c }) => c)).toEqual(before.map(({ caption: _, say: __, ...c }) => c));
    const back = editMashup(start({ clips: r.clips as never, language: 'fr' }), [{ do: 'language', to: 'en' }]);
    expect(back.clips.map((c) => c.caption)).toEqual(before.map((c) => c.caption));
  });
  it('goes on in the new language', () => {
    for (const to of VIDEO_LANGUAGES) {
      const r = editMashup(start({ targetMs: 20_000 }), [{ do: 'language', to }, { do: 'tone', comedy: 3 }, { do: 'funnier', clip: null }]);
      const words = r.clips.flatMap((c) => [c.caption, c.say]).filter(Boolean);
      expect(words.length, to).toBeGreaterThan(4);
      for (const w of words) expect(scriptOf(w), w).toBe(VIDEO_LANGUAGE_META[to].script);
      expect(languageProblem(words.join('\n'), to), to).toBeNull();
      const places = linePlaces(computeTimeline(r.clips.map((c, i) => ({ id: `${i}`, durationMs: c.durationMs, transition: c.transition }))).entries, lineLengths(r.clips));
      expect(places.some((p) => p?.over), to).toBe(false);
    }
  });
  it('writes Amharic for an Amharic video', () => {
    const r = editMashup(start({ language: 'am', targetMs: 20_000 }), [{ do: 'tone', comedy: 3 }, { do: 'funnier', clip: null }]);
    const words = r.clips.flatMap((c) => [c.caption, c.say]).filter(Boolean);
    expect(words.length).toBeGreaterThan(4);
    expect(ethiopicRatio(words.join(' '))).toBeGreaterThan(0.9);
  });
});

describe('a plan that allows no longer videos', () => {
  it('makes room for what is added, and says why the rest got shorter', () => {
    const now = start({ clips: ['a1', 'a2', 'b8', 'b9'].map((m) => clip(m)), maxMs: 12_500 });
    const r = editMashup(now, [{ do: 'add', moment: 'a4', to: null }]);
    expect(r.clips).toHaveLength(5);
    expect(clipsTotalMs(r.clips)).toBeLessThanOrEqual(12_500);
    expect(r.notes).toEqual([{ what: 'added', n: 1 }, { what: 'plan_limit', n: 13 }]);
  });
});
