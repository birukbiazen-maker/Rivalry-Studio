/**
 * The Chewie AI simulation engine: animated football scenes acted out by ORIGINAL
 * cartoon players (never real people) in the two clubs' colours.
 *
 * A scene is a script: actors with keyframes (position, pose, face), the ball
 * (flights along curves with spin and a shadow, or at a player's feet), effects
 * (impact bursts, question marks, flashes, camera shake), a camera (zoom/pan)
 * and the crowd's mood per side. `simFrameSvg` draws any moment in time as SVG,
 * so the renderer (frame by frame into video) and the editor preview (live) show
 * exactly the same animation.
 *
 * Coordinates: a 1000×1000 stage (stands at the top, pitch below), centred as a
 * square in the frame. Times in seconds from the scene's start.
 */
import type { Celebration, SimCamera } from './constants';
import { colourDistance, LOOK_COLOURS, type LookBrand } from './look';

const { ink: INK, lime: LIME, varOrange: VAR_ORANGE } = LOOK_COLOURS;
const KEEPER = '#FF8A00';
const RED_CARD = '#E5262B';
const SKINS = ['#8A5A3B', '#5C3A24', '#C8A27A', '#3B2417', '#A66E4A', '#6E4529'];

export type SimPose = 'stand' | 'crouch' | 'run' | 'walk' | 'windup' | 'kick' | 'handsOnHead' | 'celebrate' | 'dive' | 'slide' | 'fall' | 'knees' | 'jump' | 'kneeSlide' | 'point' | 'cardUp' | 'airplane' | 'shush' | 'dance';
export type SimFace = 'neutral' | 'happy' | 'shock' | 'smug' | 'despair';
export type SimRole = 'hero' | 'villain' | 'heroKeeper' | 'villainKeeper' | 'referee';
export type CrowdMood = 'idle' | 'cheer' | 'groan';
type Pt = [number, number];

export interface SimKey {
  t: number;
  x: number;
  y: number;
  s?: number;
  pose: SimPose;
  face?: SimFace;
  flip?: boolean;
}
export interface SimActor {
  role: SimRole;
  /** Which skin tone slot (0–3) this player draws from the video's seed. */
  cast: number;
  keys: SimKey[];
}
export interface BallKey {
  t: number;
  x: number;
  y: number;
  /** Ground level under the ball, for its shadow (defaults to y). */
  ground?: number;
  /** Control point of the curve arriving at this key. */
  ctrl?: Pt;
  /** From this key on, the ball is at this actor's feet (index into actors): a dribble. */
  attach?: number;
  /** This key's point is this actor's feet at that moment: a kick starts there, or a pass arrives there. */
  feet?: number;
}
export interface SimEffect {
  /** `text` shows words that read the same in every language (OLÉ!, 90+4'). */
  kind: 'burst' | 'question' | 'flash' | 'shake' | 'text';
  text?: string;
  /** Shown as is, without popping in or fading out (a match clock). */
  steady?: boolean;
  /** Drawn on the screen, not in the stadium: it stays put while the camera moves. */
  hud?: boolean;
  t: number;
  dur: number;
  x?: number;
  y?: number;
  r?: number;
  colour?: string;
}
export interface CamKey {
  t: number;
  zoom: number;
  cx: number;
  cy: number;
}
export interface CrowdKey {
  t: number;
  home: CrowdMood;
  away: CrowdMood;
}
export interface SimScene {
  goal?: Pt;
  spot?: Pt;
  /** A corner flag planted here. */
  flag?: Pt;
  /** The VAR monitor instead of the pitch action; lines slide in over `varLinesBy` seconds. */
  varScreen?: { linesBy: number; verdictAt: number };
  actors: SimActor[];
  ball?: BallKey[];
  effects?: SimEffect[];
  camera?: CamKey[];
  crowd?: CrowdKey[];
}

/* ------------------------------------------------------------------ poses */

interface PoseData {
  arms: [Pt, Pt][];
  legs: [Pt, Pt][];
  rot: number;
  dy: number;
}
const P = (arms: [Pt, Pt][], legs: [Pt, Pt][], rot = 0, dy = 0): PoseData => ({ arms, legs, rot, dy });

