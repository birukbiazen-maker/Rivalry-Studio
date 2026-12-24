import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FAN,
  FAN_BEARDS,
  FAN_BOTTOMS,
  FAN_GLASSES,
  FAN_HAIR,
  FAN_HEADWEAR,
  FAN_SCENES,
  FAN_TOPS,
  fanHeadSvg,
  fanPortraitSvg,
  fanStageSvg,
  FAN_STAGE_S,
  HAIR_COLOURS,
  HEADWEAR_COLOURS,
  lookBrand,
  type MyFan,
  myFanSchema,
  parseFan,
  PITCH_MOMENTS,
  randomFan,
  rivalOf,
  simFrameSvg,
  simSceneOf,
  SKIN_TONES,
  TALK_SCENES,
  talkScene,
  talkTrack,
} from './index';

const club = { primaryColor: '#F4C300', secondaryColor: '#000000', shortName: 'SGE' };
const rival = { primaryColor: '#7A3B12', secondaryColor: '#FFFFFF', shortName: 'COF' };
const brand = lookBrand(club, rival, 'en');
/** Someone nobody else in a scene can be mistaken for. */
const FAN: MyFan = { ...DEFAULT_FAN, skin: 'tone2', hair: 'afro', hairColour: 'henna', glasses: 'round', headwear: 'none', top: 'hoodie', bottoms: 'khaki' };
const HENNA = HAIR_COLOURS.henna;
/** The tags of a drawing open and close in order (the renderer refuses anything else). */
function wellFormed(svg: string) {
  const open: string[] = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)([^<>]*?)(\/?)>/g)) {
    if (m[1]) {
      if (open.pop() !== m[2]) return false;
    } else if (!m[4]) open.push(m[2]!);
  }
  return open.length === 0 && !/NaN|undefined|null/.test(svg);
}

