import { describe, expect, it } from 'vitest';
import { linePlaces, plainLine, sayMs, speechParts, styleOf, ownLevelAt, saidChunks, UNDER_VOICE } from './commentary';
import { CLIP_EFFECTS, hitAtMs, PLAIN_CLIP, sourceAtMs, sourceSpanMs, speedAt, type TimelineClip, timelineProblem } from './mashup';
import { clipEndMs, replayOf, sayIdeas, suggested, trimEnd, trimStart } from './mashup-edit';
import { cameraAt, framing, markFromMs, markSvg, PUSH, spotUnder, REPLAY_LABEL, replaySvg } from './mashup-look';
import { VIDEO_LANGUAGES } from './languages';

const TALL = { w: 1080, h: 1920 };
const WIDE = { w: 1920, h: 1080 };
const clip = (o: Partial<TimelineClip> = {}): TimelineClip => ({ ...PLAIN_CLIP, id: 'c', sourceId: 's', momentId: 'm', fromMs: 5000, durationMs: 3000, ...o });

describe('the frame', () => {
  it('fills with the spot in the middle, as far as the picture goes', () => {
    const middle = framing(WIDE, TALL, 'fill', null);
    expect([Math.round(middle.w), Math.round(middle.h), middle.top]).toEqual([3413, 1920, 0]);
    expect(middle.spot).toEqual({ x: 0.5, y: 0.5 });
    expect(framing(WIDE, TALL, 'fill', { x: 0.7, y: 0.4 }).spot).toEqual({ x: expect.closeTo(0.5, 6), y: expect.closeTo(0.4, 6) });
    // At the very edge there is no more picture to show: the spot is off the middle.
    const edge = framing(WIDE, TALL, 'fill', { x: 0.98, y: 0.5 });
    expect(edge.left + TALL.w).toBeCloseTo(edge.w, 6);
    expect(edge.spot.x).toBeGreaterThan(0.9);
    const whole = framing(WIDE, TALL, 'fit', { x: 0.25, y: 0.5 });
    expect([whole.w, whole.left]).toEqual([1080, 0]);
    expect(whole.spot).toEqual({ x: 0.25, y: 0.5 });
  });
  it('finds the place in the picture that was tapped', () => {
    for (const fit of ['fill', 'fit'] as const)
      for (const spot of [{ x: 0.4, y: 0.5 }, { x: 0.62, y: 0.3 }]) {
        const f = framing(WIDE, TALL, fit, spot);
        expect(spotUnder(f, TALL, f.spot).x).toBeCloseTo(spot.x, 2);
        expect(spotUnder(f, TALL, f.spot).y).toBeCloseTo(spot.y, 2);
      }
    // Beside the picture is its edge.
    expect(spotUnder(framing(WIDE, TALL, 'fit', null), TALL, { x: 0.5, y: 0.01 }).y).toBe(0);
  });
});

