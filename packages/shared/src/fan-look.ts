/**
 * My fan: the cartoon supporter a person designs once, who then plays the lead on their
 * side in every animated scene. Choices only (tones, styles, colours of ours), no pictures
 * and no names, so it stays a cartoon and never anyone's photo. Club colours are never
 * chosen here: they come from each video's club.
 *
 * Drawn in a figure's own units (feet at y = 0, the head a circle of 27 at (0, −178),
 * facing right), so it moves with every pose of the engine (sim.ts).
 */
import { z } from 'zod';
import { LOOK_COLOURS } from './look';

const { ink: INK } = LOOK_COLOURS;

export const SKIN_TONES = { tone1: '#F2CDAC', tone2: '#DDAF88', tone3: '#C48F66', tone4: '#A66E4A', tone5: '#8A5A3B', tone6: '#6E4529', tone7: '#52331F', tone8: '#3A2416' } as const;
export type SkinTone = keyof typeof SKIN_TONES;
export const HAIR_COLOURS = { black: '#1B1D22', dark_brown: '#432C1D', brown: '#74502F', henna: '#9C4122', blonde: '#D8A84C', grey: '#A9AEB5' } as const;
export type HairColour = keyof typeof HAIR_COLOURS;
/** `shuruba`: braided back in rows, loose at the shoulders. */
export const FAN_HAIR = ['short', 'fade', 'curls', 'afro', 'shuruba', 'locs', 'bun', 'long', 'bald'] as const;
export type FanHair = (typeof FAN_HAIR)[number];
export const FAN_BEARDS = ['none', 'stubble', 'moustache', 'goatee', 'full'] as const;
export type FanBeard = (typeof FAN_BEARDS)[number];
export const FAN_GLASSES = ['none', 'round', 'square', 'shades'] as const;
export type FanGlasses = (typeof FAN_GLASSES)[number];
/** `netela`: the white cotton shawl with a woven border. */
export const FAN_HEADWEAR = ['none', 'cap', 'beanie', 'kufi', 'headscarf', 'netela'] as const;
export type FanHeadwear = (typeof FAN_HEADWEAR)[number];
/** Headwear colours; `club` follows the video's club. */
export const HEADWEAR_COLOURS = { club: null, white: '#F6F3EC', black: '#2A2E38', sand: '#D8B98A', rose: '#D9798F', teal: '#1F8A8A' } as const;
export type HeadwearColour = keyof typeof HEADWEAR_COLOURS;
/** Headwear with a colour to choose (a netela is white, its border the club's). */
export const COLOURED_HEADWEAR: readonly FanHeadwear[] = ['cap', 'beanie', 'kufi', 'headscarf'];
/** Off the pitch. Every one shows the club's colour, so the two sides always read apart. `habesha`: white cotton with a woven band. */
export const FAN_TOPS = ['shirt', 'hoodie', 'jacket', 'habesha'] as const;
export type FanTop = (typeof FAN_TOPS)[number];
export const FAN_BOTTOMS = ['jeans', 'black', 'khaki', 'skirt'] as const;
export type FanBottoms = (typeof FAN_BOTTOMS)[number];
/** Whose voice new videos start with: a built-in man's or woman's voice, or the creator's own saved one. */
export const FAN_VOICES = ['male', 'female', 'mine'] as const;
export type FanVoice = (typeof FAN_VOICES)[number];

const oneOf = <T extends string>(o: Record<T, unknown>) => z.enum(Object.keys(o) as [T, ...T[]]);
export const myFanSchema = z.object({
  skin: oneOf(SKIN_TONES),
  hair: z.enum(FAN_HAIR),
  hairColour: oneOf(HAIR_COLOURS),
  beard: z.enum(FAN_BEARDS),
  glasses: z.enum(FAN_GLASSES),
  headwear: z.enum(FAN_HEADWEAR),
  headwearColour: oneOf(HEADWEAR_COLOURS),
  top: z.enum(FAN_TOPS),
  bottoms: z.enum(FAN_BOTTOMS),
  scarf: z.boolean(),
  voice: z.enum(FAN_VOICES),
});
export type MyFan = z.infer<typeof myFanSchema>;