/** Joint positions (elbow, hand) / (knee, foot) facing right, feet at y=0. Back limb first. */
const POSES = {
  stand: P([[[-28, -112], [-32, -84]], [[28, -112], [32, -84]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]]),
  crouch: P([[[-40, -112], [-56, -98]], [[40, -112], [56, -98]]], [[[-26, -40], [-26, 0]], [[26, -40], [26, 0]]], 0, 14),
  runA: P([[[-34, -118], [-48, -100]], [[30, -118], [44, -134]]], [[[-24, -34], [-54, -20]], [[26, -40], [30, 0]]], 8, -2),
  runB: P([[[30, -118], [44, -134]], [[-34, -118], [-48, -100]]], [[[26, -40], [30, 0]], [[-24, -34], [-54, -20]]], 8, -8),
  windup: P([[[-30, -120], [-36, -100]], [[34, -132], [54, -150]]], [[[-6, -30], [-10, 0]], [[-24, -40], [-54, -26]]], 4, 0),
  kick: P([[[-40, -140], [-64, -150]], [[34, -128], [54, -118]]], [[[-6, -30], [-10, 0]], [[30, -52], [68, -74]]], -6, 0),
  handsOnHead: P([[[-40, -168], [-14, -198]], [[40, -168], [14, -198]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]]),
  celebrateA: P([[[-36, -180], [-50, -220]], [[36, -180], [50, -220]]], [[[-16, -30], [-28, 0]], [[16, -30], [28, 0]]], 0, -10),
  celebrateB: P([[[-44, -170], [-68, -194]], [[44, -170], [68, -194]]], [[[-14, -30], [-20, 0]], [[14, -30], [20, 0]]], 0, -10),
  dive: P([[[-12, -196], [-8, -232]], [[12, -196], [8, -232]]], [[[-8, -30], [-12, 0]], [[10, -34], [22, -6]]], 68, -40),
  slide: P([[[-34, -112], [-50, -84]], [[30, -124], [46, -146]]], [[[-10, -30], [-30, -8]], [[22, -40], [10, 0]]], -64, 52),
  fall: P([[[-34, -170], [-30, -206]], [[34, -170], [50, -196]]], [[[-14, -30], [-32, -10]], [[14, -30], [30, -4]]], 72, 40),
  knees: P([[[-26, -112], [-18, -86]], [[26, -112], [18, -86]]], [[[-12, -30], [-44, -26]], [[12, -30], [-18, -26]]], 6, 30),
  walkA: P([[[-30, -114], [-38, -90]], [[28, -114], [36, -92]]], [[[-14, -32], [-26, -4]], [[16, -32], [22, 0]]], 3, 0),
  walkB: P([[[28, -114], [36, -92]], [[-30, -114], [-38, -90]]], [[[16, -32], [22, 0]], [[-14, -32], [-26, -4]]], 3, -3),
  // Airborne, stretching up and forward for a header.
  jump: P([[[-30, -152], [-44, -190]], [[30, -150], [52, -186]]], [[[-14, -34], [-28, -8]], [[16, -36], [30, -10]]], 10, -64),
  // On the knees, leaning back, arms wide: the knee slide.
  kneeSlide: P([[[-46, -150], [-84, -170]], [[46, -150], [84, -170]]], [[[-12, -30], [-46, -24]], [[12, -30], [-20, -24]]], -12, 30),
  point: P([[[-28, -112], [-32, -84]], [[40, -142], [80, -146]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]]),
  // The referee's arm straight up (the card is drawn at the hand).
  cardUp: P([[[-28, -112], [-32, -84]], [[24, -176], [26, -228]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]]),
  // Celebrations a fan can pick for their player.
  shush: P([[[-36, -112], [-20, -92]], [[30, -150], [12, -166]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]]),
  danceA: P([[[-36, -170], [-44, -208]], [[36, -122], [54, -102]]], [[[-16, -30], [-24, 0]], [[10, -34], [24, -8]]], 0, -6),
  danceB: P([[[-36, -122], [-54, -102]], [[36, -170], [44, -208]]], [[[-10, -34], [-24, -8]], [[16, -30], [24, 0]]], 0, -6),
} satisfies Record<string, PoseData>;

/** Wings out for the airplane celebration (the legs keep running). */
const AIRPLANE_ARMS: [Pt, Pt][] = [[[-50, -140], [-96, -136]], [[50, -140], [96, -148]]];

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpPt = (a: Pt, b: Pt, u: number): Pt => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
const lerpPose = (a: PoseData, b: PoseData, u: number): PoseData => ({
  arms: a.arms.map((l, i) => [lerpPt(l[0], b.arms[i]![0], u), lerpPt(l[1], b.arms[i]![1], u)] as [Pt, Pt]),
  legs: a.legs.map((l, i) => [lerpPt(l[0], b.legs[i]![0], u), lerpPt(l[1], b.legs[i]![1], u)] as [Pt, Pt]),
  rot: lerp(a.rot, b.rot, u),
  dy: lerp(a.dy, b.dy, u),
});
const smooth = (u: number) => u * u * (3 - 2 * u);
const clamp01 = (u: number) => Math.max(0, Math.min(1, u));

