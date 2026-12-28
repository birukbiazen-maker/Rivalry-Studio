import { describe, expect, it } from 'vitest';
import { CHANT_MAX_MS, chantFromText, chantLineAt, chantMouth, chantMs, chantPaceIn, chantPlan, chantTimesIn, chantTrack, chantWords, clappingAt, COUNT_IN, handsApart, syllables } from './chant';
import { chantScene } from './chant-scripts';
import { CHANT_SCENES } from './constants';
import { DEFAULT_FAN } from './fan-look';
import { simPlaylist } from './fan-scripts';
import { lookBrand } from './look';
import { chantSchema, chantText, updateSceneSchema } from './schemas';
import { rivalOf, simFrameSvg } from './sim';
import { clapsAfter, shownLine } from './sim-chant';
import { chantCues, mixSoundTrack, simSoundCues, synthSound } from './sound';

const EN = { lines: [{ by: 'leader' as const, text: 'Who runs this city?' }, { by: 'crowd' as const, text: 'We do! We do!' }], pace: 'steady' as const, times: 1 };
const AM = { lines: [{ by: 'leader' as const, text: 'ማነው የበላይ?' }, { by: 'crowd' as const, text: 'እኛ ነን! እኛ ነን!' }], pace: 'fast' as const, times: 2 };
const brand = lookBrand({ primaryColor: '#F4C300', secondaryColor: '#000000', shortName: 'SGE' }, { primaryColor: '#7A3B12', secondaryColor: '#FFFFFF', shortName: 'COF' }, 'en');

describe('a chant on the beat', () => {
  it('counts syllables well enough to give each word its beats, in both languages', () => {
    expect([syllables('Who'), syllables('city?'), syllables('Forever'), syllables('together'), syllables('home')]).toEqual([1, 2, 3, 3, 1]);
    expect([syllables('እኛ'), syllables('ነን!'), syllables('ኢትዮጵያ')]).toEqual([2, 2, 5]);
  });

  it('keeps punctuation with its word', () => {
    expect(chantWords('We do !  We   do ?!')).toEqual(['We', 'do !', 'We', 'do ?!']);
    expect(chantWords('እኛ፡ነን ።')).toEqual(['እኛ', 'ነን ።']);
  });

  it('turns a narrator’s words into call and answer, or nothing when they are not to be shouted', () => {
    const lines = (t: string) => chantFromText(t).map((l) => `${l.by}: ${l.text}`);
    expect(lines('Who runs this city? We do! We do!')).toEqual(['leader: Who runs this city?', 'crowd: We do! We do!']);
    expect(lines('ማነው የበላይ? እኛ ነን! እኛ ነን!')).toEqual(['leader: ማነው የበላይ?', 'crowd: እኛ ነን! እኛ ነን!']);
    expect(lines('Here we go')).toEqual(['crowd: Here we go']);
    expect(lines('One. Two. Three. Four. Five.')).toEqual([]);
    expect(lines('Derby day, and the whole city has stopped breathing since breakfast.')).toEqual([]);
    expect(lines(' … ')).toEqual([]);
    // What it gives can always be saved.
    for (const t of ['Everybody everywhere remember! Tomorrow tomorrow tomorrow today! Everybody everywhere remember? Tomorrow tomorrow tomorrow!', 'Go!']) {
      const l = chantFromText(t);
      if (l.length) expect(chantSchema.safeParse({ lines: l, pace: chantPaceIn(l, CHANT_MAX_MS), times: 1 }).success).toBe(true);
    }
  });

  it('starts after the count-in, one bar for the call, one for the answer, and ends in clapping', () => {
    const plan = chantPlan(EN);
    expect(plan.lines.map((l) => [l.by, l.at, l.beats])).toEqual([['leader', COUNT_IN, 4], ['crowd', COUNT_IN + 4, 4]]);
    expect(plan.claps).toEqual([10, 11, 12, 12.5, 13]);
    expect(plan.beats).toBe(14);
  });

  it('claps out the crowd’s bar, but leaves the drum alone after a call', () => {
    const plan = chantPlan({ lines: [{ by: 'leader', text: 'Louder now' }, { by: 'crowd', text: 'Here we go' }, { by: 'crowd', text: 'Go go' }], pace: 'steady', times: 1 });
    // "Louder now" is 2 beats and is followed by 2 of drum; "Here we go" is 3 and a clap; "Go go" 2 and two claps, room enough to end on.
    expect(plan.lines.map((l) => l.at)).toEqual([2, 6, 10]);
    expect(plan.claps).toEqual([9, 12, 13]);
    expect(plan.beats).toBe(14);
  });

  it('puts every line on a bar and never two words at once, whatever is typed', () => {
    for (const text of ['Go', 'ጎል!', 'a b c d e f g h i j k l m n o p q r s t', 'አዲስ አበባ አዲስ አበባ አዲስ አበባ', 'Unbelievable internationalisation', '2026']) {
      const plan = chantPlan({ lines: [{ by: 'crowd', text }], pace: 'fast', times: 3 });
      let end = COUNT_IN;
      for (const l of plan.lines) {
        expect((l.at - COUNT_IN) % 4).toBe(0);
        for (const w of l.words) {
          expect(w.at).toBeGreaterThanOrEqual(end);
          end = w.at + w.beats;
        }
      }
      expect((plan.beats - COUNT_IN) % 4).toBe(0);
      expect(plan.claps.every((c) => !plan.lines.some((l) => c >= l.at && c < l.at + l.beats))).toBe(true);
    }
  });

  it('knows how long it is, how often it fits and how fast it must go', () => {
    expect(chantMs(EN)).toBe(Math.round(14 * 540) + 1600);
    expect(chantTimesIn(EN, 15600, 3)).toBe(1); // twice is 26 beats and the cheer: 15.64 s
    expect(chantTimesIn(EN, 15700, 3)).toBe(2);
    expect(chantTimesIn(EN, 1000, 3)).toBe(1);
    expect(chantPaceIn(EN.lines, 9200)).toBe('steady');
    expect(chantPaceIn(EN.lines, 7800)).toBe('fast');
    expect(chantPaceIn(EN.lines, 3000)).toBeNull();
  });
});

