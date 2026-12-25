/**
 * The SceneAi simulation engine: animated football scenes acted out by ORIGINAL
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
import type { Celebration, PitchMoment, SimCamera, Speaker } from './constants';
import type { ChantPart } from './constants';
import { type ChantTrack, handsApart } from './chant';
import { MOMENT_SCENES } from './moment-scripts';
import { BANNER_SPOTS, bannerArt, fitBanner, minibus, safeBannerHref, SETTING_FILL, type SimSetting, settingSvg, span, studioDesk, terraceRail, tvFrame, type View } from './sim-world';
import type { SoundKind } from './sound';
import { colourDistance, LOOK_COLOURS, type LookBrand } from './look';
import { blinkSvg, bubbleSvg, type Expression, expressionAt, mouthSvg } from './sim-talk';
import { chantExpression, chantWordsSvg } from './sim-chant';
import { lineAt, type TalkTrack } from './talk';
import { boxSvg, frontGoalSvg, shootoutHud, type ShootoutNames, type SimShootout } from './shootout-scene';
import { BASE_LAYER, BOTTOM_COLOURS, fanHeadSvg, fanHeadTop, fanTop, type MyFan, neckScarfSvg, SKIN_TONES, skirtSvg } from './fan-look';

const { ink: INK, lime: LIME, varOrange: VAR_ORANGE } = LOOK_COLOURS;
const KEEPER = '#FF8A00';
const RED_CARD = '#E5262B';
const SKINS = ['#8A5A3B', '#5C3A24', '#C8A27A', '#3B2417', '#A66E4A', '#6E4529'];

export type SimPose = 'stand' | 'crouch' | 'run' | 'walk' | 'windup' | 'kick' | 'handsOnHead' | 'celebrate' | 'dive' | 'slide' | 'fall' | 'knees' | 'jump' | 'kneeSlide' | 'point' | 'cardUp' | 'airplane' | 'shush' | 'dance'
  | 'sit' | 'sitTense' | 'sitCheer' | 'sitFacepalm' | 'facepalm' | 'drum' | 'flagWave' | 'scarfUp' | 'shrug' | 'sitTalk'
  // On a chant's beat: clapping overhead, a fist in the air, calling through a megaphone, holding it up while the crowd answers.
  | 'clap' | 'fist' | 'call' | 'lead'
  // A keeper in the big goal: full stretch along the ground, up into the corner, and standing tall in the middle.
  | 'diveLow' | 'diveHigh' | 'block';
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
  /** Something in the front hand: a coffee cup, a bowl of popcorn. */
  hold?: 'cup' | 'popcorn';
}
export interface SimActor {
  role: SimRole;
  /** What they wear: a football kit (default), a fan's club shirt and jeans, or a suit with a club tie. */
  outfit?: 'kit' | 'fan' | 'suit';
  /** A low stool, drawn under them while they sit. */
  seat?: 'stool';
  /** Which skin tone slot (0–3) this player draws from the video's seed. */
  cast: number;
  /** Whose lines this person says in the scene's conversation. */
  speaker?: Speaker;
  /** Whose lines this person shouts in the scene's chant. */
  chants?: ChantPart;
  /** Long braided hair, instead of short. */
  braids?: boolean;
  /** The rival side's lead, where the moment's other beats show someone else first (see `rivalOf`). */
  lead?: boolean;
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
  /** How big the ball is here (default 1): it shrinks on its way to a goal seen from behind the shooter. */
  s?: number;
}
export interface SimEffect {
  /**
   * `text` shows words that read the same in every language (OLÉ!, 90+4'); `confetti`
   * falls in the club's colours (`colour: 'villain'`: the rival's); `spray` bursts from (x, y) in `colour` (coffee,
   * popcorn), towards `dir` (+1 right, -1 left); `sound` is heard, not seen.
   */
  kind: 'burst' | 'question' | 'flash' | 'shake' | 'text' | 'note' | 'confetti' | 'spray' | 'sound';
  sound?: SoundKind;
  /** How loud a `sound` is, 0–1 (default 1): a crowd under a drum, say. */
  gain?: number;
  dir?: number;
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
  /** Where it happens: the stadium (default) or a place where fans watch, argue, travel, celebrate. */
  setting?: SimSetting;
  /** A TV in the scene, playing a pitch moment's beat from time `at` (a screen on the wall or on a stand). */
  tv?: { x: number; y: number; w: number; h: number; moment: PitchMoment; beat: 0 | 1 | 2; at: number; wall?: boolean };
  /** A minibus driving through (x over time), with fans (cast slots) in its windows. */
  vehicle?: { keys: { t: number; x: number }[]; y: number; s?: number; riders: number[] };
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
  /** A conversation: its speakers' mouths move with the voice, and bubbles show their words. */
  talk?: TalkTrack;
  /** A fan chant: the drum, the claps, the mouths and everyone's arms keep its beat, and its words light up. */
  chant?: ChantTrack;
  /** A penalty shootout: the goal from the front, with the board and the word that pops up. */
  shootout?: SimShootout;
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
  diveLow: P([[[-12, -196], [-8, -232]], [[12, -196], [8, -232]]], [[[-10, -32], [-18, -2]], [[10, -34], [22, -6]]], 80, 30),
  diveHigh: P([[[-12, -196], [-8, -232]], [[12, -196], [8, -232]]], [[[-14, -34], [-26, -8]], [[10, -34], [14, -2]]], 52, -60),
  block: P([[[-42, -116], [-13, -134]], [[42, -116], [13, -134]]], [[[-24, -34], [-28, 0]], [[24, -34], [28, 0]]], 0, 4),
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
  // Off the pitch: sitting (hips at seat height, knees forward, feet on the floor).
  sit: P([[[-10, -112], [20, -86]], [[14, -112], [40, -88]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 0, 22),
  sitTense: P([[[-6, -120], [10, -158]], [[20, -122], [16, -160]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 10, 22),
  sitCheerA: P([[[-36, -180], [-50, -220]], [[36, -180], [50, -220]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 0, 22),
  sitCheerB: P([[[-44, -170], [-68, -194]], [[44, -170], [68, -194]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 0, 16),
  sitFacepalm: P([[[-26, -112], [-30, -84]], [[30, -140], [14, -176]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 8, 22),
  facepalm: P([[[-26, -112], [-30, -84]], [[30, -140], [14, -176]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]], 5, 0),
  drumA: P([[[-30, -150], [-12, -178]], [[30, -118], [44, -98]]], [[[-18, -30], [-22, 0]], [[18, -30], [22, 0]]]),
  drumB: P([[[-30, -118], [-14, -100]], [[30, -150], [46, -178]]], [[[-18, -30], [-22, 0]], [[18, -30], [22, 0]]]),
  flagWave: P([[[-32, -112], [-20, -90]], [[28, -160], [34, -212]]], [[[-14, -30], [-18, 0]], [[14, -30], [18, 0]]]),
  scarfUp: P([[[-40, -170], [-58, -214]], [[40, -170], [58, -214]]], [[[-16, -30], [-20, 0]], [[16, -30], [20, 0]]]),
  shrug: P([[[-40, -122], [-68, -130]], [[40, -122], [68, -130]]], [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]]),
  sitTalkA: P([[[-10, -112], [20, -86]], [[30, -124], [52, -124]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 0, 22),
  sitTalkB: P([[[-10, -112], [20, -86]], [[30, -140], [44, -164]]], [[[26, -60], [28, -20]], [[38, -58], [42, -20]]], 0, 22),
  // Clapping over the head: together, and apart.
  clapShut: P([[[-42, -172], [-7, -226]], [[42, -172], [7, -226]]], [[[-14, -30], [-20, 0]], [[14, -30], [20, 0]]]),
  clapOpen: P([[[-46, -166], [-52, -212]], [[46, -166], [52, -212]]], [[[-14, -30], [-20, 0]], [[14, -30], [20, 0]]]),
  fistDown: P([[[-34, -116], [-22, -94]], [[42, -150], [30, -186]]], [[[-16, -30], [-22, 0]], [[16, -30], [22, 0]]]),
  fistUp: P([[[-34, -116], [-22, -94]], [[38, -178], [42, -234]]], [[[-16, -30], [-22, 0]], [[16, -30], [22, 0]]]),
  // The megaphone at the mouth, the other arm asking for more.
  callA: P([[[-44, -140], [-66, -118]], [[42, -128], [34, -156]]], [[[-16, -30], [-24, 0]], [[16, -30], [24, 0]]], -3),
  callB: P([[[-46, -158], [-72, -188]], [[42, -128], [34, -156]]], [[[-16, -30], [-24, 0]], [[16, -30], [24, 0]]], 3),
  // The megaphone held up, a fist on the beat.
  leadA: P([[[-42, -150], [-32, -186]], [[42, -160], [62, -196]]], [[[-16, -30], [-24, 0]], [[16, -30], [24, 0]]]),
  leadB: P([[[-40, -178], [-44, -232]], [[44, -166], [66, -208]]], [[[-16, -30], [-24, 0]], [[16, -30], [24, 0]]]),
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
function resolvePose(pose: SimPose, T: number, phase: number, chant?: ChantTrack): PoseData {
  // Drum beats since the scene's start (or the chant's); without a chant, two a second.
  const beat = chant ? (T - chant.start) / chant.step : T * 2;
  /** 1 on each beat, 0 between them; and a hop that lands on it. */
  const onBeat = ((1 + Math.cos(beat * Math.PI * 2)) / 2) ** 1.5;
  const hop = (p: PoseData, height: number) => ({ ...p, dy: p.dy - Math.abs(Math.sin(beat * Math.PI)) * height });
  switch (pose) {
    case 'clap':
      return hop(lerpPose(POSES.clapShut, POSES.clapOpen, chant ? handsApart(chant, T) : 1 - onBeat), 10);
    case 'fist':
      return hop(lerpPose(POSES.fistDown, POSES.fistUp, onBeat), 20);
    case 'call':
      return hop(lerpPose(POSES.callA, POSES.callB, onBeat), 6);
    case 'lead':
      return hop(lerpPose(POSES.leadA, POSES.leadB, onBeat), 14);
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
    case 'sitCheer': {
      const p = lerpPose(POSES.sitCheerA, POSES.sitCheerB, (Math.sin(T * Math.PI * 2 * 2.2 + phase) + 1) / 2);
      return { ...p, dy: p.dy - Math.abs(Math.sin(T * Math.PI * 2 * 2.2 + phase)) * 10 };
    }
    case 'sitTense':
      return { ...POSES.sitTense, rot: POSES.sitTense.rot + 2 * Math.sin(T * Math.PI * 2 * 3 + phase) };
    case 'drum':
      // On the beat (twice a second from the scene's start, or the chant's): the drum's sound lands on the same frames.
      return lerpPose(POSES.drumA, POSES.drumB, (1 - Math.cos(beat * Math.PI)) / 2);
    case 'flagWave':
      return { ...POSES.flagWave, rot: 6 * Math.sin(T * Math.PI * 2 * 0.9 + phase) };
    case 'scarfUp':
      return { ...POSES.scarfUp, rot: 7 * Math.sin(T * Math.PI * 2 * 0.7 + phase), dy: -Math.abs(Math.sin(T * Math.PI * 2 * 1.4 + phase)) * 8 };
    case 'shrug':
      return { ...POSES.shrug, dy: -Math.abs(Math.sin(T * Math.PI * 2 * 1.2 + phase)) * 6 };
    case 'sitTalk':
      return lerpPose(POSES.sitTalkA, POSES.sitTalkB, (Math.sin(T * Math.PI * 2 * 1.6 + phase) + 1) / 2);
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
  hold?: 'cup' | 'popcorn';
}

function actorAt(a: SimActor, T: number, phase: number, chant?: ChantTrack): ActorState {
  const keys = a.keys;
  const at = (k: SimKey): ActorState => ({ x: k.x, y: k.y, s: k.s ?? 1.4, flip: !!k.flip, face: k.face ?? 'neutral', pose: resolvePose(k.pose, T, phase, chant), poseName: k.pose, hold: k.hold });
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
    pose: k0.pose === k1.pose ? resolvePose(k0.pose, T, phase, chant) : lerpPose(resolvePose(k0.pose, T, phase, chant), resolvePose(k1.pose, T, phase, chant), u),
    poseName: u < 0.5 ? k0.pose : k1.pose,
    hold: u < 0.5 ? k0.hold : k1.hold,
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

/** A face that reads on every skin tone: eyes always have whites, lines are light on dark skin. A talking head (`ex`) has its own mouth, and blinks. */
function face(kind: SimFace, skin: string, ex?: Expression) {
  const c = luminance(skin) < 0.06 ? '#F6F3EC' : INK;
  const eye = (x: number, r = 6) => `<circle cx="${x}" cy="-181" r="${r}" fill="#FFFFFF" stroke="${INK}" stroke-width="2.5"/><circle cx="${x + 1}" cy="-180" r="${Math.max(2.6, r * 0.45)}" fill="${INK}"/>`;
  const eyes = (r = 6) => (ex?.blink ? blinkSvg(c) : `${eye(-9, r)}${eye(11, r)}`);
  const mouth = (own: string) => (ex && ex.mouth !== null ? mouthSvg(ex.mouth, ex.wide, c) : own);
  switch (kind) {
    case 'happy':
      return `${eyes()}${mouth(`<path d="M-11 -166 Q1 -152 13 -166 Z" fill="#FFFFFF" stroke="${c}" stroke-width="3.5" stroke-linejoin="round"/>`)}`;
    case 'shock':
      return `${eyes(7.5)}${mouth(`<ellipse cx="2" cy="-159" rx="7" ry="9" fill="${INK}" stroke="${c}" stroke-width="3"/>`)}`;
    case 'smug':
      return `${eyes(5.5)}<path d="M-17 -192 L-3 -189 M5 -191 L19 -195" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>${mouth(`<path d="M-8 -165 Q5 -159 14 -169" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`)}`;
    case 'despair':
      return `${eyes(5.5)}<path d="M-17 -193 L-3 -189 M5 -189 L19 -193" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>${mouth(`<path d="M-9 -158 Q2 -168 13 -158" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`)}<path d="M-13 -172 q-4 8 0 11 q4 -3 0 -11z" fill="#6CC6FF" stroke="${INK}" stroke-width="2"/>`;
    default:
      return `${eyes()}${mouth(`<path d="M-6 -164 L10 -164" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`)}`;
  }
}

const DENIM = '#3B4A6B';
const SUIT = '#2A2E38';

/** What a figure has in its hands, drawn over the body: the drum, the flag, the scarf, a cup, popcorn. */
function props(st: ActorState, club: string, T: number) {
  const [armB, armF] = st.pose.arms;
  const hb = armB![1];
  const hf = armF![1];
  switch (st.poseName) {
    case 'call':
    case 'lead': {
      // A megaphone in the club's colour: at the mouth while calling, up in the air otherwise.
      const turn = st.poseName === 'call' ? -8 : -34;
      return `<g transform="translate(${(hf[0] - 4).toFixed(1)} ${(hf[1] - 8).toFixed(1)}) rotate(${turn})"><path d="M-12 -7 L-12 7 L10 9 L10 -9 Z" fill="#F6F3EC" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M10 -11 L58 -30 L58 30 L10 11 Z" fill="${club}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><ellipse cx="58" cy="0" rx="9" ry="31" fill="#F6F3EC" stroke="${INK}" stroke-width="5"/></g>`;
    }
    case 'drum':
      return `<rect x="-24" y="-96" width="84" height="52" rx="8" fill="${club}" stroke="${INK}" stroke-width="5"/><ellipse cx="18" cy="-96" rx="42" ry="11" fill="#F6F3EC" stroke="${INK}" stroke-width="5"/><path d="M-20 -80 L56 -52 M-20 -52 L56 -80" stroke="#F6F3EC" stroke-width="4"/>`;
    case 'flagWave': {
      const top: Pt = [hf[0] + 4, hf[1] - 190];
      const cloth = Array.from({ length: 7 }, (_, i) => `${(top[0] + 8 + i * 22).toFixed(1)},${(top[1] + 8 * Math.sin(T * 7 - i * 0.9)).toFixed(1)}`);
      const clothBottom = Array.from({ length: 7 }, (_, i) => `${(top[0] + 8 + (6 - i) * 22).toFixed(1)},${(top[1] + 90 + 8 * Math.sin(T * 7 - (6 - i) * 0.9)).toFixed(1)}`);
      return `<line x1="${hf[0]}" y1="${hf[1] + 20}" x2="${top[0]}" y2="${top[1]}" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><polygon points="${[...cloth, ...clothBottom].join(' ')}" fill="${club}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><polyline points="${Array.from({ length: 7 }, (_, i) => `${(top[0] + 8 + i * 22).toFixed(1)},${(top[1] + 45 + 8 * Math.sin(T * 7 - i * 0.9)).toFixed(1)}`).join(' ')}" fill="none" stroke="#F6F3EC" stroke-width="12"/>`;
    }
    case 'scarfUp': {
      const mid: Pt = [(hb[0] + hf[0]) / 2, Math.min(hb[1], hf[1]) + 22];
      const d = `M${hb[0]} ${hb[1]} Q${mid[0]} ${mid[1] + 20} ${hf[0]} ${hf[1]}`;
      return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="26" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${club}" stroke-width="18" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#F6F3EC" stroke-width="18" stroke-dasharray="10 16"/>`;
    }
  }
  if (st.hold === 'cup') return `<path d="M${hf[0] - 10} ${hf[1] - 18} l22 0 l-4 24 l-14 0 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
  if (st.hold === 'popcorn')
    return `<path d="M${hf[0] - 24} ${hf[1] - 20} l48 0 l-8 34 l-32 0 Z" fill="#E5262B" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>${[-14, 0, 14, -7, 7].map((dx, i) => `<circle cx="${hf[0] + dx}" cy="${hf[1] - 26 - (i > 2 ? 10 : 0)}" r="9" fill="#FFF3B0" stroke="${INK}" stroke-width="3"/>`).join('')}`;
  return '';
}

/**
 * One cartoon figure: an original generic person, never anyone real. Players wear the
 * kit; fans their club's shirt and jeans; pundits a suit and a tie in their club's colour.
 * With `mine`, the person is the creator's own fan: their face and hair everywhere, their
 * clothes off the pitch.
 */
function drawPlayer(st: ActorState, kit: Kit, tone: string, card = false, outfit: SimActor['outfit'] = 'kit', club = kit.shirt, T = 0, seat?: SimActor['seat'], ex?: Expression, braids = false, mine: MyFan | null = null) {
  const p = st.pose;
  const [armB, armF] = p.arms;
  const [legB, legF] = p.legs;
  const skin = mine ? SKIN_TONES[mine.skin] : tone;
  const hand = kit.gloves ? '#FFFFFF' : skin;
  const kitted = outfit === 'kit';
  const worn = mine && outfit === 'fan' ? fanTop(mine, kit.shirt, kit.trim) : null;
  // A fan in a headscarf plays in long sleeves and leggings under the kit.
  const covered = kitted && mine?.headwear === 'headscarf';
  const legColour = covered ? BASE_LAYER : kitted ? skin : outfit === 'suit' ? SUIT : worn ? BOTTOM_COLOURS[mine!.bottoms] : DENIM;
  const shirt = outfit === 'suit' ? SUIT : (worn?.body ?? kit.shirt);
  const waist = kitted ? kit.shorts : (worn?.waist ?? legColour);
  const sleeve = outfit === 'suit' ? SUIT : covered ? BASE_LAYER : (worn?.sleeves ?? skin);
  const sock = (l: [Pt, Pt]) => `<polyline points="${l[0][0].toFixed(1)},${l[0][1].toFixed(1)} ${l[1][0].toFixed(1)},${l[1][1].toFixed(1)}" stroke="${kit.shorts}" stroke-width="15" stroke-linecap="round" fill="none"/>`;
  const legs = `${limb([-10, -62], legB!, legColour, kitted ? 15 : 18, INK, 9)}${limb([10, -62], legF!, legColour, kitted ? 15 : 18, INK, 9)}${kitted ? `${sock(legB!)}${sock(legF!)}` : ''}${worn && mine!.bottoms === 'skirt' ? skirtSvg([legB!, legF!], BOTTOM_COLOURS.skirt) : ''}`;
  const chest =
    outfit === 'suit'
      ? `<path d="M-10 -150 L0 -132 L10 -150 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="3"/><path d="M-6 -136 L6 -136 L9 -96 L0 -86 L-9 -96 Z" fill="${club}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`
      : kitted && kit.number
        ? `<text x="0" y="-102" text-anchor="middle" font-family="Archivo Black" font-size="26" fill="${kit.trim}"${st.flip ? ' transform="scale(-1 1)"' : ''}>${kit.number}</text>`
        : worn
          ? `${worn.chest}${mine!.scarf ? neckScarfSvg(club, kit.trim) : ''}`
        : outfit === 'fan'
          ? `<path d="M-20 -120 L20 -120" stroke="${kit.trim}" stroke-width="6" stroke-linecap="round"/>`
          : '';
  // A stool under the hips, its feet on the floor (the body is lowered by the pose's dy).
  const stool = seat && st.poseName.startsWith('sit') ? `<rect x="-30" y="-62" width="64" height="12" rx="5" fill="#B5793F" stroke="${INK}" stroke-width="4"/><path d="M-22 -50 L-26 ${-p.dy} M26 -50 L30 ${-p.dy}" stroke="#7A4E2D" stroke-width="8" stroke-linecap="round"/>` : '';
  const armBack = limb([-18, -140], armB!, sleeve, 13, hand, kit.gloves ? 10 : 7);
  const armFront = limb([18, -140], armF!, sleeve, 13, hand, kit.gloves ? 10 : 7);
  // A drummer's drum sits between the body and both arms, so every strike lands visibly on the head.
  const drumming = st.poseName === 'drum';
  // Braids: down behind the head to the shoulders, and combed back in rows on top.
  const plait = (x: number, dx: number) => `<path d="M${x} -190 q${dx} 26 ${dx * 0.7} 58" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/><path d="M${x} -186 q${dx} 26 ${dx * 0.7} 52" fill="none" stroke="#5A4636" stroke-width="4" stroke-dasharray="3 7" stroke-linecap="round"/>`;
  const generic = () => `${braids ? `${plait(-24, -9)}${plait(-15, -8)}${plait(24, 9)}` : ''}<circle cx="0" cy="-178" r="27" fill="${skin}" stroke="${INK}" stroke-width="4.5"/>
<path d="M-26 -186 Q-22 -210 2 -208 Q26 -208 26 -186 Q12 -198 -4 -196 Q-18 -196 -26 -186 Z" fill="${INK}"/>${braids ? `<path d="M-16 -204 Q-12 -198 -13 -194 M-5 -207 Q-2 -202 -3 -197 M7 -207 Q9 -202 9 -197 M17 -202 Q18 -198 18 -193" fill="none" stroke="#5A4636" stroke-width="3" stroke-linecap="round"/>` : ''}
${face(st.face, skin, ex)}`;
  const head = mine ? fanHeadSvg(mine, face(st.face, skin, ex), club, kit.trim, kitted) : generic();
  const body = `${stool}${legs}
${drumming ? '' : armBack}
<path d="M-24 -150 L24 -150 L20 -80 L-20 -80 Z" fill="${shirt}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
<rect x="-21" y="-82" width="42" height="24" rx="4" fill="${waist}" stroke="${INK}" stroke-width="4.5"/>
${chest}
${drumming ? `${props(st, club, T)}${armBack}${armFront}` : armFront}
${card ? `<rect x="${(armF![1][0] - 13).toFixed(1)}" y="${(armF![1][1] - 44).toFixed(1)}" width="26" height="36" rx="4" fill="${RED_CARD}" stroke="${INK}" stroke-width="4"/>` : ''}
${drumming ? '' : props(st, club, T)}
${ex ? `<g transform="translate(${ex.dx.toFixed(2)} ${ex.dy.toFixed(2)}) rotate(${ex.tilt.toFixed(2)} 0 -152)">${head}</g>` : head}`;
  const rot = p.rot ? ` rotate(${p.rot.toFixed(2)} 0 -68)` : '';
  // Shadow on the ground, then the figure.
  return `<ellipse cx="${st.x.toFixed(1)}" cy="${(st.y + 2).toFixed(1)}" rx="${(38 * st.s).toFixed(1)}" ry="${(9 * st.s).toFixed(1)}" fill="${INK}" fill-opacity="0.22"/><g transform="translate(${st.x.toFixed(1)} ${(st.y + p.dy * st.s).toFixed(1)}) scale(${(st.flip ? -st.s : st.s).toFixed(3)} ${st.s.toFixed(3)})${rot}">${body}</g>`;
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

/**
 * The stands: our club's half on the left, theirs on the right, as many rows up and as far
 * to each side as the frame shows (a portrait frame sees a tall stand, a wide one a long one).
 */
function standsSvg(home: string, away: string, mood: { home: CrowdMood; away: CrowdMood }, T: number, v: View) {
  const w = (v.x1 - v.x0).toFixed(1);
  let out = `<rect x="${v.x0.toFixed(1)}" y="${v.y0.toFixed(1)}" width="${w}" height="${(330 - v.y0).toFixed(1)}" fill="#20242C"/><rect x="${v.x0.toFixed(1)}" y="300" width="${w}" height="30" fill="${INK}"/>`;
  const top = Math.max(-30, Math.min(0, Math.floor((v.y0 - 70) / 62) - 1));
  for (let row = top; row < 4; row++) {
    const odd = ((row % 2) + 2) % 2;
    for (const i of span(v, 46, 22 + odd * 23)) {
      const side = i < 11 ? 'home' : 'away';
      const m = mood[side];
      const c = side === 'home' ? home : away;
      const x = 22 + i * 46 + odd * 23;
      const wob = Math.sin(T * Math.PI * 2 * (m === 'cheer' ? 2.6 : 0.6) + i * 1.7 + row * 2.3);
      const y = 70 + row * 62 + (m === 'cheer' ? -Math.abs(wob) * 12 : m === 'groan' ? 5 : wob * 1.5);
      out += `<circle cx="${x}" cy="${y.toFixed(1)}" r="15" fill="${c}" stroke="${INK}" stroke-width="3"/>`;
      if (m === 'cheer') out += `<path d="M${x - 14} ${(y - 6).toFixed(1)} l-8 -22 M${x + 14} ${(y - 6).toFixed(1)} l8 -22" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`;
      if (m === 'groan') out += `<path d="M${x - 15} ${(y - 2).toFixed(1)} q15 -16 30 0" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`;
    }
  }
  return out;
}

/** The pitch, its mown stripes down to the frame's bottom, the halfway line across it. */
const pitchSvg = (v: View) => {
  const x = v.x0.toFixed(1);
  const w = (v.x1 - v.x0).toFixed(1);
  const stripes = Array.from({ length: Math.max(0, Math.ceil((v.y1 - 330) / 140)) }, (_, i) => `<rect x="${x}" y="${330 + i * 140}" width="${w}" height="70" fill="#23964F"/>`).join('');
  const lineY = (px: number) => (530 - 0.05 * (px + 200)).toFixed(1);
  return `<rect x="${x}" y="330" width="${w}" height="${Math.max(0, v.y1 - 330).toFixed(1)}" fill="#1E8A4C"/>${stripes}<path d="M${x} ${lineY(v.x0)} L${v.x1.toFixed(1)} ${lineY(v.x1)}" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="5"/>`;
};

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
${verdict ? `<g transform="translate(500 570) scale(${(0.4 + 0.6 * verdict).toFixed(3)})"><path d="M-90 -90 L90 90 M90 -90 L-90 90" stroke="${VAR_ORANGE}" stroke-width="34" stroke-linecap="round"/></g>` : ''}
<rect x="470" y="790" width="60" height="70" fill="${INK}"/><rect x="380" y="850" width="240" height="22" rx="8" fill="${INK}"/>`;
}

/* ------------------------------------------------------------------- ball */

interface BallState {
  x: number;
  y: number;
  ground: number;
  spin: number;
  trail: Pt[];
  size: number;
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
    return { x, y, ground: keys[0]!.ground ?? y + 10, spin: T * (keys[0]!.attach !== undefined ? 300 : keys[0]!.s ? 0 : 300), trail: [], size: keys[0]!.s ?? 1 };
  }
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1]!.t < T) i++;
  const k0 = keys[i]!;
  const k1 = keys[i + 1];
  if (!k1 || k0.attach !== undefined) {
    const [x, y] = pos(k0, T);
    return { x, y, ground: k0.attach !== undefined ? y + 10 : (k0.ground ?? y + 10), spin: T * (k0.attach !== undefined ? 400 : 0), trail: [], size: k0.s ?? 1 };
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
  return { x, y, ground: lerp(g0, g1, u), spin: u * 900, trail, size: lerp(k0.s ?? 1, k1.s ?? 1, u) };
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
  /** The SIMULATION badge's distance from the frame's bottom, in pixels (above a ticker, say). */
  badgeBottom?: number;
  /**
   * The fan's banner picture (an embedded PNG/JPEG or a web address) and its shape (width ÷
   * height), hung where a banner would be. Given its shape, the whole picture shows.
   */
  banner?: string | { href: string; aspect: number | null } | null;
  /** The creator's own fan, who plays the lead on their side (`starOf`) in place of a made-up person. */
  fan?: MyFan | null;
  /** A friend's fan, who plays the lead on the rival's side (`rivalOf`), when they agreed to. */
  friend?: MyFan | null;
  /** The two fans' names on a shootout's board. */
  names?: ShootoutNames | null;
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

/** The rival side's lead: the one marked, else their first player, else their keeper. The same person in every beat of a moment. */
export const rivalOf = (scene: SimScene) => {
  for (const pick of [(a: SimActor) => !!a.lead, (a: SimActor) => a.role === 'villain', (a: SimActor) => a.role === 'villainKeeper']) {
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

/** A sung note (drawn, so it needs no font), bobbing as it rises. */
const musicNote = (k: number, colour: string, T: number) =>
  `<g transform="translate(0 ${(-20 * Math.sin(T * 5)).toFixed(1)}) scale(${k.toFixed(2)}) rotate(${(12 * Math.sin(T * 4)).toFixed(1)})"><path d="M8 -60 L8 18" stroke="${INK}" stroke-width="16" stroke-linecap="round"/><path d="M8 -60 q30 10 34 40" fill="none" stroke="${INK}" stroke-width="16" stroke-linecap="round"/><ellipse cx="-10" cy="20" rx="22" ry="16" fill="${colour}" stroke="${INK}" stroke-width="7" transform="rotate(-20 -10 20)"/><path d="M8 -60 L8 18" stroke="${colour}" stroke-width="6" stroke-linecap="round"/><path d="M8 -60 q30 10 34 40" fill="none" stroke="${colour}" stroke-width="6" stroke-linecap="round"/></g>`;

/** Confetti falling `t` seconds after it starts, in the given colours. */
function confetti(t: number, colours: string[], seed: number) {
  return Array.from({ length: 70 }, (_, i) => {
    const r = ((seed >>> (i % 24)) ^ (i * 2654435761)) >>> 0;
    const x0 = (r % 1100) - 50;
    const speed = 180 + (r % 160);
    const y = ((r >>> 8) % 400) - 420 + t * speed;
    const x = x0 + 30 * Math.sin(t * 3 + i);
    const spin = (t * 400 + i * 37) % 360;
    return y > 1050 ? '' : `<rect x="-9" y="-5" width="18" height="10" fill="${colours[i % colours.length]}" stroke="${INK}" stroke-width="2" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${spin.toFixed(0)}) scale(1 ${Math.cos(t * 8 + i).toFixed(2)})"/>`;
  }).join('');
}

/** A spray of droplets (coffee) or puffs (popcorn) from (x, y), `t` seconds in, thrown towards `dir`. */
function spray(t: number, x: number, y: number, dir: number, colour: string, seed: number) {
  return Array.from({ length: 16 }, (_, i) => {
    const r = ((seed >>> (i % 20)) ^ (i * 2246822519)) >>> 0;
    const vx = dir * (120 + (r % 260));
    const vy = -(260 + ((r >>> 9) % 300));
    const px = x + vx * t;
    const py = y + vy * t + 900 * t * t;
    const size = 6 + (r % 7);
    return py > y + 260 ? '' : `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${size}" fill="${colour}" stroke="${INK}" stroke-width="2"/>`;
  }).join('');
}

/** The creator's fan as a passenger: their happy face in the window, their sleeve on the arm out of it. */
const riderOf = (fan: MyFan, club: string) => {
  const { trim } = kitFor(club, 0);
  return { skin: SKIN_TONES[fan.skin], sleeve: fanTop(fan, club, trim).sleeves ?? undefined, head: fanHeadSvg(fan, face('happy', SKIN_TONES[fan.skin]), club, trim) };
};

/** What the My fan page plays: the fan alone in the street, waving hello, then dancing and celebrating, again and again. */
const FAN_STAGE: SimScene = {
  setting: 'street',
  actors: [{ role: 'hero', cast: 0, outfit: 'fan', keys: [{ t: 0, x: 500, y: 930, s: 2, pose: 'stand', face: 'happy' }, { t: 1.8, x: 500, y: 930, s: 2, pose: 'stand', face: 'smug' }, { t: 2.1, x: 500, y: 930, s: 2, pose: 'point', face: 'happy' }, { t: 3.4, x: 500, y: 930, s: 2, pose: 'dance', face: 'happy' }, { t: 5.4, x: 500, y: 930, s: 2, pose: 'celebrate', face: 'happy' }, { t: 7, x: 500, y: 930, s: 2, pose: 'celebrate', face: 'happy' }, { t: 7.4, x: 500, y: 930, s: 2, pose: 'stand', face: 'happy' }] }],
  camera: [{ t: 0, zoom: 1.38, cx: 500, cy: 640 }],
};
/** How long the fan's little show is, in seconds, before it starts again. */
export const FAN_STAGE_S = 7.6;
/** The fan's little show at `T` seconds, in a club's colours. */
export const fanStageSvg = (fan: MyFan, T: number, W: number, H: number, brand: LookBrand) => simFrameSvg(FAN_STAGE, ((T % FAN_STAGE_S) + FAN_STAGE_S) % FAN_STAGE_S, W, H, brand, 'my-fan', { badge: false, fan });

/** The fan's portrait, head and shoulders on their club's colour: a profile picture. */
export function fanPortraitSvg(fan: MyFan, size: number, club: string): string {
  const kit = kitFor(club, 0);
  const st: ActorState = { x: 500, y: 1900, s: 7.6, flip: false, face: 'happy', pose: POSES.stand, poseName: 'stand' };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="${LOOK_COLOURS.chalk}"/><path d="M0 1000 L0 620 L1000 260 L1000 1000 Z" fill="${club}"/><path d="M0 620 L1000 260" stroke="${INK}" stroke-width="14"/>${drawPlayer(st, kit, SKIN_TONES[fan.skin], false, 'fan', club, 0, undefined, undefined, false, fan)}</svg>`;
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
  // Two keepers take turns in a shootout: their club's shorts tell them apart.
  if (scene.shootout) {
    kits.heroKeeper = { ...kits.heroKeeper, shorts: brand.home };
    kits.villainKeeper = { ...kits.villainKeeper, shorts: brand.away };
  }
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

  // Camera, kept inside the stage, plus any shake. Once the script's camera has finished, it
  // keeps pushing in slowly, so a scene that runs on never freezes.
  const cam = { ...cameraAt(scene.camera, T) };
  const camEnd = scene.camera?.length ? scene.camera[scene.camera.length - 1]!.t : Infinity;
  if (T > camEnd) cam.zoom *= 1 + Math.min(0.15, 0.035 * (T - camEnd));
  const talk = scene.talk;
  const chant = scene.chant;
  // The picture jumps a little on every drum beat.
  if (chant?.drum && T >= chant.start && T < chant.end) cam.zoom *= 1 + 0.012 * Math.exp(-6 * ((((T - chant.start) / chant.step) % 1)));
  if (opts.camera === 'close' && talk) {
    // A conversation's camera already goes to whoever speaks: closer still, on them.
    cam.zoom *= 1.22;
  } else if (opts.camera === 'close') {
    // Closer, and mostly on the fan's player (their upper body).
    cam.zoom *= 1.3;
    if (star >= 0) {
      const st = actorAt(scene.actors[star]!, T, phases[star]!, chant);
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

  // The part of the world this frame shows: the set is drawn out to it, so it fills any frame shape.
  const world = (px: number, py: number) => [((px - ox) / k - 500) / z + cx, ((py - oy) / k - 500) / z + cy] as const;
  const [vx0, vy0] = world(0, 0);
  const [vx1, vy1] = world(W, H);
  const view: View = { x0: vx0 - 60, y0: vy0 - 60, x1: vx1 + 60, y1: vy1 + 60 };

  const parts: string[] = [];
  const setting = scene.setting ?? 'stadium';
  if (setting === 'stadium') parts.push(standsSvg(brand.home, brand.away, crowdAt(scene.crowd, T), T, view), scene.shootout ? boxSvg(view) : pitchSvg(view));
  else parts.push(settingSvg(setting, brand.home, brand.away, T, view, chant));
  // The fan's banner, in the background: over the stand, on a wall or screen, held up, across the street.
  const banner = safeBannerHref(typeof opts.banner === 'string' ? opts.banner : opts.banner?.href);
  const bannerAspect = typeof opts.banner === 'object' ? (opts.banner?.aspect ?? null) : null;
  if (banner && setting !== 'road') {
    const spot = BANNER_SPOTS[setting];
    // A screen keeps its shape and letterboxes the picture; a cloth or poster takes the picture's shape.
    const b = spot.style === 'screen' ? spot : fitBanner(spot, bannerAspect, spot.style === 'cloth' ? 'top' : 'middle');
    parts.push(bannerArt(banner, b.x, b.y, b.w, b.h, spot.style, T));
  }
  if (scene.tv) {
    // The TV plays a pitch moment: the same engine, drawn small inside the screen.
    const tv = scene.tv;
    const inner = simFrameSvg(MOMENT_SCENES[tv.moment][tv.beat], Math.max(0, T - tv.at), tv.w, tv.h, brand, `${seed}:tv`, { badge: false, heroNumber: opts.heroNumber });
    parts.push(tvFrame(tv.x, tv.y, tv.w, tv.h, tv.wall !== false), inner.replace(/^<svg ([^>]*?)width="[\d.]+" height="[\d.]+"/, `<svg $1x="${tv.x}" y="${tv.y}" width="${tv.w}" height="${tv.h}"`));
  }
  if (scene.varScreen) parts.push(varSvg(brand.away, T, scene.varScreen.linesBy, scene.varScreen.verdictAt));
  if (scene.goal) parts.push(goalSvg(scene.goal[0], scene.goal[1]));
  if (scene.shootout) parts.push(frontGoalSvg(scene.shootout.net, T - scene.shootout.at));
  if (scene.spot) parts.push(`<ellipse cx="${scene.spot[0]}" cy="${scene.spot[1]}" rx="10" ry="4" fill="#FFFFFF"/>`);

  // Actors and the ball, drawn back to front by ground position.
  const rival = opts.friend ? rivalOf(scene) : -1;
  const ball = scene.ball ? ballAt(scene.ball, scene.actors, T, phases) : null;
  const items: { y: number; svg: string }[] = scene.actors.map((a, i) => {
    const st = actorAt(a, T, phases[i]!, chant);
    const club = a.role === 'villain' || a.role === 'villainKeeper' ? brand.away : brand.home;
    const ex = talk && a.speaker ? expressionAt(talk, a.speaker, st.face, T) : chant && a.chants ? chantExpression(chant, a.chants, T, i) : undefined;
    const mine = i === star && (a.role === 'hero' || a.role === 'heroKeeper') ? (opts.fan ?? null) : i === rival ? (opts.friend ?? null) : null;
    return { y: st.y, svg: drawPlayer(st, kitOf(a, i), skin(a.cast), st.poseName === 'cardUp', a.outfit, club, T, a.seat, ex, a.braids, mine) };
  });
  if (setting === 'studio') items.push({ y: 1010, svg: studioDesk(brand.home, brand.away) });
  if (setting === 'terrace') items.push({ y: 760, svg: terraceRail(view) });
  if (scene.vehicle) {
    const v = scene.vehicle;
    const keys = v.keys;
    let x = keys[0]!.x;
    let travelled = 0;
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i]!;
      const b = keys[i + 1]!;
      if (T >= b.t) travelled += Math.abs(b.x - a.x);
      else if (T > a.t) {
        const u = (T - a.t) / (b.t - a.t);
        travelled += Math.abs(b.x - a.x) * u;
        x = lerp(a.x, b.x, u);
        break;
      }
      x = b.x;
    }
    if (T <= keys[0]!.t) x = keys[0]!.x;
    items.push({ y: v.y, svg: minibus(x, v.y, v.s ?? 1, travelled / 44, v.riders.map((c) => (c === 0 && opts.fan ? riderOf(opts.fan, brand.home) : { skin: skin(c) })), brand.home, T, banner, bannerAspect) });
  }
  if (scene.flag) {
    const [fx, fy] = scene.flag;
    items.push({
      y: fy,
      svg: `<path d="M${fx - 46} ${fy} A46 18 0 0 1 ${fx} ${fy - 18}" fill="none" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="4"/><line x1="${fx}" y1="${fy}" x2="${fx}" y2="${fy - 150}" stroke="${INK}" stroke-width="7" stroke-linecap="round"/><path d="M${fx} ${fy - 150} L${fx - 56 - 6 * Math.sin(T * 9)} ${fy - 132} L${fx} ${fy - 112} Z" fill="${LIME}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
    });
  }
  if (ball) {
    const height = Math.max(0, ball.ground - ball.y - 10);
    const shadow = `<ellipse cx="${ball.x.toFixed(1)}" cy="${ball.ground.toFixed(1)}" rx="${Math.max(6, 16 - height * 0.03).toFixed(1)}" ry="${Math.max(2, 5 - height * 0.01).toFixed(1)}" fill="${INK}" fill-opacity="${Math.max(0.08, 0.3 - height * 0.0006).toFixed(2)}"/>`;
    const trail = ball.trail.length > 1 ? `<polyline points="${ball.trail.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-dasharray="4 18" stroke-linecap="round" stroke-opacity="0.85"/>` : '';
    items.push({ y: ball.ground, svg: `${shadow}${trail}${drawBall(ball.x, ball.y, ball.spin, 17 * ball.size)}` });
  }
  items.sort((a, b) => a.y - b.y);
  parts.push(...items.map((i) => i.svg));

  // Effects that pop: bursts, question marks and words (on-screen ones after the camera).
  const hud: string[] = [];
  for (const e of scene.effects ?? []) {
    if (e.kind === 'shake' || e.kind === 'flash' || e.kind === 'sound' || T < e.t || T > e.t + e.dur) continue;
    if (e.kind === 'confetti') {
      const club = e.colour === 'villain' ? brand.away : brand.home;
      parts.push(confetti(T - e.t, [club, LIME, '#FFFFFF', club], h));
      continue;
    }
    if (e.kind === 'spray') {
      parts.push(spray(T - e.t, e.x ?? 500, e.y ?? 500, e.dir ?? 1, e.colour ?? '#5A3A22', h));
      continue;
    }
    const u = (T - e.t) / e.dur;
    const pop = e.steady ? 1 : u < 0.25 ? 0.3 + (u / 0.25) * 0.95 : u < 0.4 ? 1.25 - ((u - 0.25) / 0.15) * 0.25 : 1;
    const fade = e.steady ? 1 : u > 0.8 ? 1 - (u - 0.8) / 0.2 : 1;
    const x = e.x ?? 500;
    const y = e.y ?? 500;
    const word = (text: string, size: number, fill: string) =>
      `<text x="0" y="${(size / 3).toFixed(1)}" text-anchor="middle" font-family="Archivo Black" font-size="${size}" fill="${fill}" stroke="${INK}" stroke-width="${Math.max(4, size / 14).toFixed(1)}" paint-order="stroke" stroke-linejoin="round">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</text>`;
    const inner =
      e.kind === 'burst'
        ? burst(0, 0, e.r ?? 60, e.colour ?? LIME)
        : e.kind === 'text'
          ? word(e.text ?? '', e.r ?? 80, e.colour ?? '#FFFFFF')
          : e.kind === 'note'
            ? musicNote((e.r ?? 80) / 80, e.colour ?? '#FFFFFF', T)
            : word('?', e.r ?? 90, '#FFFFFF');
    const size = pop * fade;
    if (size > 0.02) (e.hud ? hud : parts).push(`<g transform="translate(${x} ${y}) scale(${size.toFixed(3)})">${inner}</g>`);
  }

  const flash = (scene.effects ?? []).find((e) => e.kind === 'flash' && T >= e.t && T <= e.t + e.dur);
  const flashAlpha = flash ? 0.7 * (1 - (T - flash.t) / flash.dur) : 0;
  const badge = opts.badge === false ? '' : (() => {
    const text = brand.language === 'am' ? 'ምናባዊ ትዕይንት' : 'SIMULATION';
    const bw = brand.language === 'am' ? 300 : 260;
    return `<rect x="28" y="922" width="${bw}" height="52" rx="26" fill="${INK}"/><text x="${28 + bw / 2}" y="957" text-anchor="middle" font-family="${brand.language === 'am' ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="26" fill="#FFFFFF" letter-spacing="${brand.language === 'am' ? 0 : 3}">${text}</text>`;
  })();

  // The speaker's words in a bubble, on the screen (the camera doesn't scale it), above their head.
  const bubble = (() => {
    if (!talk?.bubbles) return '';
    const at = lineAt(talk, T);
    const line = talk.lines[at < 0 ? talk.lines.reduce((best, l, i) => (l.to <= T ? i : best), 0) : at];
    const who = scene.actors.findIndex((a) => a.speaker === line?.speaker);
    if (!line || who < 0) return '';
    const st = actorAt(scene.actors[who]!, T, phases[who]!);
    const px = ox + k * (500 + z * (st.x - cx));
    const mine = line.speaker === 'hero';
    const look = mine ? opts.fan : opts.friend;
    const top = oy + k * (500 + z * (st.y + (st.pose.dy - (look ? fanHeadTop(look) : 214)) * st.s - cy));
    const colour = mine ? brand.home : brand.away;
    const label = mine ? brand.homeLabel : brand.awayLabel;
    return bubbleSvg(talk, T, { W, H, k, head: { x: px, top } }, label ? { label, colour, ink: luminance(colour) > 0.36 ? INK : '#FFFFFF' } : null);
  })();

  const words = chant?.words ? chantWordsSvg(chant, T, { W, H, k }, brand.home) : '';
  if (scene.shootout) hud.push(shootoutHud(scene.shootout, T, brand, opts.names));

  // The badge sits at the frame's bottom left (above whatever the caller keeps there).
  const badgeY = H - (opts.badgeBottom ?? 0) - S;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${SETTING_FILL[setting][1]}"/>
<g transform="translate(${ox.toFixed(1)} ${oy.toFixed(1)}) scale(${k.toFixed(5)})">
<g transform="translate(500 500) scale(${z.toFixed(4)}) translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})">
${parts.join('\n')}
</g>${hud.join('')}
</g>
${flashAlpha > 0 ? `<rect width="${W}" height="${H}" fill="#FFFFFF" fill-opacity="${flashAlpha.toFixed(2)}"/>` : ''}
${bubble}${words}<g transform="translate(0 ${badgeY.toFixed(1)}) scale(${k.toFixed(5)})">${badge}</g>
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

/**
 * The honesty badge alone, on a transparent frame: "AI VIDEO" for a clip an AI video
 * service made (the animations carry SIMULATION). Same size and place as the animations' badge.
 */
export function aiBadgeSvg(W: number, H: number, language: 'en' | 'am', badgeBottom = 0): string {
  const S = Math.min(W, H);
  const k = S / 1000;
  const am = language === 'am';
  const text = am ? 'በAI የተሰራ ቪዲዮ' : 'AI VIDEO';
  const bw = am ? 300 : 220;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<g transform="translate(0 ${(H - badgeBottom - S).toFixed(1)}) scale(${k.toFixed(5)})"><rect x="28" y="922" width="${bw}" height="52" rx="26" fill="${INK}"/><text x="${28 + bw / 2}" y="957" text-anchor="middle" font-family="${am ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="26" fill="#FFFFFF" letter-spacing="${am ? 0 : 3}">${text}</text></g>
</svg>`;
}