/** A pose at time T: running, celebrating and despair are live cycles, the rest are held. */
function resolvePose(pose: SimPose, T: number, phase: number): PoseData {
  switch (pose) {
    case 'run': {
      const c = (1 - Math.cos(T * Math.PI * 2 * 2.4 + phase)) / 2;
      const p = lerpPose(POSES.runA, POSES.runB, c);
      return { ...p, dy: p.dy - Math.abs(Math.sin(T * Math.PI * 2 * 2.4 + phase)) * 6 };
    }
    case 'celebrate': {
      const w = Math.sin(T * Math.PI * 2 * 1.8 + phase);
      const p = lerpPose(POSES.celebrateA, POSES.celebrateB, (w + 1) / 2);
      return { ...p, dy: p.dy - Math.abs(Math.sin(T * Math.PI * 2 * 1.6 + phase)) * 34 };
    }
    case 'handsOnHead': {
      const p = POSES.handsOnHead;
      return { ...p, rot: 5 * Math.sin(T * Math.PI * 2 * 0.9 + phase) };
    }
    case 'knees':
      return { ...POSES.knees, rot: POSES.knees.rot + 3 * Math.sin(T * Math.PI * 2 * 0.7 + phase) };
    case 'crouch':
      return { ...POSES.crouch, dy: POSES.crouch.dy + 3 * Math.sin(T * Math.PI * 2 * 1.5 + phase) };
    case 'walk': {
      const c = (1 - Math.cos(T * Math.PI * 2 * 1.3 + phase)) / 2;
      return lerpPose(POSES.walkA, POSES.walkB, c);
    }
    case 'kneeSlide':
      return { ...POSES.kneeSlide, rot: POSES.kneeSlide.rot + 2 * Math.sin(T * Math.PI * 2 * 2 + phase) };
    case 'point':
      return { ...POSES.point, dy: -Math.abs(Math.sin(T * Math.PI * 2 * 2.2 + phase)) * 8 }; // laughing bounce
    case 'airplane': {
      const c = (1 - Math.cos(T * Math.PI * 2 * 2.4 + phase)) / 2;
      const legs = lerpPose(POSES.runA, POSES.runB, c);
      return { ...legs, arms: AIRPLANE_ARMS, rot: 10 * Math.sin(T * Math.PI * 2 * 0.8 + phase), dy: legs.dy - 4 };
    }
    case 'shush':
      return { ...POSES.shush, rot: 3 * Math.sin(T * Math.PI * 2 * 0.8 + phase) };
    case 'dance': {
      const w = Math.sin(T * Math.PI * 2 * 2 + phase);
      const p = lerpPose(POSES.danceA, POSES.danceB, (w + 1) / 2);
      return { ...p, rot: 8 * w, dy: p.dy - Math.abs(Math.sin(T * Math.PI * 2 * 4 + phase)) * 10 };
    }
    default:
      return POSES[pose];
  }
}

interface ActorState {
  x: number;
  y: number;
  s: number;
  flip: boolean;
  face: SimFace;
  pose: PoseData;
  /** The key pose this moment is closest to (props such as the referee's card follow it). */
  poseName: SimPose;
}

function actorAt(a: SimActor, T: number, phase: number): ActorState {
  const keys = a.keys;
  const at = (k: SimKey): ActorState => ({ x: k.x, y: k.y, s: k.s ?? 1.4, flip: !!k.flip, face: k.face ?? 'neutral', pose: resolvePose(k.pose, T, phase), poseName: k.pose });
  if (T <= keys[0]!.t) return at(keys[0]!);
  const last = keys[keys.length - 1]!;
  if (T >= last.t) return at(last);
  let i = 0;
  while (keys[i + 1]!.t < T) i++;
  const k0 = keys[i]!;
  const k1 = keys[i + 1]!;
  const u = smooth(clamp01((T - k0.t) / Math.max(1e-6, k1.t - k0.t)));
  // A run held across both keys keeps its cycle; a change of pose blends from one to the other.
  return {
    x: lerp(k0.x, k1.x, u),
    y: lerp(k0.y, k1.y, u),
    s: lerp(k0.s ?? 1.4, k1.s ?? 1.4, u),
    flip: u < 0.5 ? !!k0.flip : !!k1.flip,
    face: u < 0.5 ? (k0.face ?? 'neutral') : (k1.face ?? 'neutral'),
    pose: k0.pose === k1.pose ? resolvePose(k0.pose, T, phase) : lerpPose(resolvePose(k0.pose, T, phase), resolvePose(k1.pose, T, phase), u),
    poseName: u < 0.5 ? k0.pose : k1.pose,
  };
}

/** Where an actor is, and how big, at time t (for sound: did the ball meet a player?). */
export function simActorAt(a: SimActor, t: number) {
  const st = actorAt(a, t, 0);
  return { x: st.x, y: st.y, s: st.s };
}

/* ---------------------------------------------------------------- drawing */

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

interface Kit {
  shirt: string;
  shorts: string;
  trim: string;
  number: number;
  gloves?: boolean;
}
const kitFor = (shirt: string, number: number): Kit => {
  const light = luminance(shirt) > 0.36;
  return { shirt, shorts: light ? INK : '#FFFFFF', trim: light ? INK : '#FFFFFF', number };
};
const keeperKitFor = (avoid: string[]): Kit => ({ shirt: avoid.some((c) => c.toUpperCase() === KEEPER) ? '#7A3CFF' : KEEPER, shorts: INK, trim: '#FFFFFF', number: 1, gloves: true });
/** The referee wears whichever of black, yellow or teal stands apart from both clubs; no number. */
const refereeKitFor = (avoid: string[]): Kit => {
  const shirt = ['#1B1B1B', '#FFE500', '#16B8B0'].find((c) => avoid.every((a) => colourDistance(a, c) > 90)) ?? '#16B8B0';
  return { ...kitFor(shirt, 0), number: 0 };
};