describe('my fan', () => {
  it('draws every choice, each different from the others, at every moment of the show', () => {
    const variants: MyFan[] = [
      ...(Object.keys(SKIN_TONES) as MyFan['skin'][]).map((skin) => ({ ...DEFAULT_FAN, skin })),
      ...FAN_HAIR.map((hair) => ({ ...DEFAULT_FAN, hair })),
      ...(Object.keys(HAIR_COLOURS) as MyFan['hairColour'][]).map((hairColour) => ({ ...DEFAULT_FAN, hairColour })),
      ...FAN_BEARDS.map((beard) => ({ ...DEFAULT_FAN, beard })),
      ...FAN_GLASSES.map((glasses) => ({ ...DEFAULT_FAN, glasses })),
      ...FAN_HEADWEAR.map((headwear) => ({ ...DEFAULT_FAN, headwear })),
      ...(Object.keys(HEADWEAR_COLOURS) as MyFan['headwearColour'][]).map((headwearColour) => ({ ...DEFAULT_FAN, headwear: 'cap' as const, headwearColour })),
      ...FAN_TOPS.map((top) => ({ ...DEFAULT_FAN, top })),
      ...FAN_BOTTOMS.map((bottoms) => ({ ...DEFAULT_FAN, bottoms })),
      { ...DEFAULT_FAN, scarf: false },
    ];
    for (const v of variants) {
      expect(myFanSchema.parse(v)).toEqual(v);
      for (const T of [0, 2.4, 4.1, 6, 7.5, FAN_STAGE_S * 3 + 1]) expect(wellFormed(fanStageSvg(v, T, 300, 300, brand)), JSON.stringify(v)).toBe(true);
      expect(wellFormed(fanPortraitSvg(v, 256, '#F4C300'))).toBe(true);
    }
    const drawn = new Map(variants.map((v) => [JSON.stringify(v), fanStageSvg(v, 0.5, 300, 300, brand)]));
    expect(new Set(drawn.values()).size).toBe(drawn.size);
  });

  it('plays the lead on their side in every scene, and nobody else changes', () => {
    for (const moment of [...PITCH_MOMENTS, ...FAN_SCENES]) {
      for (const beat of [0, 1, 2] as const) {
        if (beat && (FAN_SCENES as readonly string[]).includes(moment)) continue;
        const scene = simSceneOf({ moment, beat });
        const t = 1.6;
        const svg = simFrameSvg(scene, t, 540, 960, brand, 'seed', { fan: FAN });
        const without = simFrameSvg(scene, t, 540, 960, brand, 'seed');
        expect(wellFormed(svg), `${moment} ${beat}`).toBe(true);
        const ours = scene.actors.some((a) => a.role === 'hero' || a.role === 'heroKeeper') || !!scene.vehicle;
        // One fan: an afro is a cloud of circles, drawn once.
        const afros = svg.split(`r="31" fill="${HENNA}"`).length - 1;
        expect(afros, `${moment} ${beat}`).toBe(ours ? 1 : 0);
        if (!ours) expect(svg).toBe(without);
        expect(without).not.toContain(HENNA);
        // Without a fan of their own, a video is drawn exactly as before.
        expect(simFrameSvg(scene, t, 540, 960, brand, 'seed', { fan: null })).toBe(without);
      }
    }
  });

  it('does the talking: the same mouth and words, under their own hair, with the bubble clear of it', () => {
    const lines = [{ speaker: 'hero' as const, text: 'We own this city.' }, { speaker: 'villain' as const, text: 'Only the car park.' }];
    for (const place of TALK_SCENES) {
      const track = talkTrack({ lines, durationMs: 6000, braids: ['hero', 'villain'] });
      const at = (fan: MyFan | null) => simFrameSvg(talkScene(place, track, 6), 0.9, 1080, 1920, brand, 'seed', { fan, badge: false });
      const svg = at(FAN);
      expect(svg.split(HENNA).length).toBeGreaterThan(3);
      expect(svg).toContain('We own');
      // The bubble starts higher over an afro than over short hair.
      const bubbleTop = (s: string) => Math.min(...[...s.slice(s.lastIndexOf('<rect')).matchAll(/y="([\d.]+)"/g)].map((m) => Number(m[1])));
      expect(bubbleTop(svg)).toBeLessThan(bubbleTop(at({ ...FAN, hair: 'short' })));
    }
  });

  it('wears the video’s club, not a colour of its own: kit on the pitch, suit at the desk, club colours elsewhere', () => {
    const goal = simSceneOf({ moment: 'screamer', beat: 2 });
    const pitch = (fan: MyFan) => simFrameSvg(goal, 1, 540, 540, brand, 'seed', { fan });
    // Clothes and caps stay off the pitch…
    expect(pitch({ ...FAN, headwear: 'cap', top: 'habesha', bottoms: 'skirt', scarf: true })).toBe(pitch({ ...FAN, headwear: 'none', scarf: false }));
    // …a headscarf doesn't, and comes with long sleeves and leggings.
    const covered = pitch({ ...FAN, headwear: 'headscarf', headwearColour: 'teal' });
    expect(covered).toContain(HEADWEAR_COLOURS.teal);
    expect(covered).not.toContain(HENNA);
    expect(covered.split('stroke="#262A33"').length - 1).toBeGreaterThanOrEqual(4);
    // Every top shows the club's colour, so the two sides always read apart.
    for (const top of FAN_TOPS) {
      const own = fanStageSvg({ ...DEFAULT_FAN, top, scarf: false }, 0.2, 300, 300, { ...brand, home: '#123456' });
      expect(own.split('#123456').length, top).toBeGreaterThan(fanStageSvg({ ...DEFAULT_FAN, top, scarf: false }, 0.2, 300, 300, { ...brand, home: '#654321' }).split('#123456').length);
    }
  });

  it('hides hair a headscarf covers, and a bun under a hat', () => {
    const head = (o: Partial<MyFan>) => fanHeadSvg({ ...DEFAULT_FAN, hairColour: 'blonde', ...o }, '', '#F4C300', '#14161A');
    for (const hair of FAN_HAIR) expect(head({ hair, headwear: 'headscarf' })).not.toContain(HAIR_COLOURS.blonde);
    expect(head({ hair: 'bun' })).toContain('r="13"');
    expect(head({ hair: 'bun', headwear: 'beanie' })).not.toContain('r="13"');
    expect(head({ hair: 'bald' })).not.toContain(HAIR_COLOURS.blonde);
  });

  it('reads a saved fan strictly: only our own choices, never text of someone’s', () => {
    expect(parseFan(DEFAULT_FAN)).toEqual(DEFAULT_FAN);
    expect(parseFan(null)).toBeNull();
    expect(parseFan({ ...DEFAULT_FAN, skin: '"/><script>' })).toBeNull();
    expect(parseFan({ ...DEFAULT_FAN, hair: undefined })).toBeNull();
    expect(parseFan({ ...DEFAULT_FAN, name: 'x' })).toEqual(DEFAULT_FAN);
  });

  it('surprises with a valid fan every time, keeping the voice chosen', () => {
    let n = 1;
    const r = () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const fan = randomFan('female', r);
      expect(myFanSchema.parse(fan)).toEqual(fan);
      expect(fan.voice).toBe('female');
      seen.add(JSON.stringify(fan));
    }
    expect(seen.size).toBeGreaterThan(280);
    expect(new Set([...seen].map((s) => (JSON.parse(s) as MyFan).hair)).size).toBe(FAN_HAIR.length);
  });
});

