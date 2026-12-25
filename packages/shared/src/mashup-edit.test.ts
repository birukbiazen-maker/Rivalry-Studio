import { describe, expect, it } from 'vitest';
import { MAX_CLIP_CAPTION, MAX_CLIP_MS, MIN_CLIP_MS, type TimelineClip, timelineProblem } from './mashup';
import { captionIdeas, clipEndMs, clipOfMoment, clipOfSource, moveTo, restyle, slip, swapMoment, trimEnd, trimStart } from './mashup-edit';

const SOURCE = 20_000;
const clip = (o: Partial<TimelineClip> = {}): TimelineClip => ({ id: 'c', sourceId: 's', momentId: 'm', fromMs: 5000, durationMs: 3000, caption: 'Hello', transition: 'cut', speed: 1, effect: 'none', sound: 'none', volume: 1, fit: 'fill', role: 'setup', ...o });
const fits = (c: TimelineClip) => expect(timelineProblem([c], new Map([['s', SOURCE]]))).toBeNull();

describe('trimming', () => {
  it('moves the start and leaves the end on the same picture, at any speed', () => {
    expect(trimStart(clip(), 1000)).toMatchObject({ fromMs: 6000, durationMs: 2000 });
    expect(trimStart(clip(), -1000)).toMatchObject({ fromMs: 4000, durationMs: 4000 });
    for (const speed of [0.5, 1, 1.5, 2] as const) {
      const c = clip({ speed });
      for (const by of [-2000, -430, 700, 1500]) expect(Math.abs(clipEndMs(trimStart(c, by)) - clipEndMs(c))).toBeLessThanOrEqual(2);
    }
  });

  it('stops at the start and the end of the source, and at the shortest and longest clip', () => {
    expect(trimStart(clip(), -60_000)).toMatchObject({ fromMs: 0, durationMs: 8000 });
    expect(trimStart(clip(), 60_000).durationMs).toBe(MIN_CLIP_MS);
    expect(trimEnd(clip(), 60_000, SOURCE).durationMs).toBe(15_000);
    expect(trimEnd(clip({ fromMs: 0 }), 60_000, 90_000).durationMs).toBe(MAX_CLIP_MS);
    expect(trimEnd(clip(), -60_000, SOURCE).durationMs).toBe(MIN_CLIP_MS);
    fits(trimEnd(clip({ speed: 2 }), 60_000, SOURCE));
    fits(trimEnd(clip({ speed: 0.5, effect: 'freeze' }), 60_000, SOURCE));
  });

  it('shows another stretch, just as long', () => {
    expect(slip(clip(), 9000, SOURCE)).toMatchObject({ fromMs: 9000, durationMs: 3000 });
    expect(slip(clip(), 19_000, SOURCE).fromMs).toBe(17_000);
    expect(slip(clip(), -5, SOURCE).fromMs).toBe(0);
  });
});

describe('speed and effect', () => {
  it('keep the length when the source reaches, and shorten the clip when it doesn’t', () => {
    expect(restyle(clip(), { speed: 2 }, SOURCE)).toMatchObject({ speed: 2, durationMs: 3000, fromMs: 5000 });
    const late = restyle(clip({ fromMs: 17_000 }), { speed: 2 }, SOURCE);
    expect(late).toMatchObject({ fromMs: 17_000, durationMs: 1500 });
    fits(late);
    // Nothing left to run through: a second of it, from a little earlier.
    const end = restyle(clip({ fromMs: 18_900, durationMs: 1000 }), { speed: 2 }, SOURCE);
    expect(end).toMatchObject({ fromMs: 18_000, durationMs: 1000 });
    fits(end);
  });

  it('leave a second of movement before a freeze', () => {
    expect(restyle(clip({ durationMs: 1000 }), { effect: 'freeze' }, SOURCE).durationMs).toBe(1800);
  });
});

describe('clips of a moment', () => {
  const m = { id: 'x', sourceId: 's', startMs: 8000, endMs: 14_000, peakMs: 11_000 };
  it('sit around its heart, inside the source', () => {
    const c = clipOfMoment(m, SOURCE);
    expect(c).toMatchObject({ momentId: 'x', durationMs: 3500, fromMs: 8900, caption: '' });
    fits({ ...c, id: 'n' });
    const short = clipOfMoment({ ...m, startMs: 19_500, endMs: 19_900, peakMs: 19_700 }, SOURCE);
    expect(short.durationMs).toBe(MIN_CLIP_MS);
    fits({ ...short, id: 'n' });
    expect(clipOfSource('s', 2000)).toMatchObject({ momentId: null, fromMs: 0, durationMs: 2000 });
  });

  it('take a clip’s place and keep its length, look and words', () => {
    const before = clip({ effect: 'zoom', sound: 'boing', transition: 'wipe', speed: 1.5 });
    const after = swapMoment(before, m, SOURCE);
    expect(after).toEqual({ ...before, momentId: 'x', fromMs: after.fromMs });
    expect(after.fromMs).toBeGreaterThanOrEqual(m.startMs);
    fits(after);
    // A much shorter video: what there is of it.
    const tiny = swapMoment(clip({ durationMs: 6000 }), { ...m, startMs: 0, endMs: 2000, peakMs: 1000 }, 2000);
    expect(tiny).toMatchObject({ fromMs: 0, durationMs: 2000 });
  });
});

describe('order and words', () => {
  it('moves a clip to a place', () => {
    expect(moveTo(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveTo(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveTo(['a', 'b'], 0, 9)).toEqual(['b', 'a']);
    expect(moveTo(['a', 'b'], 7, 0)).toEqual(['a', 'b']);
  });

  it('offers lines about a moment only when somebody said what it is', () => {
    const base = { own: false, comedy: 3 as const, language: 'en' as const };
    const blind = captionIdeas({ ...base, moment: { category: 'miss', evidence: 'signals' } });
    expect(blind).not.toContain('The goalkeeper wasn’t even needed');
    expect(blind.length).toBeGreaterThan(5);
    expect(captionIdeas({ ...base, moment: { category: 'miss', evidence: 'creator' } })[0]).toBe('The goal is the big one with the net');
    expect(captionIdeas({ ...base, own: true, moment: null })[0]).toBe('Me, watching that');
    // Gentle stays gentle.
    expect(captionIdeas({ ...base, comedy: 1, moment: { category: 'miss', evidence: 'ai' } })).not.toContain('The ball has asked for a transfer');
    for (const language of ['en', 'am'] as const) for (const line of captionIdeas({ ...base, language, moment: null })) expect(line.length).toBeLessThanOrEqual(MAX_CLIP_CAPTION);
  });
});