function limb(from: Pt, [mid, end]: [Pt, Pt], colour: string, w: number, endColour?: string, endR = 0) {
  const pts = `${from[0].toFixed(1)},${from[1].toFixed(1)} ${mid[0].toFixed(1)},${mid[1].toFixed(1)} ${end[0].toFixed(1)},${end[1].toFixed(1)}`;
  return `<polyline points="${pts}" fill="none" stroke="${INK}" stroke-width="${w + 7}" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${pts}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>${endColour ? `<circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="${endR}" fill="${endColour}" stroke="${INK}" stroke-width="3.5"/>` : ''}`;
}

/** A face that reads on every skin tone: eyes always have whites, lines are light on dark skin. */
function face(kind: SimFace, skin: string) {
  const c = luminance(skin) < 0.06 ? '#F6F3EC' : INK;
  const eye = (x: number, r = 6) => `<circle cx="${x}" cy="-181" r="${r}" fill="#FFFFFF" stroke="${INK}" stroke-width="2.5"/><circle cx="${x + 1}" cy="-180" r="${Math.max(2.6, r * 0.45)}" fill="${INK}"/>`;
  const eyes = (r = 6) => `${eye(-9, r)}${eye(11, r)}`;
  switch (kind) {
    case 'happy':
      return `${eyes()}<path d="M-11 -166 Q1 -152 13 -166 Z" fill="#FFFFFF" stroke="${c}" stroke-width="3.5" stroke-linejoin="round"/>`;
    case 'shock':
      return `${eyes(7.5)}<ellipse cx="2" cy="-159" rx="7" ry="9" fill="${INK}" stroke="${c}" stroke-width="3"/>`;
    case 'smug':
      return `${eyes(5.5)}<path d="M-17 -192 L-3 -189 M5 -191 L19 -195" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/><path d="M-8 -165 Q5 -159 14 -169" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`;
    case 'despair':
      return `${eyes(5.5)}<path d="M-17 -193 L-3 -189 M5 -189 L19 -193" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/><path d="M-9 -158 Q2 -168 13 -158" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/><path d="M-13 -172 q-4 8 0 11 q4 -3 0 -11z" fill="#6CC6FF" stroke="${INK}" stroke-width="2"/>`;
    default:
      return `${eyes()}<path d="M-6 -164 L10 -164" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`;
  }
}

/** One cartoon footballer: an original generic figure, never anyone real. */
function drawPlayer(st: ActorState, kit: Kit, skin: string, card = false) {
  const p = st.pose;
  const [armB, armF] = p.arms;
  const [legB, legF] = p.legs;
  const hand = kit.gloves ? '#FFFFFF' : skin;
  const sock = (l: [Pt, Pt]) => `<polyline points="${l[0][0].toFixed(1)},${l[0][1].toFixed(1)} ${l[1][0].toFixed(1)},${l[1][1].toFixed(1)}" stroke="${kit.shorts}" stroke-width="15" stroke-linecap="round" fill="none"/>`;
  const body = `${limb([-10, -62], legB!, skin, 15, INK, 9)}${limb([10, -62], legF!, skin, 15, INK, 9)}${sock(legB!)}${sock(legF!)}
${limb([-18, -140], armB!, skin, 13, hand, kit.gloves ? 10 : 7)}
<path d="M-24 -150 L24 -150 L20 -80 L-20 -80 Z" fill="${kit.shirt}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
<rect x="-21" y="-82" width="42" height="24" rx="4" fill="${kit.shorts}" stroke="${INK}" stroke-width="4.5"/>
${kit.number ? `<text x="0" y="-102" text-anchor="middle" font-family="Archivo Black" font-size="26" fill="${kit.trim}"${st.flip ? ' transform="scale(-1 1)"' : ''}>${kit.number}</text>` : ''}
${limb([18, -140], armF!, skin, 13, hand, kit.gloves ? 10 : 7)}
${card ? `<rect x="${(armF![1][0] - 13).toFixed(1)}" y="${(armF![1][1] - 44).toFixed(1)}" width="26" height="36" rx="4" fill="${RED_CARD}" stroke="${INK}" stroke-width="4"/>` : ''}
<circle cx="0" cy="-178" r="27" fill="${skin}" stroke="${INK}" stroke-width="4.5"/>
<path d="M-26 -186 Q-22 -210 2 -208 Q26 -208 26 -186 Q12 -198 -4 -196 Q-18 -196 -26 -186 Z" fill="${INK}"/>
${face(st.face, skin)}`;
  const rot = p.rot ? ` rotate(${p.rot.toFixed(2)} 0 -68)` : '';
  // Shadow on the ground, then the figure.
  return `<ellipse cx="${st.x.toFixed(1)}" cy="${(st.y + 2).toFixed(1)}" rx="${(38 * st.s).toFixed(1)}" ry="${(9 * st.s).toFixed(1)}" fill="${INK}" opacity="0.22"/><g transform="translate(${st.x.toFixed(1)} ${(st.y + p.dy * st.s).toFixed(1)}) scale(${(st.flip ? -st.s : st.s).toFixed(3)} ${st.s.toFixed(3)})${rot}">${body}</g>`;
}

