/**
 * Shared rules for the "Matchday Slam" video look, used by the renderer and by
 * the editor's preview so both show the same thing. Adapts to any club: the two
 * sides of the split come from the video's own club and rival, kept apart enough
 * to read as two sides and never the slash's lime; with no club, the brand's
 * green and ink.
 */

export const LOOK_COLOURS = { ink: '#14161A', lime: '#C6F432', pitch: '#0E5C3A', chalk: '#F6F3EC', varOrange: '#FF5A36' } as const;

export interface LookClub {
  primaryColor: string | null;
  secondaryColor: string | null;
  shortName: string | null;
}

export interface LookBrand {
  home: string;
  away: string;
  homeLabel: string | null;
  awayLabel: string | null;
  language: 'en' | 'am';
}

const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Rough colour distance (0–441). */
export const colourDistance = (a: string, b: string) => {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
};
const valid = (c: string | null | undefined) => (c && HEX.test(c) ? c.toUpperCase() : null);

/** The split's two colours and labels for a video. */
export function lookBrand(club: LookClub | null, rival: LookClub | null, language: 'en' | 'am'): LookBrand {
  const { ink, lime, pitch, chalk } = LOOK_COLOURS;
  const home = valid(club?.primaryColor) ?? pitch;
  const candidates = [valid(rival?.primaryColor), valid(rival?.secondaryColor), valid(club?.secondaryColor), ink, chalk]
    .filter((c): c is string => !!c)
    .filter((c) => colourDistance(c, lime) >= 90);
  const away = club || rival ? (candidates.find((c) => colourDistance(c, home) >= 90) ?? ink) : ink;
  return { home, away, homeLabel: club?.shortName?.toUpperCase() ?? null, awayLabel: rival?.shortName?.toUpperCase() ?? null, language };
}

/** Where the scene's sticker sits, in pixels, for a frame of W×H. */
export function stickerBox(W: number, H: number) {
  if (H > W) {
    const w = W * 0.8;
    return { x: (W - w) / 2, y: H * 0.16, w, h: Math.min(w, H * 0.46) };
  }
  if (W > H) {
    const h = H * 0.62;
    const w = Math.min(W * 0.5, h * 1.4);
    return { x: (W - w) / 2, y: H * 0.13, w, h };
  }
  return { x: W * 0.18, y: H * 0.14, w: W * 0.64, h: H * 0.5 };
}

/** The picture's hole inside the sticker card: its border and (even, for video) size. */
export function stickerHole(W: number, H: number) {
  const box = stickerBox(W, H);
  const u = Math.min(W, H) / 1080;
  const border = Math.round(22 * u);
  const even = (n: number) => 2 * Math.round(n / 2);
  return { border, innerW: even(box.w - border * 2), innerH: even(box.h - border * 2) };
}

/** The split line: where it meets the top and bottom edges (x in pixels). */
export function splitLine(W: number, H: number): [number, number] {
  return H > W ? [W * 0.62, W * 0.3] : [W * 0.58, W * 0.42];
}

/** The sticker leans one way, then the other, scene by scene. */
export const stickerTilt = (sceneIndex: number) => (sceneIndex % 2 === 0 ? -3.5 : 3);

/** Words the look shows, in the video's language. */
export const LOOK_WORDS = {
  en: { live: 'LIVE BANTER', varCheck: 'VAR CHECK', tag: 'TAG A RIVAL', vs: 'VS', brand: 'SceneAi' },
  am: { live: 'ቀጥታ ቀልድ', varCheck: 'VAR እያጣራ ነው…', tag: 'ተቀናቃኝዎን ይጥቀሱ', vs: 'ከ', brand: 'SceneAi' },
} as const;

/**
 * How the sticker moves in the matchday look, the same in the renderer and the
 * preview: it pops in (60% → 110% → 100% in 0.32 s), then floats: a bob and a
 * slower sideways drift, as fractions of the frame's short side. Its tilt stays
 * the scene's (stickerTilt). `t` is seconds from the scene's start.
 */
export function stickerMotion(t: number, sceneIndex: number) {
  const scale = t < 0.18 ? 0.6 + 0.5 * (t / 0.18) : t < 0.32 ? 1.1 - 0.1 * ((t - 0.18) / 0.14) : 1;
  return {
    scale,
    tilt: stickerTilt(sceneIndex),
    dx: 0.0055 * Math.sin((2 * Math.PI * t) / 3.1),
    dy: 0.0065 * Math.sin((2 * Math.PI * t) / 2.4 + 1),
  };
}

/** The same motion as FFmpeg expressions of `t`. */
export const STICKER_MOTION_EXPR = {
  scale: 'if(lt(t,0.18),0.6+0.5*t/0.18,if(lt(t,0.32),1.1-0.1*(t-0.18)/0.14,1))',
  dx: '0.0055*sin(2*PI*t/3.1)',
  dy: '0.0065*sin(2*PI*t/2.4+1)',
};