describe('the contract', () => {
  it('takes a chant with sensible defaults, and its words as one text', () => {
    const c = chantSchema.parse({ lines: [{ by: 'crowd', text: '  We do! ' }] });
    expect(c).toEqual({ lines: [{ by: 'crowd', text: 'We do!' }], pace: 'steady', times: 1 });
    expect(chantText(EN)).toBe('Who runs this city? We do! We do!');
    expect(updateSceneSchema.parse({ chant: null })).toEqual({ chant: null });
  });

  it('refuses one that is empty, wordless, or too long for a scene', () => {
    expect(chantSchema.safeParse({ lines: [] }).success).toBe(false);
    expect(chantSchema.safeParse({ lines: [{ by: 'crowd', text: '!!!' }] }).success).toBe(false);
    expect(chantSchema.safeParse({ lines: [{ by: 'villain', text: 'Boo' }] }).success).toBe(false);
    const long = { lines: Array.from({ length: 4 }, () => ({ by: 'crowd', text: 'go go go go go go go go go go go go' })) };
    expect(chantSchema.safeParse(long).success).toBe(false);
    // Once fits, three times does not.
    expect(chantMs(EN)).toBeLessThan(CHANT_MAX_MS);
    expect(chantSchema.safeParse({ ...EN, times: 3 }).success).toBe(false);
  });
});

describe('the track', () => {
  it('follows the drum from where the voices start, faster when they are sped up', () => {
    const t = chantTrack({ chant: EN, fromMs: 400, speed: 1.25 });
    expect(t.step).toBeCloseTo(0.432);
    expect(t.beats[0]).toBeCloseTo(0.4);
    expect(t.lines[1]!.words[0]!.from).toBeCloseTo(0.4 + 6 * 0.432);
    expect(t.end).toBeCloseTo(0.4 + 14 * 0.432);
    expect(t.drum).toBe(true);
  });

  it('opens the mouths of whoever shouts, on the beat', () => {
    const t = chantTrack({ chant: EN });
    const call = t.lines[0]!.words[1]!.from;
    expect(chantMouth(t, 'leader', call + 0.1)).toBeGreaterThan(0.7);
    expect(chantMouth(t, 'crowd', call + 0.1)).toBe(0);
    expect(chantMouth(t, 'crowd', t.lines[1]!.from + 0.1)).toBeGreaterThan(0.7);
    expect(chantMouth(t, 'leader', t.claps[0]!)).toBe(0);
  });

  it('brings hands together at every clap and apart between them', () => {
    const t = chantTrack({ chant: EN });
    for (const c of t.claps) expect(handsApart(t, c)).toBeCloseTo(0, 5);
    for (let i = 1; i < t.claps.length; i++) expect(handsApart(t, (t.claps[i - 1]! + t.claps[i]!) / 2)).toBeGreaterThan(0.95);
    expect(clappingAt(t, t.claps[1]! + 0.2)).toBe(true);
    expect(clappingAt(t, t.lines[0]!.from + 0.3)).toBe(false);
  });

  it('spreads the words over the creator’s own recording, with no drum over it', () => {
    const t = chantTrack({ chant: AM, fromMs: 200, recording: { durationMs: 4000, speech: null } });
    expect(t.drum).toBe(false);
    expect(t.claps).toEqual([]);
    expect(t.lines).toHaveLength(2); // once through
    expect(t.lines[0]!.from).toBeCloseTo(0.2);
    expect(t.lines[1]!.to).toBeCloseTo(4.2);
    expect(t.end).toBeCloseTo(4.2);
    const cues = chantCues(t, 6);
    expect(cues.some((c) => c.kind === 'drum' || c.kind === 'clap')).toBe(false);
  });
});