/** Where designing starts. */
export const DEFAULT_FAN: MyFan = { skin: 'tone5', hair: 'short', hairColour: 'black', beard: 'none', glasses: 'none', headwear: 'none', headwearColour: 'club', top: 'shirt', bottoms: 'jeans', scarf: true, voice: 'male' };

/** A saved fan, read from the database; anything else is no fan. */
export const parseFan = (v: unknown): MyFan | null => myFanSchema.nullable().catch(null).parse(v ?? null);

const pickOne = <T>(xs: readonly T[], r: () => number) => xs[Math.floor(r() * xs.length) % xs.length]!;
/** A fan at random, for "Surprise me" (the voice stays the person's choice). Beards and braids go with anyone. */
export function randomFan(voice: FanVoice, r: () => number = Math.random): MyFan {
  const headwear = r() < 0.5 ? 'none' : pickOne(FAN_HEADWEAR, r);
  return {
    skin: pickOne(Object.keys(SKIN_TONES) as SkinTone[], r),
    hair: pickOne(FAN_HAIR, r),
    hairColour: r() < 0.6 ? 'black' : pickOne(Object.keys(HAIR_COLOURS) as HairColour[], r),
    beard: headwear === 'headscarf' || r() < 0.6 ? 'none' : pickOne(FAN_BEARDS, r),
    glasses: r() < 0.6 ? 'none' : pickOne(FAN_GLASSES, r),
    headwear,
    headwearColour: pickOne(Object.keys(HEADWEAR_COLOURS) as HeadwearColour[], r),
    top: pickOne(FAN_TOPS, r),
    bottoms: pickOne(FAN_BOTTOMS, r),
    scarf: r() < 0.6,
    voice,
  };
}

/* ---------------------------------------------------------------- drawing */

const f = (n: number) => n.toFixed(1);
/** A cloud of circles with one outline round them all: curls, an afro. */
const cloud = (points: [number, number, number][], fill: string) =>
  `${points.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${INK}" stroke="${INK}" stroke-width="7"/>`).join('')}${points.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"/>`).join('')}`;
const around = (cx: number, cy: number, radius: number, r: number, from: number, to: number, n: number): [number, number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    return [cx + radius * Math.cos(a), cy + radius * Math.sin(a), r];
  });
/** A thick rounded strand: a braid or a loc. */
const strand = (d: string, w: number, colour: string) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 5}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round"/>`;

/** Lighter lines on dark hair, darker ones on light hair, so braids and locs read. */
const grain = (hair: HairColour) => (hair === 'black' || hair === 'dark_brown' ? '#6B5442' : INK);

const CROWN = 'M-26 -186 Q-22 -210 2 -208 Q26 -208 26 -186 Q12 -198 -4 -196 Q-18 -196 -26 -186 Z';
const SLEEK = 'M-27 -182 Q-28 -210 0 -210 Q28 -210 27 -182 Q16 -200 0 -200 Q-16 -200 -27 -182 Z';