describe('the camera', () => {
  const SPOT = { x: 0.8, y: 0.3 };
  it('never looks past the edge, whatever it does', () => {
    for (const effect of CLIP_EFFECTS)
      for (const spot of [SPOT, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.5, y: 0.5 }])
        for (let t = 0; t <= 3000; t += 20) {
          const { size, left, top } = cameraAt(clip({ effect, spot }), t, spot);
          expect(Math.min(left, top)).toBeGreaterThanOrEqual(-1e-9);
          expect(Math.max(left, top) + size).toBeLessThanOrEqual(1 + 1e-9);
        }
  });
  it('pushes in on the spot: slowly, at once, or as the picture holds', () => {
    const at = (effect: TimelineClip['effect'], ms: number, spot: TimelineClip['spot'] = SPOT) => cameraAt(clip({ effect, spot }), ms, SPOT).size;
    expect([at('zoom', 0), at('zoom', 3000)]).toEqual([1, expect.closeTo(1 / 1.3, 6)]);
    const hit = hitAtMs(clip({ effect: 'punch' }));
    expect([at('punch', hit - 10), at('punch', hit + 200)]).toEqual([1, 1 / (1 + PUSH.punch)]);
    expect([at('slowmo', 1300), at('slowmo', 3000)]).toEqual([1, 1 / (1 + PUSH.slowmo)]);
    expect([at('freeze', 2100), at('freeze', 2900), at('freeze', 2900, null)]).toEqual([1, 1 / (1 + PUSH.freeze), 1]);
    expect(at('none', 1500)).toBe(1);
    // It ends with the spot as near the middle as the edges let it.
    const end = cameraAt(clip({ effect: 'punch', spot: { x: 0.6, y: 0.5 } }), 3000, { x: 0.6, y: 0.5 });
    expect(end.left + end.size / 2).toBeCloseTo(0.6, 6);
  });
  it('jolts once and comes to rest', () => {
    const c = clip({ effect: 'shake' });
    const rest = cameraAt(c, 0, SPOT);
    const hit = hitAtMs(c);
    const swing = Math.max(...Array.from({ length: 30 }, (_, i) => Math.abs(cameraAt(c, hit + i * 10, SPOT).left - rest.left)));
    expect(swing).toBeGreaterThan(0.015);
    expect(Math.abs(cameraAt(c, 3000, SPOT).left - rest.left)).toBeLessThan(0.001);
  });
  it('draws a ring round a place and an arrow at it, inside the frame', () => {
    expect(markSvg('circle', TALL, SPOT)).toContain('<svg');
    expect(markSvg('arrow', TALL, { x: 0.05, y: 0.05 })).not.toContain('NaN');
    expect(markFromMs(clip({ effect: 'freeze' }))).toBe(2260);
    expect(markFromMs(clip())).toBe(300);
  });
});

describe('slow motion', () => {
  const c = clip({ effect: 'slowmo' });
  it('runs, then crawls, and uses up what it shows', () => {
    expect([speedAt(c, 100), speedAt(c, 2000)]).toEqual([1, 0.4]);
    expect(sourceSpanMs(c)).toBe(2010);
    expect(sourceAtMs(c, 1350)).toBe(5000 + 1350);
    expect(sourceAtMs(c, 3000)).toBe(5000 + 2010);
  });
  it('can be trimmed at both ends', () => {
    for (const by of [-800, 600]) expect(Math.abs(clipEndMs(trimStart(c, by)) - clipEndMs(c))).toBeLessThanOrEqual(2);
    expect(timelineProblem([trimEnd(c, 60_000, 9000)], new Map([['s', 9000]]))).toBeNull();
  });
});

describe('edits', () => {
  const m = { id: 'm', sourceId: 's', startMs: 4000, endMs: 10_000, peakMs: 7000, focus: { x: 0.2, y: 0.7 }, category: 'mistake', emotion: 'shock', description: '', tags: [], participants: [], transcript: '', comedy: 80, confidence: 90, evidence: 'ai', hidden: false, signals: { loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0.3, cuts: 0 } } as const;
  it('give a clip what suits its moment, striking at its heart', () => {
    const c = suggested(clip(), { ...m, tags: [], participants: [] }, 60_000);
    expect(c).toMatchObject({ effect: 'freeze', mark: 'circle', sound: 'boing', spot: { x: 0.2, y: 0.7 }, caption: '' });
    expect(clipEndMs(c)).toBe(7000);
  });
  it('show it again slowly, from the heart of the moment or from the end of the clip', () => {
    const r = replayOf(clip({ say: 'Hm', caption: 'Look', mark: 'circle' }), m, 60_000);
    expect(r).toMatchObject({ replay: true, speed: 0.5, say: '', caption: '', momentId: 'm' });
    expect(r.fromMs).toBeLessThan(7000);
    expect(r.fromMs + sourceSpanMs(r)).toBeGreaterThan(7000);
    expect(replayOf(clip({ momentId: null }), null, 60_000).fromMs + 1300).toBe(8000);
    expect(replayOf(clip({ fromMs: 0, durationMs: 1000 }), null, 1000).fromMs).toBe(0);
  });
  it('offer lines: about what is seen when it is known, answers for the one who answers', () => {
    const base = { by: 'a', style: 'deadpan', two: false, place: 'inside', language: 'en' } as const;
    expect(sayIdeas({ ...base, moment: m })[0]).toContain('mistake');
    expect(sayIdeas({ ...base, moment: { ...m, evidence: 'signals' } })[0]).not.toContain('mistake');
    expect(sayIdeas({ ...base, moment: null, two: true, by: 'b' })[0]).toBe('And yours needs a mirror. Start there.');
    expect(sayIdeas({ ...base, moment: null, place: 'last' })[0]).toBe('That concludes the evidence.');
  });
});