describe('the sounds', () => {
  it('drum on every beat, clap on every clap, a cheer at the end, all on the scene’s clock', () => {
    const t = chantTrack({ chant: EN, fromMs: 150 });
    const cues = chantCues(t, 9.5);
    expect(cues.filter((c) => c.kind === 'drum').map((c) => +c.t.toFixed(3))).toEqual([...t.beats, t.end].map((b) => +b.toFixed(3)));
    expect(cues.filter((c) => c.kind === 'clap').map((c) => c.t)).toEqual(t.claps);
    expect(cues.filter((c) => c.beat).every((c) => c.kind === 'drum' || c.kind === 'clap')).toBe(true);
    expect(cues.some((c) => c.kind === 'cheer' && c.t > t.end)).toBe(true);
    // The scene has them once: the drummer's own twice-a-second hits are not added on top.
    const all = simSoundCues(chantScene('terrace_drums', t, 9.5), 9.5);
    expect(all.filter((c) => c.kind === 'drum')).toHaveLength(15);
  });

  it('a stand’s clap is a short crack, not a click or a hiss', () => {
    const s = synthSound('clap');
    const power = (a: number, b: number) => s.slice(Math.round(a * 44100), Math.round(b * 44100)).reduce((x, v) => x + v * v, 0);
    expect(Math.max(...s.map(Math.abs))).toBeGreaterThan(0.4);
    expect(power(0, 0.08)).toBeGreaterThan(8 * power(0.12, 0.2));
    expect(mixSoundTrack([{ t: 0.1, kind: 'clap', gain: 1 }], 1).every((v) => Math.abs(v) <= 1)).toBe(true);
  });
});

describe('the drawing', () => {
  const at = (place: (typeof CHANT_SCENES)[number], T: number, o: { chant?: typeof EN | typeof AM; words?: boolean; W?: number; H?: number } = {}) => {
    const t = chantTrack({ chant: o.chant ?? EN, words: o.words ?? true });
    return { t, svg: simFrameSvg(chantScene(place, t, t.end + 1.3), T, o.W ?? 1080, o.H ?? 1920, brand, 's', { fan: DEFAULT_FAN }) };
  };

  it('plays in the stand and the street in place of their usual scripts', () => {
    const t = chantTrack({ chant: EN });
    for (const moment of CHANT_SCENES) {
      const parts = simPlaylist({ moment, beat: 0 }, 9000, null, null, t);
      expect(parts).toHaveLength(1);
      expect(parts[0]!.scene.chant).toBe(t);
      expect(parts[0]!.end).toBe(9);
    }
    // Elsewhere a chant is heard, not seen.
    expect(simPlaylist({ moment: 'screamer', beat: 1 }, 5000, null, null, t)[0]!.scene.chant).toBeUndefined();
    // The street has someone from the other side, for a friend's fan to play.
    expect(rivalOf(chantScene('street_party', t, 9))).toBe(0);
    expect(rivalOf(chantScene('terrace_drums', t, 9))).toBe(-1);
  });

  it('lights the words up one by one, in capitals, from the count-in on', () => {
    const lit = (svg: string) => (/<g data-chant[\s\S]*?<\/text><circle|<g data-chant[\s\S]*?<\/text><rect/.exec(svg)?.[0].match(/<tspan fill="#C6F432"/g) ?? []).length;
    const { t, svg } = at('terrace_drums', 0.2);
    expect(svg).toContain('WHO');
    expect(lit(svg)).toBe(0);
    t.lines[0]!.words.forEach((w, i) => expect(lit(at('terrace_drums', w.from + 0.05).svg)).toBe(i + 1));
    expect(at('terrace_drums', t.lines[1]!.from + 0.05).svg).toContain('data-chant="crowd"');
    expect(at('terrace_drums', t.end + 0.2).svg).not.toContain('data-chant');
    expect(at('terrace_drums', 0.2, { words: false }).svg).not.toContain('data-chant');
    expect(at('street_party', 0.2, { chant: AM }).svg).toContain('ማነው');
  });

  it('shows the claps that follow a line', () => {
    const t = chantTrack({ chant: EN });
    expect(clapsAfter(t, 0)).toHaveLength(0);
    expect(clapsAfter(t, 1)).toHaveLength(5);
    expect(shownLine(t, t.claps[4]!)).toBe(1);
    expect(chantLineAt(t, t.claps[4]!)).toBe(-1);
  });

  it('keeps the words inside the frame in every shape, even the longest', () => {
    const chant = { lines: [{ by: 'crowd' as const, text: 'Unbelievable internationalisation now yes' }], pace: 'fast' as const, times: 1 };
    for (const [W, H] of [[1080, 1920], [1080, 1080], [1920, 1080]] as const) {
      const { svg } = at('street_party', 1.5, { chant, W, H });
      const [, x, , w] = /data-chant[^>]*><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)"/.exec(svg)!.map(Number);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x! + w!).toBeLessThanOrEqual(W);
    }
  });

  it('never prints a broken number', () => {
    for (const place of CHANT_SCENES) for (let T = 0; T < 9; T += 0.37) expect(at(place, T).svg).not.toMatch(/NaN|Infinity|undefined/);
  });
});