describe('a friend’s fan', () => {
  /** The friend: a blonde afro nobody else has. */
  const FRIEND: MyFan = { ...FAN, skin: 'tone6', hairColour: 'blonde', glasses: 'none', top: 'hoodie' };
  const afrosOf = (svg: string, colour: string) => svg.split(`r="31" fill="${colour}"`).length - 1;

  it('plays the rival’s lead in every scene that has one, beside the creator’s own fan, and nobody else changes', () => {
    for (const moment of [...PITCH_MOMENTS, ...FAN_SCENES]) {
      for (const beat of [0, 1, 2] as const) {
        if (beat && (FAN_SCENES as readonly string[]).includes(moment)) continue;
        const scene = simSceneOf({ moment, beat });
        const at = `${moment} ${beat}`;
        const draw = (o: { fan?: MyFan | null; friend?: MyFan | null }) => simFrameSvg(scene, 1.6, 540, 960, brand, 'seed', o);
        const svg = draw({ fan: FAN, friend: FRIEND });
        expect(wellFormed(svg), at).toBe(true);
        const theirs = scene.actors.some((a) => a.role === 'villain' || a.role === 'villainKeeper');
        const ours = scene.actors.some((a) => a.role === 'hero' || a.role === 'heroKeeper') || !!scene.vehicle;
        expect(afrosOf(svg, HAIR_COLOURS.blonde), at).toBe(theirs ? 1 : 0);
        expect(afrosOf(svg, HENNA), at).toBe(ours ? 1 : 0);
        // Without a friend, a video is drawn exactly as before.
        expect(draw({ fan: FAN, friend: null })).toBe(draw({ fan: FAN }));
        if (!theirs) expect(svg).toBe(draw({ fan: FAN }));
      }
    }
  });

  it('is one person through a whole moment: the same player on the rival side in every beat', () => {
    for (const moment of PITCH_MOMENTS) {
      const leads = ([0, 1, 2] as const).map((beat) => {
        const scene = simSceneOf({ moment, beat });
        return scene.actors[rivalOf(scene)];
      });
      expect(new Set(leads.flatMap((a) => (a ? [`${a.role}${a.cast}`] : []))).size, moment).toBe(1);
    }
  });

  it('argues back: their mouth and words under their own hair, with the bubble clear of it', () => {
    const lines = [{ speaker: 'villain' as const, text: 'Only the car park.' }, { speaker: 'hero' as const, text: 'We own this city.' }];
    for (const place of TALK_SCENES) {
      const track = talkTrack({ lines, durationMs: 6000 });
      const at = (friend: MyFan) => simFrameSvg(talkScene(place, track, 6), 0.9, 1080, 1920, brand, 'seed', { fan: FAN, friend, badge: false });
      const svg = at(FRIEND);
      expect(svg).toContain('Only the');
      expect(svg).toContain(HAIR_COLOURS.blonde);
      expect(svg).toContain(HENNA);
      const bubbleTop = (s: string) => Math.min(...[...s.slice(s.lastIndexOf('<rect')).matchAll(/y="([\d.]+)"/g)].map((m) => Number(m[1])));
      expect(bubbleTop(svg)).toBeLessThan(bubbleTop(at({ ...FRIEND, hair: 'short' })));
    }
  });

  it('wears the rival club’s colours, never the creator’s club', () => {
    // Both designs the same: the two sides are told apart by their clubs alone.
    const scene = simSceneOf({ moment: 'sofa_scream', beat: 0 });
    const draw = (away: string) => simFrameSvg(scene, 1, 540, 540, { ...brand, away }, 'seed', { fan: FAN, friend: FAN });
    expect(draw('#123456').split('#123456').length).toBeGreaterThan(draw('#654321').split('#123456').length);
  });
});