describe('lines', () => {
  it('are read with their pauses and their stress', () => {
    expect(speechParts('And here… is the *worst* one...')).toEqual([{ text: 'And here', strong: false }, { pauseMs: 450 }, { text: 'is the', strong: false }, { text: 'worst', strong: true }, { text: 'one', strong: false }]);
    expect(speechParts('…*…!*')).toEqual([]);
    expect(plainLine('Look at *yours*.')).toBe('Look at yours.');
    expect(sayMs('One… two')).toBeGreaterThan(sayMs('One two'));
    expect([styleOf('a', 'hype'), styleOf('b', 'hype')]).toEqual(['hype', 'deadpan']);
  });
  it('run on until somebody else speaks, faster if they must', () => {
    const clips = [0, 2000, 4000].map((startMs) => ({ startMs, endMs: startMs + 2000 }));
    expect(linePlaces(clips, [3000, null, 1000])).toEqual([{ startMs: 200, maxMs: 3850, tempo: 1, over: false }, null, { startMs: 4200, maxMs: 1650, tempo: 1, over: false }]);
    expect(linePlaces(clips, [2200, 1000, null])[0]).toMatchObject({ maxMs: 1850, over: false });
    expect(linePlaces(clips, [2200, 1000, null])[0]!.tempo).toBeCloseTo(1.189, 2);
    expect(linePlaces(clips, [null, null, 9000])[2]).toMatchObject({ tempo: 1.35, over: true });
    expect(linePlaces([], [])).toEqual([]);
  });
  it('are shown a few words at a time, for as long as they take to say', () => {
    const line = 'And here… is the *worst* first touch of the whole season. Remarkable, really.';
    const chunks = saidChunks(line, 5000);
    expect(chunks.map((c) => c.text).join(' ')).toBe(plainLine(line));
    expect(chunks.length).toBeGreaterThan(2);
    expect(Math.max(...chunks.map((c) => c.text.length))).toBeLessThanOrEqual(32);
    expect(chunks[0]!.fromMs).toBe(0);
    expect(chunks.at(-1)!.toMs).toBe(5000);
    chunks.slice(1).forEach((c, i) => expect(c.fromMs).toBe(chunks[i]!.toMs));
    expect(saidChunks('ይህ ኳስ የት እንደሄደ እንኳ ማንም አያውቅም፣ እመኑኝ', 3000).every((c) => c.text.length <= 24)).toBe(true);
    expect(saidChunks('…', 1000)).toHaveLength(1);
    expect(saidChunks('', 1000)).toEqual([]);
  });
  it('are heard over the clips, which make room for them and come back', () => {
    const spoken = [{ fromMs: 1000, toMs: 3000 }, { fromMs: 3100, toMs: 4000 }];
    expect([0, 799, 5000].map((t) => ownLevelAt(t, spoken))).toEqual([1, 1, 1]);
    expect([1000, 2000, 3050, 4000].map((t) => ownLevelAt(t, spoken) < 0.55)).toEqual([true, true, true, true]);
    expect(ownLevelAt(2000, spoken)).toBeCloseTo(UNDER_VOICE, 5);
    expect(ownLevelAt(2000, [])).toBe(1);
  });
});

describe('the replay sign', () => {
  it('is in the video’s language, in the corner', () => {
    expect(replaySvg({ w: 1080, h: 1920 }, 'en', 'Archivo Black')).toMatch(/viewBox="0 0 1080 1920".*font-family="Archivo Black".*>REPLAY</);
    expect(replaySvg({ w: 1920, h: 1080 }, 'am', 'Noto Sans Ethiopic')).toContain('>ድጋሚ<');
    for (const l of VIDEO_LANGUAGES) expect(replaySvg({ w: 1080, h: 1080 }, l, 'x')).toContain(`>${REPLAY_LABEL[l]}<`);
  });
});