/** Hair behind the head (`back`), over it (`front`), and beside the face under a hat (`sides`). */
function hairSvg(fan: MyFan): { back: string; front: string; sides: string } {
  const c = HAIR_COLOURS[fan.hairColour];
  const line = grain(fan.hairColour);
  const over = (d: string) => `<path d="${d}" fill="${c}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
  const sides = `<path d="M-26 -190 L-26 -174 M26 -190 L26 -178" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M-26 -190 L-26 -174 M26 -190 L26 -178" stroke="${c}" stroke-width="5" stroke-linecap="round"/>`;
  switch (fan.hair) {
    case 'short':
      return { back: '', front: over(CROWN), sides };
    case 'fade':
      return { back: '', front: `<path d="M-27 -180 Q-28 -198 -20 -204 L-18 -190 Z M27 -184 Q28 -198 21 -204 L20 -192 Z" fill="${c}" fill-opacity="0.45"/>${over('M-22 -192 L-22 -217 Q0 -225 23 -217 L24 -193 Q10 -200 -2 -199 Q-14 -199 -22 -192 Z')}`, sides: '' };
    case 'curls':
      return { back: '', front: cloud([...around(0, -189, 25, 9, 192, 348, 8), [-9, -207, 9], [9, -207, 9], [0, -204, 8]], c), sides };
    case 'afro': {
      const back = `${cloud(around(0, -192, 29, 14, 155, 385, 10), c)}<circle cx="0" cy="-194" r="31" fill="${c}"/>`;
      return { back, front: `<path d="M-26 -184 Q-24 -214 0 -214 Q24 -214 26 -184 Q14 -200 0 -199 Q-14 -200 -26 -184 Z" fill="${c}"/>`, sides: '' };
    }
    case 'shuruba': {
      const plait = (x: number, dx: number) => `${strand(`M${x} -190 q${dx} 26 ${f(dx * 0.7)} 58`, 9, c)}<path d="M${x} -186 q${dx} 26 ${f(dx * 0.7)} 52" fill="none" stroke="${line}" stroke-width="4" stroke-dasharray="3 7" stroke-linecap="round"/>`;
      const back = `${plait(-24, -9)}${plait(-15, -8)}${plait(24, 9)}`;
      return { back, front: `${over(CROWN)}<path d="M-16 -204 Q-12 -198 -13 -194 M-5 -207 Q-2 -202 -3 -197 M7 -207 Q9 -202 9 -197 M17 -202 Q18 -198 18 -193" fill="none" stroke="${line}" stroke-width="3" stroke-linecap="round"/>`, sides: '' };
    }
    case 'locs': {
      const loc = (x: number, dx: number, len: number) => strand(`M${x} -192 q${dx} ${f(len * 0.5)} ${f(dx * 0.8)} ${len}`, 8, c);
      const back = `${loc(-20, -10, 40)}${loc(-26, -8, 32)}${loc(22, 10, 38)}${loc(27, 7, 28)}`;
      return { back, front: `${[-20, -10, 0, 10, 20].map((x) => strand(`M${f(x * 0.55)} -211 Q${f(x * 1.1)} -210 ${f(x * 1.25)} -${f(200 - Math.abs(x) * 0.4)}`, 9, c)).join('')}`, sides: '' };
    }
    case 'bun':
      return { back: `<circle cx="-7" cy="-215" r="13" fill="${c}" stroke="${INK}" stroke-width="4"/>`, front: over(SLEEK), sides };
    case 'long':
      return {
        back: `<path d="M-28 -188 Q-37 -152 -33 -126 Q-22 -118 -13 -128 L-13 -170 L15 -170 L15 -128 Q23 -118 33 -126 Q37 -152 28 -188 Z" fill="${c}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
        front: over('M-28 -178 Q-29 -210 0 -210 Q29 -210 28 -178 Q21 -194 3 -202 Q-19 -196 -28 -178 Z'),
        sides: '',
      };
    default:
      return { back: '', front: `<path d="M-10 -198 Q-2 -203 7 -200" fill="none" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="4" stroke-linecap="round"/>`, sides: '' };
  }
}

/** A beard under the mouth (`base`, before the face) and a moustache over it (`lip`). The mouth keeps clear skin round it, so it reads. */
function beardSvg(fan: MyFan, skin: string): { base: string; lip: string } {
  const c = HAIR_COLOURS[fan.hairColour];
  const lip = `<path d="M-11 -167 Q-5 -174 2 -170 Q9 -174 15 -167 Q8 -166 2 -167.5 Q-4 -166 -11 -167 Z" fill="${c}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>`;
  const jaw = 'M-26.5 -176 Q-28 -148 0 -147 Q28 -148 26.5 -176 Q22 -167 15 -168.5 Q2 -172 -11 -168.5 Q-20 -166 -26.5 -176 Z';
  switch (fan.beard) {
    case 'stubble':
      return { base: `<path d="${jaw}" fill="${c}" fill-opacity="0.32"/>`, lip: '' };
    case 'moustache':
      return { base: '', lip };
    case 'goatee':
      return { base: `<path d="M-9 -158 Q-8 -146 2 -146 Q12 -146 13 -158 Q2 -152 -9 -158 Z" fill="${c}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`, lip };
    case 'full':
      return { base: `<path d="${jaw}" fill="${c}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><ellipse cx="2" cy="-162" rx="14" ry="7.5" fill="${skin}"/>`, lip };
    default:
      return { base: '', lip: '' };
  }
}

function glassesSvg(kind: FanGlasses): string {
  if (kind === 'none') return '';
  const arms = `<path d="M-19 -182 L-26 -184 M22 -182 L26 -184" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`;
  if (kind === 'shades')
    return `${arms}<path d="M-20 -189 L24 -189 L22 -177 Q19 -170 12 -171 Q5 -172 3 -181 L1 -181 Q-1 -172 -8 -171 Q-16 -170 -18 -177 Z" fill="#2C4A7C" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><path d="M-14 -185 l6 0 M8 -185 l6 0" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="2.5" stroke-linecap="round"/>`;
  const lens = (x: number) => (kind === 'round' ? `<circle cx="${x}" cy="-181" r="10" fill="#FFFFFF" fill-opacity="0.22" stroke="${INK}" stroke-width="3.5"/>` : `<rect x="${x - 10}" y="-190" width="20" height="17" rx="4" fill="#FFFFFF" fill-opacity="0.22" stroke="${INK}" stroke-width="3.5"/>`);
  return `${arms}${lens(-9)}${lens(12)}`;
}

/** The border of a netela: the club's colour with little woven steps. */
const tibeb = (d: string, club: string, w: number) => `<path d="${d}" fill="none" stroke="${club}" stroke-width="${w}"/><path d="${d}" fill="none" stroke="#E9B949" stroke-width="${f(w * 0.4)}" stroke-dasharray="4 4"/>`;

function headwearSvg(fan: MyFan, kind: FanHeadwear, club: string, trim: string, onPitch: boolean): { behind: string; over: string } {
  const c = HEADWEAR_COLOURS[fan.headwearColour] ?? club;
  const mark = fan.headwearColour === 'club' ? trim : club;
  const shape = (d: string, fill = c) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>`;
  switch (kind) {
    case 'cap':
      return { behind: '', over: `${shape('M-28 -191 Q-29 -218 0 -218 Q28 -218 28 -193 Q0 -200 -28 -191 Z')}${shape('M6 -199 Q34 -205 50 -194 Q36 -191 26 -193 Q16 -195 6 -193 Z')}<circle cx="0" cy="-218" r="3.5" fill="${INK}"/><path d="M-4 -211 l8 0 l-4 8 Z" fill="${mark}"/>` };
    case 'beanie':
      return { behind: '', over: `<circle cx="0" cy="-222" r="8" fill="${mark}" stroke="${INK}" stroke-width="4"/>${shape('M-27 -196 Q-26 -221 0 -221 Q26 -221 27 -196 Z')}<rect x="-30" y="-201" width="60" height="13" rx="6" fill="${mark}" stroke="${INK}" stroke-width="4"/>` };
    case 'kufi':
      return { behind: '', over: `${shape('M-26 -191 L-23 -212 Q0 -219 23 -212 L26 -191 Q0 -200 -26 -191 Z')}<path d="M-22 -200 Q0 -208 22 -200" fill="none" stroke="${mark}" stroke-width="4" stroke-dasharray="5 5"/>` };
    case 'headscarf':
      // Round the head and over the shoulders; the face shows in the opening. For playing, it fits close, clear of the number.
      if (onPitch) return { behind: shape('M-33 -178 Q-34 -214 0 -214 Q34 -214 33 -178 Q32 -158 24 -144 Q12 -136 0 -137 Q-12 -136 -24 -144 Q-32 -158 -33 -178 Z'), over: '' };
      return { behind: shape('M-33 -178 Q-34 -214 0 -214 Q34 -214 33 -178 Q33 -158 40 -134 Q20 -116 0 -118 Q-20 -116 -40 -134 Q-33 -158 -33 -178 Z'), over: `<path d="M-26 -144 Q0 -130 30 -146" fill="none" stroke="${INK}" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>` };
    case 'netela':
      return {
        behind: '',
        over: `${shape('M-31 -184 Q-33 -217 1 -217 Q35 -217 33 -182 Q33 -156 42 -128 L23 -118 Q28 -150 25 -182 Q20 -204 0 -204 Q-20 -204 -25 -182 Q-28 -150 -23 -118 L-42 -128 Q-33 -156 -31 -184 Z', '#FBF9F4')}${tibeb('M-40 -132 L-24 -124 M40 -132 L24 -124', club, 7)}${tibeb('M-27 -192 Q-22 -208 0 -208 Q22 -208 27 -192', club, 4)}`,
      };
    default:
      return { behind: '', over: '' };
  }
}

/**
 * The fan's head: `face` (eyes and mouth) comes from the engine, so it talks and reacts like
 * anyone's. On the pitch only a headscarf is worn; caps and shawls stay in the stands.
 */
export function fanHeadSvg(fan: MyFan, face: string, club: string, trim: string, onPitch = false): string {
  const skin = SKIN_TONES[fan.skin];
  const kind: FanHeadwear = onPitch && fan.headwear !== 'headscarf' ? 'none' : fan.headwear;
  const hair = hairSvg(fan);
  const beard = beardSvg(fan, skin);
  const wear = headwearSvg(fan, kind, club, trim, onPitch);
  const glasses = glassesSvg(fan.glasses);
  if (kind === 'headscarf')
    return `${wear.behind}<ellipse cx="2" cy="-177" rx="23" ry="25" fill="${skin}" stroke="${INK}" stroke-width="4"/>${beard.base}${face}${beard.lip}${glasses}${wear.over}`;
  const hat = kind === 'cap' || kind === 'beanie' || kind === 'kufi';
  // A hat sits on the hair: what falls behind and beside the head still shows, a bun doesn't. A shawl covers all but the front.
  return `${kind === 'netela' || (hat && fan.hair === 'bun') ? '' : hair.back}<circle cx="0" cy="-178" r="27" fill="${skin}" stroke="${INK}" stroke-width="4.5"/>${hat ? hair.sides : hair.front}${beard.base}${face}${beard.lip}${glasses}${wear.over}`;
}

/** How high the fan's head reaches with their hair and hat, in figure units (a speech bubble stays above it). */
export function fanHeadTop(fan: MyFan): number {
  if (fan.headwear === 'headscarf' || fan.headwear === 'netela') return 220;
  if (fan.hair === 'afro') return 236;
  if (fan.headwear === 'beanie') return 232;
  if (fan.headwear !== 'none') return 220;
  return fan.hair === 'bun' ? 230 : fan.hair === 'fade' ? 226 : 216;
}

/** Long sleeves and leggings, under a kit or a club shirt. */
export const BASE_LAYER = '#262A33';
export const BOTTOM_COLOURS: Record<FanBottoms, string> = { jeans: '#33507F', black: '#262A33', khaki: '#B0935F', skirt: '#33304F' };

type P2 = readonly [number, number];
/** The smallest shape around some points (for cloth over legs). */
function hull(points: P2[]): P2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (xs: P2[]) => {
    const out: P2[] = [];
    for (const x of xs) {
      while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, x) <= 0) out.pop();
      out.push(x);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
}
/** A long skirt over the legs, whatever they do: standing, sitting, dancing. */
export function skirtSvg(legs: readonly (readonly [P2, P2])[], colour: string): string {
  const pts: P2[] = [[-21, -72], [21, -72]];
  for (const [knee, foot] of legs) {
    const hem = [foot[0], Math.min(foot[1] - 12, foot[1] - 12)] as const;
    pts.push([knee[0] - 12, knee[1]], [knee[0] + 12, knee[1]], [hem[0] - 13, hem[1]], [hem[0] + 13, hem[1]]);
  }
  return `<polygon points="${hull(pts).map((p) => `${f(p[0])},${f(p[1])}`).join(' ')}" fill="${colour}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>`;
}

/** What the fan wears off the pitch: the colours of the body and sleeves (null: bare arms), and what is drawn on the chest. */
export function fanTop(fan: MyFan, club: string, trim: string): { body: string; sleeves: string | null; waist: string | null; chest: string } {
  const outline = `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`;
  switch (fan.top) {
    case 'hoodie':
      return {
        body: club,
        sleeves: club,
        waist: null,
        chest: `<path d="M-26 -149 Q0 -128 26 -149 Q14 -158 0 -157 Q-14 -158 -26 -149 Z" fill="${club}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M-26 -149 Q0 -128 26 -149 Q14 -158 0 -157 Q-14 -158 -26 -149 Z" fill="${INK}" fill-opacity="0.22"/><path d="M-6 -139 L-7 -122 M7 -139 L8 -124" stroke="${trim}" stroke-width="3" stroke-linecap="round"/><path d="M-14 -86 L-10 -103 L10 -103 L14 -86" fill="none" ${outline}/>`,
      };
    case 'jacket':
      return { body: club, sleeves: '#3A3F4D', waist: null, chest: `<path d="M-12 -122 L12 -122" stroke="${trim}" stroke-width="6"/><path d="M-24 -150 L-7 -150 L-12 -80 L-20 -80 Z M24 -150 L7 -150 L12 -80 L20 -80 Z" fill="#3A3F4D" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>` };
    case 'habesha':
      return { body: '#FBF9F4', sleeves: '#FBF9F4', waist: '#FBF9F4', chest: `<path d="M-6 -150 L6 -150 L5 -108 L-5 -108 Z" fill="${club}" ${outline}/><path d="M0 -146 L0 -110" stroke="#E9B949" stroke-width="4" stroke-dasharray="4 4"/><path d="M-20 -84 L20 -84" stroke="${club}" stroke-width="7"/><path d="M-19 -84 L19 -84" stroke="#E9B949" stroke-width="3" stroke-dasharray="4 4"/>` };
    default:
      return { body: club, sleeves: fan.headwear === 'headscarf' ? BASE_LAYER : null, waist: null, chest: `<path d="M-20 -120 L20 -120" stroke="${trim}" stroke-width="6" stroke-linecap="round"/>` };
  }
}

/** The club scarf round the neck, one end hanging. */
export function neckScarfSvg(club: string, trim: string): string {
  const wrap = 'M-20 -148 Q0 -137 20 -148';
  const tail = 'M11 -142 L15 -104';
  const cloth = (d: string) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="19" stroke-linecap="butt"/><path d="${d}" fill="none" stroke="${club}" stroke-width="13"/><path d="${d}" fill="none" stroke="${trim}" stroke-width="13" stroke-dasharray="6 9"/>`;
  return `${cloth(tail)}<path d="M8 -103 l3 9 M13 -103 l3 9 M19 -104 l3 9" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>${cloth(wrap)}`;
}