const drawBall = (x: number, y: number, spin: number, r = 17) =>
  `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${spin.toFixed(1)})"><circle r="${r}" fill="#FFFFFF" stroke="${INK}" stroke-width="4"/><path d="M0 ${-r * 0.45} L${r * 0.43} ${-r * 0.14} L${r * 0.27} ${r * 0.38} L${-r * 0.27} ${r * 0.38} L${-r * 0.43} ${-r * 0.14} Z" fill="${INK}"/></g>`;

const burst = (x: number, y: number, r: number, colour: string) => {
  const pts = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 ? r * 0.55 : r;
    return `${(x + Math.cos(a) * rr).toFixed(1)},${(y + Math.sin(a) * rr).toFixed(1)}`;
  }).join(' ');
  return `<polygon points="${pts}" fill="${colour}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
};

const goalSvg = (x: number, y: number) => `
<path d="M${x} ${y} L${x + 150} ${y - 30} L${x + 150} ${y + 190} L${x} ${y + 220} Z" fill="#FFFFFF" fill-opacity="0.18"/>
${Array.from({ length: 6 }, (_, i) => `<line x1="${x + i * 25}" y1="${y - i * 5}" x2="${x + i * 25}" y2="${y + 220 - i * 5}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2.5"/>`).join('')}
${Array.from({ length: 8 }, (_, i) => `<line x1="${x}" y1="${y + i * 28}" x2="${x + 150}" y2="${y - 30 + i * 28}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2.5"/>`).join('')}
<path d="M${x} ${y + 220} L${x} ${y} L${x + 150} ${y - 30} L${x + 150} ${y + 190}" fill="none" stroke="#FFFFFF" stroke-width="13" stroke-linejoin="round"/>`;

function standsSvg(home: string, away: string, mood: { home: CrowdMood; away: CrowdMood }, T: number) {
  let out = `<rect x="-200" y="-200" width="1400" height="530" fill="#20242C"/><rect x="-200" y="300" width="1400" height="30" fill="${INK}"/>`;
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 22; i++) {
      const side = i < 11 ? 'home' : 'away';
      const m = mood[side];
      const c = side === 'home' ? home : away;
      const x = 22 + i * 46 + (row % 2) * 23;
      const wob = Math.sin(T * Math.PI * 2 * (m === 'cheer' ? 2.6 : 0.6) + i * 1.7 + row * 2.3);
      const y = 70 + row * 62 + (m === 'cheer' ? -Math.abs(wob) * 12 : m === 'groan' ? 5 : wob * 1.5);
      out += `<circle cx="${x}" cy="${y.toFixed(1)}" r="15" fill="${c}" stroke="${INK}" stroke-width="3"/>`;
      if (m === 'cheer') out += `<path d="M${x - 14} ${(y - 6).toFixed(1)} l-8 -22 M${x + 14} ${(y - 6).toFixed(1)} l8 -22" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`;
      if (m === 'groan') out += `<path d="M${x - 15} ${(y - 2).toFixed(1)} q15 -16 30 0" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`;
    }
  }
  return out;
}

const pitchSvg = () =>
  `<rect x="-200" y="330" width="1400" height="900" fill="#1E8A4C"/>${Array.from({ length: 7 }, (_, i) => `<rect x="-200" y="${330 + i * 140}" width="1400" height="70" fill="#23964F"/>`).join('')}<path d="M-200 530 L1200 460" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="5"/>`;

function varSvg(away: string, T: number, linesBy: number, verdictAt: number) {
  const u = smooth(clamp01(T / Math.max(0.01, linesBy)));
  const lx = (x: number) => lerp(196, x, u);
  const verdict = T >= verdictAt ? smooth(clamp01((T - verdictAt) / 0.25)) : 0;
  return `<rect x="170" y="360" width="660" height="420" rx="26" fill="${INK}"/>
