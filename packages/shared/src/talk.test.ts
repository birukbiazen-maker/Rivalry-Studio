import { describe, expect, it } from 'vitest';
import { expressionAt } from './sim-talk';
import {
  ASPECT_RATIOS,
  type AspectRatio,
  braidsFor,
  defaultVideoSettings,
  dimensionsFor,
  type LookBrand,
  lineAt,
  linesFromText,
  loudnessOf,
  MAX_LINES,
  MAX_LINE_CHARS,
  mouthAt,
  rivalVoice,
  type SceneLine,
  sceneLinesSchema,
  simFrameSvg,
  simPlaylist,
  simSoundCues,
  SPEECH_RATE,
  spreadLines,
  TALK_SCENES,
  TALK_TAIL_MS,
  talkEnd,
  talkMs,
  talkScene,
  talkTrack,
} from './index';

const EN: SceneLine[] = [
  { speaker: 'villain', text: 'This year the trophy is ours.' },
  { speaker: 'hero', text: 'You said that last year. A spider lives in your cabinet!' },
  { speaker: 'villain', text: 'She is our longest-serving player.' },
];
const AM: SceneLine[] = [
  { speaker: 'villain', text: 'ዘንድሮ ዋንጫው የኛ ነው።' },
  { speaker: 'hero', text: 'አምናም ብላችሁ ነበር፤ ካቢኔው ውስጥ ሸረሪት አለች!' },
];
/** The longest lines the editor takes. */
const LONG: SceneLine[] = [
  { speaker: 'hero', text: 'W'.repeat(18) + ' ' + 'wonderful '.repeat(8).trim() },
  { speaker: 'villain', text: 'ተቀናቃኞቻችን '.repeat(10).trim().slice(0, MAX_LINE_CHARS) },
];
const brand = (language: 'en' | 'am'): LookBrand => ({ home: '#C8102E', away: '#132257', homeLabel: 'ARS', awayLabel: 'SPU', language });
/** The size of each frame at full quality. */
const SHAPES = (Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((a) => [a, dimensionsFor(a, 1080)] as const);

/** 0 = silence, 1 = a voice, for `parts` of [seconds, loud?]. */
const sound = (parts: [number, boolean][], rate = 8000) => {
  const out: number[] = [];
  for (const [secs, loud] of parts) for (let i = 0; i < secs * rate; i++) out.push(loud ? 0.4 * Math.sin((2 * Math.PI * 200 * i) / rate) : 0);
  return Float32Array.from(out);
};

describe('who speaks when', () => {
  it('reads loudness from the sound: one digit per step, quiet as 0', () => {
    const l = loudnessOf(sound([[1, true], [1, false], [1, true]]), 8000);
    expect(l).toHaveLength(3 * SPEECH_RATE);
    expect(l.slice(2, SPEECH_RATE - 2)).toMatch(/^[7-9]+$/);
    expect(l.slice(SPEECH_RATE + 1, 2 * SPEECH_RATE - 1)).toMatch(/^0+$/);
  });

  it('hears where one recording changes speaker: at the pause nearest to where it should', () => {
    // Equal lines, but the first was read slowly: the pause is at 2.6 s of 4, not in the middle.
    const spans = spreadLines(['one two three four', 'one two three four'], 4, loudnessOf(sound([[2.6, true], [0.4, false], [1, true]]), 8000), SPEECH_RATE);
    expect(spans[0]!.to).toBeGreaterThan(2.4);
    expect(spans[1]!.from).toBeGreaterThan(2.8);
    expect(spans[1]!.from).toBeLessThan(3.2);
  });

  it('opens a mouth with the sound, on the scene’s clock and at the speed the voice plays', () => {
    const speech = { rate: SPEECH_RATE, loudness: loudnessOf(sound([[1, true], [0.3, false], [1.7, true]]), 8000), spans: [{ fromMs: 0, toMs: 1000 }, { fromMs: 1300, toMs: 3000 }] };
    const track = talkTrack({ lines: AM, durationMs: 4000, voiceMs: 3000, speech, voiceFromMs: 400, speed: 1.25 });
    expect(track.lines.map((l) => [l.from, l.to])).toEqual([[0.4, expect.closeTo(1.2, 5)], [expect.closeTo(1.44, 5), expect.closeTo(2.8, 5)]]);
    expect(lineAt(track, 0.2)).toBe(-1);
    expect(lineAt(track, 0.8)).toBe(0);
    expect(lineAt(track, 2)).toBe(1);
    expect(mouthAt(track, 0.1)).toBe(0);
    expect(mouthAt(track, 0.8)).toBeGreaterThan(0.4);
    expect(mouthAt(track, 1.33)).toBeLessThan(0.2);
    expect(mouthAt(track, 3.5)).toBe(0);
    expect(talkEnd(track)).toBeCloseTo(2.8, 5);
  });

  it('still talks without a voice-over, at a talking pace, with time for the last reaction', () => {
    const track = talkTrack({ lines: EN, durationMs: 9000 });
    expect(talkEnd(track)).toBeLessThan(9 * 0.9);
    track.lines.forEach((l, i) => {
      expect(l.to).toBeGreaterThan(l.from);
      if (i) expect(l.from).toBeGreaterThanOrEqual(track.lines[i - 1]!.to);
    });
    const open = Array.from({ length: 40 }, (_, i) => mouthAt(track, track.lines[0]!.from + (i / 40) * (track.lines[0]!.to - track.lines[0]!.from)));
    expect(Math.max(...open)).toBeGreaterThan(0.5);
    expect(new Set(open.map((o) => o.toFixed(1))).size).toBeGreaterThan(3); // moves, not just hangs open
  });

  it('knows how long a conversation needs; an Ethiopic letter takes longer to say', () => {
    expect(talkMs([{ text: 'a'.repeat(26) }])).toBeGreaterThan(2000 + TALK_TAIL_MS);
    expect(talkMs([{ text: 'አ'.repeat(26) }])).toBeGreaterThan(talkMs([{ text: 'a'.repeat(26) }]));
  });
});

describe('the two voices', () => {
  it('gives the rival a free voice of the other kind, or the one chosen', () => {
    const d = defaultVideoSettings('en');
    expect(rivalVoice(d, 'en')).toBe('storyteller_en');
    expect(rivalVoice({ ...d, voiceId: 'storyteller_en' }, 'en')).toBe('commentator_en');
    expect(rivalVoice({ ...d, voiceId: 'commentator_am' }, 'am')).toBe('storyteller_am');
    expect(rivalVoice({ ...d, voiceId: 'my_voice' }, 'am')).toBe('commentator_am');
    expect(rivalVoice({ ...d, rivalVoiceId: 'commentator_en' }, 'en')).toBe('commentator_en');
  });

  it('draws a character like the voice they speak with; a saved voice says nothing about looks', () => {
    const d = defaultVideoSettings('en');
    expect(braidsFor(d, 'en')).toEqual(['villain']);
    expect(braidsFor({ ...d, voiceId: 'storyteller_en' }, 'en')).toEqual(['hero']);
    expect(braidsFor({ ...d, voiceId: 'my_voice' }, 'en')).toEqual([]);
  });
});

describe('a narration as a conversation', () => {
  it('takes the sentences in turns, the fan last, without losing or cutting words', () => {
    expect(linesFromText('We won it? Not yet. Any minute now!')).toEqual([
      { speaker: 'hero', text: 'We won it?' },
      { speaker: 'villain', text: 'Not yet.' },
      { speaker: 'hero', text: 'Any minute now!' },
    ]);
    expect(linesFromText('ደርሰናል? ገና ነን።').map((l) => l.text)).toEqual(['ደርሰናል?', 'ገና ነን።']);
    // Numbers and pauses don't end a sentence.
    expect(linesFromText('It is 2.5 metres high; still, it flew over')).toEqual([{ speaker: 'hero', text: 'It is 2.5 metres high; still, it flew over' }]);
    expect(linesFromText('  …  ')).toEqual([]);
  });

  it('always fits the limits', () => {
    for (const text of ['a'.repeat(400), 'One. Two. Three. Four. Five. Six.', `${'b'.repeat(150)}. Short one.`]) {
      const lines = linesFromText(text);
      expect(sceneLinesSchema.safeParse(lines).success, text.slice(0, 20)).toBe(true);
      expect(lines.length).toBeLessThanOrEqual(MAX_LINES);
      expect(lines.at(-1)!.speaker).toBe('hero');
    }
  });
});

describe('talking scenes', () => {
  /** The bubbles on a frame, from their outline. */
  const bubbles = (svg: string, k: number) =>
    [...svg.matchAll(/data-bubble="(\w+)"[^>]*><path d="M([\d.-]+) ([\d.-]+) H[\d.-]+ Q([\d.-]+) [\d.-]+ [\d.-]+ [\d.-]+ V[\d.-]+ Q[\d.-]+ ([\d.-]+)/g)].map((m) => ({ who: m[1], left: +m[2]! - 34 * k, top: +m[3]!, right: +m[4]!, bottom: +m[5]! }));

  it('are seen talking everywhere, the whole bubble inside the frame, in every shape and both languages', () => {
    for (const place of TALK_SCENES)
      for (const [shape, { width: W, height: H }] of SHAPES)
        for (const [language, lines] of [['en', EN], ['am', AM], ['en', LONG]] as const) {
          const track = talkTrack({ lines: [...lines], durationMs: 9000 });
          const scene = talkScene(place, track, 9);
          track.lines.forEach((l) => {
            for (const at of [0.3, 0.6, 0.95]) {
              const svg = simFrameSvg(scene, l.from + (l.to - l.from) * at, W, H, brand(language), 'seed');
              const where = `${place} ${shape} ${language} ${l.text.slice(0, 12)} ${at}`;
              const boxes = bubbles(svg, Math.min(W, H) / 1000);
              expect(boxes.map((b) => b.who), where).toEqual([l.speaker]);
              const b = boxes[0]!;
              expect(b.left, where).toBeGreaterThanOrEqual(0);
              expect(b.top, where).toBeGreaterThanOrEqual(0);
              expect(b.right, where).toBeLessThanOrEqual(W);
              expect(b.bottom, where).toBeLessThan(H * 0.8);
              expect(svg, where).not.toMatch(/ opacity="/); // the renderer can't draw it
              expect(svg, where).not.toMatch(/NaN|undefined/);
              expect(svg).toContain(language === 'am' ? 'ምናባዊ ትዕይንት' : 'SIMULATION');
            }
          });
        }
  });

  it('move the speaker’s mouth and leave the other’s shut', () => {
    const track = talkTrack({ lines: EN, durationMs: 9000 });
    const scene = talkScene('sofa_scream', track, 9);
    const l = track.lines[0]!;
    const at = Array.from({ length: 20 }, (_, i) => l.from + ((i + 0.5) / 20) * (l.to - l.from));
    expect(Math.max(...at.map((t) => expressionAt(track, 'villain', 'normal', t).mouth ?? 0))).toBeGreaterThan(0.5);
    expect(at.map((t) => expressionAt(track, 'hero', 'normal', t).mouth).every((m) => m === null)).toBe(true);
    // And it is on the drawing: an open mouth while they speak.
    const wide = at.reduce((best, t) => (mouthAt(track, t) > mouthAt(track, best) ? t : best));
    expect(simFrameSvg(scene, wide, 1080, 1080, brand('en'), 's')).toContain('fill="#4A1416"');
  });

  it('can do without bubbles', () => {
    const track = talkTrack({ lines: EN, durationMs: 9000, bubbles: false });
    expect(simFrameSvg(talkScene('pundit_desk', track, 9), 2, 1080, 1920, brand('en'), 's')).not.toContain('data-bubble');
  });

  it('play as one scene of the scene’s length, with sound; other places keep their own action', () => {
    const track = talkTrack({ lines: EN, durationMs: 9000 });
    for (const moment of TALK_SCENES) {
      const parts = simPlaylist({ moment, beat: 0, camera: 'match' }, 9000, null, track);
      expect(parts).toHaveLength(1);
      expect(parts[0]!.end).toBe(9);
      expect(parts[0]!.scene.talk).toBe(track);
      expect(simSoundCues(parts[0]!.scene, 9).length).toBeGreaterThan(0);
    }
    expect(simPlaylist({ moment: 'penalty_miss', beat: 1, camera: 'match' }, 9000, null, track).every((p) => !p.scene.talk)).toBe(true);
  });

  it('hang the fan’s banner inside the minibus too', () => {
    const track = talkTrack({ lines: EN, durationMs: 9000 });
    const svg = simFrameSvg(talkScene('minibus_ride', track, 9), 1, 1080, 1080, brand('en'), 's', { banner: { href: 'data:image/png;base64,AAAA', aspect: 1.5 } });
    expect(svg).toContain('data:image/png;base64,AAAA');
  });
});