<rect x="196" y="386" width="608" height="368" rx="12" fill="#1E8A4C"/>
<line x1="${lx(430)}" y1="386" x2="${lx(430) - 50}" y2="754" stroke="#FF5A36" stroke-width="9"/>
<line x1="${lx(470)}" y1="386" x2="${lx(470) - 50}" y2="754" stroke="${LIME}" stroke-width="9"/>
<circle cx="470" cy="560" r="30" fill="${away}" stroke="${INK}" stroke-width="5"/>
<circle cx="380" cy="590" r="30" fill="#FFFFFF" stroke="${INK}" stroke-width="5"/>
<text x="222" y="446" font-family="Archivo Black" font-size="46" fill="#FFFFFF">VAR</text>
${verdict ? `<g transform="translate(500 570) scale(${(0.4 + 0.6 * verdict).toFixed(3)})" opacity="${verdict.toFixed(2)}"><path d="M-90 -90 L90 90 M90 -90 L-90 90" stroke="${VAR_ORANGE}" stroke-width="34" stroke-linecap="round"/></g>` : ''}
<rect x="470" y="790" width="60" height="70" fill="${INK}"/><rect x="380" y="850" width="240" height="22" rx="8" fill="${INK}"/>`;
}

/* ------------------------------------------------------------------- ball */

interface BallState {
  x: number;
  y: number;
  ground: number;
  spin: number;
  trail: Pt[];
}

function footOf(st: ActorState, T: number): Pt {
  const dir = st.flip ? -1 : 1;
  return [st.x + dir * 34 * st.s + Math.sin(T * Math.PI * 2 * 2.4) * 4 * st.s, st.y - 12];
}

function ballAt(keys: BallKey[], actors: SimActor[], T: number, phases: number[]): BallState | null {
  if (!keys.length) return null;
  const pos = (k: BallKey, t: number): Pt => {
    const who = k.attach ?? k.feet;
    return who !== undefined ? footOf(actorAt(actors[who]!, t, phases[who]!), t) : [k.x, k.y];
  };
  if (T <= keys[0]!.t) {
    const [x, y] = pos(keys[0]!, T);
    return { x, y, ground: keys[0]!.ground ?? y + 10, spin: T * 300, trail: [] };
  }
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1]!.t < T) i++;
  const k0 = keys[i]!;
  const k1 = keys[i + 1];
  if (!k1 || k0.attach !== undefined) {
    const [x, y] = pos(k0, T);
    return { x, y, ground: k0.attach !== undefined ? y + 10 : (k0.ground ?? y + 10), spin: T * (k0.attach !== undefined ? 400 : 0), trail: [] };
  }
  const a = pos(k0, k0.t);
  const b = pos(k1, k1.t);
  const c = k1.ctrl ?? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const bez = (u: number): Pt => [(1 - u) ** 2 * a[0] + 2 * (1 - u) * u * c[0] + u * u * b[0], (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * c[1] + u * u * b[1]];
  const u = clamp01((T - k0.t) / Math.max(1e-6, k1.t - k0.t));
  const [x, y] = bez(u);
  const g0 = k0.ground ?? a[1] + 10;
  const g1 = k1.ground ?? b[1] + 10;
  const trail = Array.from({ length: 12 }, (_, j) => bez((u * j) / 11));
  return { x, y, ground: lerp(g0, g1, u), spin: u * 900, trail };
}

/* ----------------------------------------------------------------- frames */

function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function cameraAt(cam: CamKey[] | undefined, T: number): CamKey {
  if (!cam?.length) return { t: 0, zoom: 1, cx: 500, cy: 500 };
  if (T <= cam[0]!.t) return cam[0]!;
  const last = cam[cam.length - 1]!;
  if (T >= last.t) return last;
  let i = 0;
  while (cam[i + 1]!.t < T) i++;
  const u = smooth(clamp01((T - cam[i]!.t) / (cam[i + 1]!.t - cam[i]!.t)));
  return { t: T, zoom: lerp(cam[i]!.zoom, cam[i + 1]!.zoom, u), cx: lerp(cam[i]!.cx, cam[i + 1]!.cx, u), cy: lerp(cam[i]!.cy, cam[i + 1]!.cy, u) };
}

function crowdAt(crowd: CrowdKey[] | undefined, T: number) {
  if (!crowd?.length) return { home: 'idle' as CrowdMood, away: 'idle' as CrowdMood };
  let cur = crowd[0]!;
  for (const c of crowd) if (c.t <= T) cur = c;
  return { home: cur.home, away: cur.away };
}

export interface SimFrameOptions {
  /** Draw the SIMULATION badge (on by default). */
  badge?: boolean;
  /** The fan's player (the hero side's cast 0) wears this number; team-mates keep clear of it. */
  heroNumber?: number | null;
  /** How the fan's player celebrates, in place of the script's celebration. */
  celebration?: Celebration;
  /** How the scene is framed: as made, close on the fan's player, or wide. */
  camera?: SimCamera;
}

const CELEBRATION_POSE: Record<Exclude<Celebration, 'auto'>, SimPose> = { arms_up: 'celebrate', knee_slide: 'kneeSlide', airplane: 'airplane', shush: 'shush', dance: 'dance' };

/** The fan's player: the hero side's cast 0 (scripts give the scorer, tackler or dribbler that slot), else the first hero, else the hero keeper. */
const starOf = (scene: SimScene) => {
  for (const pick of [(a: SimActor) => a.role === 'hero' && a.cast === 0, (a: SimActor) => a.role === 'hero', (a: SimActor) => a.role === 'heroKeeper']) {
    const i = scene.actors.findIndex(pick);
    if (i >= 0) return i;
  }
  return -1;
};

/** The scene with the fan's celebration in place of the star's own. */
function withCelebration(scene: SimScene, celebration: Celebration | undefined): SimScene {
  const star = starOf(scene);
  if (!celebration || celebration === 'auto' || star < 0) return scene;
  const pose = CELEBRATION_POSE[celebration];
  return {
    ...scene,
    actors: scene.actors.map((a, i) => (i === star ? { ...a, keys: a.keys.map((k) => (k.pose === 'celebrate' || k.pose === 'kneeSlide' ? { ...k, pose, face: celebration === 'shush' ? 'smug' : k.face } : k)) } : a)),
  };
}

/** Draws a simulated scene at time T (seconds) as an SVG of W×H. `seed` keeps the same cast across scenes. */
export function simFrameSvg(authored: SimScene, T: number, W: number, H: number, brand: LookBrand, seed: string, opts: SimFrameOptions = {}): string {
  const scene = withCelebration(authored, opts.celebration);
  const h = hash(seed);
  const skin = (k: number) => SKINS[(h >>> (k * 3)) % SKINS.length]!;
  const kits: Record<SimRole, Kit> = {
    hero: kitFor(brand.home, 4 + (h % 6)),
    villain: kitFor(brand.away, 7 + ((h >>> 4) % 4)),
    heroKeeper: keeperKitFor([brand.home, brand.away]),
    villainKeeper: keeperKitFor([brand.home, brand.away]),
    referee: refereeKitFor([brand.home, brand.away, KEEPER]),
  };
  // Team-mates wear different numbers (2–11; 1 is the keeper's). The fan's player wears their pick.
  const star = starOf(scene);
  const numbers = new Map<number, number>();
  const used = { hero: new Set<number>(), villain: new Set<number>() };
  if (opts.heroNumber && scene.actors[star]?.role === 'hero') {
    numbers.set(star, opts.heroNumber);
    used.hero.add(opts.heroNumber);
  }
  scene.actors.forEach((a, i) => {
    if ((a.role !== 'hero' && a.role !== 'villain') || numbers.has(i)) return;
    let n = a.cast ? ((kits[a.role].number + a.cast * 3 - 2) % 10) + 2 : kits[a.role].number;
    while (used[a.role].has(n)) n = n >= 99 ? 2 : n + 1;
    used[a.role].add(n);
    numbers.set(i, n);
  });
  const kitOf = (a: SimActor, i: number) => (numbers.has(i) ? { ...kits[a.role], number: numbers.get(i)! } : kits[a.role]);
  const phases = scene.actors.map((_, i) => ((h >>> (i * 5)) % 628) / 100);
  const S = Math.min(W, H);
  const ox = (W - S) / 2;
  const oy = (H - S) / 2;
  const k = S / 1000;

  // Camera, kept inside the stage, plus any shake.
  const cam = { ...cameraAt(scene.camera, T) };
  if (opts.camera === 'close') {
    // Closer, and mostly on the fan's player (their upper body).
    cam.zoom *= 1.3;
    if (star >= 0) {
      const st = actorAt(scene.actors[star]!, T, phases[star]!);
      cam.cx = lerp(cam.cx, st.x, 0.7);
      cam.cy = lerp(cam.cy, st.y - 120 * st.s, 0.7);
    }
  } else if (opts.camera === 'wide') {
    cam.zoom = Math.max(1, cam.zoom / 1.25);
    cam.cx = lerp(cam.cx, 500, 0.5);
    cam.cy = lerp(cam.cy, 620, 0.5);
  }
  const z = Math.max(1, cam.zoom);
  const half = 500 / z;
  let cx = Math.min(1000 - half, Math.max(half, cam.cx));
  let cy = Math.min(1000 - half, Math.max(half, cam.cy));
  for (const e of scene.effects ?? []) {
    if (e.kind !== 'shake' || T < e.t || T > e.t + e.dur) continue;
    const amp = (e.r ?? 14) * (1 - (T - e.t) / e.dur);
    cx += amp * Math.sin(T * 83);
    cy += amp * 0.7 * Math.cos(T * 71);
  }

  const parts: string[] = [];
  parts.push(standsSvg(brand.home, brand.away, crowdAt(scene.crowd, T), T), pitchSvg());
  if (scene.varScreen) parts.push(varSvg(brand.away, T, scene.varScreen.linesBy, scene.varScreen.verdictAt));
  if (scene.goal) parts.push(goalSvg(scene.goal[0], scene.goal[1]));
  if (scene.spot) parts.push(`<ellipse cx="${scene.spot[0]}" cy="${scene.spot[1]}" rx="10" ry="4" fill="#FFFFFF"/>`);

  // Actors and the ball, drawn back to front by ground position.
  const ball = scene.ball ? ballAt(scene.ball, scene.actors, T, phases) : null;
  const items: { y: number; svg: string }[] = scene.actors.map((a, i) => {
    const st = actorAt(a, T, phases[i]!);
    return { y: st.y, svg: drawPlayer(st, kitOf(a, i), skin(a.cast), st.poseName === 'cardUp') };
  });
  if (scene.flag) {
    const [fx, fy] = scene.flag;
    items.push({
      y: fy,
      svg: `<path d="M${fx - 46} ${fy} A46 18 0 0 1 ${fx} ${fy - 18}" fill="none" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="4"/><line x1="${fx}" y1="${fy}" x2="${fx}" y2="${fy - 150}" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M${fx} ${fy - 150} L${fx - 56 - 6 * Math.sin(T * 9)} ${fy - 132} L${fx} ${fy - 112} Z" fill="${LIME}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
    });
  }
  if (ball) {
    const height = Math.max(0, ball.ground - ball.y - 10);
    const shadow = `<ellipse cx="${ball.x.toFixed(1)}" cy="${ball.ground.toFixed(1)}" rx="${Math.max(6, 16 - height * 0.03).toFixed(1)}" ry="${Math.max(2, 5 - height * 0.01).toFixed(1)}" fill="${INK}" opacity="${Math.max(0.08, 0.3 - height * 0.0006).toFixed(2)}"/>`;
    const trail = ball.trail.length > 1 ? `<polyline points="${ball.trail.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-dasharray="4 18" stroke-linecap="round" opacity="0.85"/>` : '';
    items.push({ y: ball.ground, svg: `${shadow}${trail}${drawBall(ball.x, ball.y, ball.spin)}` });
  }
  items.sort((a, b) => a.y - b.y);
  parts.push(...items.map((i) => i.svg));

  // Effects that pop: bursts, question marks and words (on-screen ones after the camera).
  const hud: string[] = [];
  for (const e of scene.effects ?? []) {
    if (e.kind === 'shake' || e.kind === 'flash' || T < e.t || T > e.t + e.dur) continue;
    const u = (T - e.t) / e.dur;
    const pop = e.steady ? 1 : u < 0.25 ? 0.3 + (u / 0.25) * 0.95 : u < 0.4 ? 1.25 - ((u - 0.25) / 0.15) * 0.25 : 1;
    const fade = e.steady ? 1 : u > 0.8 ? 1 - (u - 0.8) / 0.2 : 1;
    const x = e.x ?? 500;
    const y = e.y ?? 500;
    const word = (text: string, size: number, fill: string) =>
      `<text x="0" y="${(size / 3).toFixed(1)}" text-anchor="middle" font-family="Archivo Black" font-size="${size}" fill="${fill}" stroke="${INK}" stroke-width="${Math.max(4, size / 14).toFixed(1)}" paint-order="stroke" stroke-linejoin="round">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</text>`;
    const inner = e.kind === 'burst' ? burst(0, 0, e.r ?? 60, e.colour ?? LIME) : e.kind === 'text' ? word(e.text ?? '', e.r ?? 80, e.colour ?? '#FFFFFF') : word('?', e.r ?? 90, '#FFFFFF');
    (e.hud ? hud : parts).push(`<g transform="translate(${x} ${y}) scale(${pop.toFixed(3)})" opacity="${fade.toFixed(2)}">${inner}</g>`);
  }

  const flash = (scene.effects ?? []).find((e) => e.kind === 'flash' && T >= e.t && T <= e.t + e.dur);
  const flashAlpha = flash ? 0.7 * (1 - (T - flash.t) / flash.dur) : 0;
  const badge = opts.badge === false ? '' : (() => {
    const text = brand.language === 'am' ? 'ምናባዊ ትዕይንት' : 'SIMULATION';
    const bw = brand.language === 'am' ? 300 : 260;
    return `<rect x="28" y="922" width="${bw}" height="52" rx="26" fill="${INK}"/><text x="${28 + bw / 2}" y="957" text-anchor="middle" font-family="${brand.language === 'am' ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="26" fill="#FFFFFF" letter-spacing="${brand.language === 'am' ? 0 : 3}">${text}</text>`;
  })();

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><clipPath id="stage"><rect x="0" y="0" width="1000" height="1000"/></clipPath></defs>
<rect width="${W}" height="${H}" fill="#1E8A4C"/>
<rect width="${W}" height="${(oy + 330 * k).toFixed(1)}" fill="#20242C"/>
<g transform="translate(${ox.toFixed(1)} ${oy.toFixed(1)}) scale(${k.toFixed(5)})">
<g clip-path="url(#stage)"><g transform="translate(500 500) scale(${z.toFixed(4)}) translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})">
${parts.join('\n')}
</g>${hud.join('')}${flashAlpha > 0 ? `<rect width="1000" height="1000" fill="#FFFFFF" opacity="${flashAlpha.toFixed(2)}"/>` : ''}</g>
${badge}
</g>
</svg>`;
}

/** A scene's length in seconds: its last keyframe or effect. */
export function simLength(scene: SimScene): number {
  const ts = [
    ...scene.actors.flatMap((a) => a.keys.map((k) => k.t)),
    ...(scene.ball ?? []).map((b) => b.t),
    ...(scene.effects ?? []).map((e) => e.t + e.dur),
    ...(scene.camera ?? []).map((c) => c.t),
  ];
  return Math.max(0, ...ts);
}
