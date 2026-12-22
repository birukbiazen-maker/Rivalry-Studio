import { LOOK_COLOURS, type LookBrand, type PitchMoment } from '@rivalry/shared';

/**
 * Pitch moments: simulated football moments acted out by ORIGINAL cartoon
 * players in the two clubs' colours. No real people, faces, names or crests:
 * the players are generic figures, and every picture carries a SIMULATION badge.
 * Your club is the hero; the rival takes the embarrassment.
 *
 * Each moment is three beats (set-up, the moment, the reaction), each drawn on a
 * square stage centred in the frame, so the matchday sticker shows all of it.
 */

const { ink: INK, lime: LIME } = LOOK_COLOURS;
const KEEPER = '#FF8A00';
const SKINS = ['#8A5A3B', '#5C3A24', '#C8A27A', '#3B2417', '#A66E4A', '#6E4529'];

type Pose = 'stand' | 'run' | 'kick' | 'handsOnHead' | 'celebrate' | 'dive' | 'slide' | 'fall' | 'crouch';
type Face = 'neutral' | 'happy' | 'shock' | 'smug' | 'despair';
interface Kit {
  shirt: string;
  shorts: string;
  trim: string;
  number: number;
  gloves?: boolean;
}
interface Figure {
  x: number;
  y: number;
  s: number;
  kit: Kit;
  pose: Pose;
  face: Face;
  skin: string;
  flip?: boolean;
}

type Pt = [number, number];
interface PoseData {
  arms: [Pt, Pt][];
  legs: [Pt, Pt][];
  rot?: number;
  dy?: number;
}

/** Joint positions (elbow, hand) / (knee, foot) in a figure's own units, facing right, feet at y=0. */
const POSES: Record<Pose, PoseData> = {
  stand: { arms: [[[-28, -112], [-32, -84]], [[28, -112], [32, -84]]], legs: [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]] },
  crouch: { arms: [[[-40, -112], [-54, -96]], [[40, -112], [54, -96]]], legs: [[[-26, -40], [-24, 0]], [[26, -40], [24, 0]]], dy: 14 },
  run: { arms: [[[-34, -118], [-48, -100]], [[30, -118], [44, -134]]], legs: [[[-24, -34], [-54, -20]], [[26, -40], [30, 0]]], rot: 8 },
  kick: { arms: [[[-40, -140], [-64, -150]], [[34, -128], [54, -118]]], legs: [[[-6, -30], [-10, 0]], [[30, -52], [68, -74]]], rot: -6 },
  handsOnHead: { arms: [[[-40, -168], [-14, -198]], [[40, -168], [14, -198]]], legs: [[[-12, -30], [-14, 0]], [[12, -30], [14, 0]]] },
  celebrate: { arms: [[[-36, -180], [-50, -220]], [[36, -180], [50, -220]]], legs: [[[-16, -30], [-28, 0]], [[16, -30], [28, 0]]], dy: -24 },
  dive: { arms: [[[-12, -196], [-8, -232]], [[12, -196], [8, -232]]], legs: [[[-8, -30], [-12, 0]], [[10, -34], [22, -6]]], rot: 68, dy: -40 },
  slide: { arms: [[[-34, -112], [-50, -84]], [[30, -124], [46, -146]]], legs: [[[-10, -30], [-30, -8]], [[22, -40], [10, 0]]], rot: -64, dy: 52 },
  fall: { arms: [[[-34, -170], [-30, -206]], [[34, -170], [50, -196]]], legs: [[[-14, -30], [-32, -10]], [[14, -30], [30, -4]]], rot: 72, dy: 40 },
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const HIP: Pt = [0, -68];

function limb(from: Pt, [mid, end]: [Pt, Pt], colour: string, w: number, endColour?: string, endR = 0) {
  return `<polyline points="${from.join(',')} ${mid.join(',')} ${end.join(',')}" fill="none" stroke="${INK}" stroke-width="${w + 7}" stroke-linecap="round" stroke-linejoin="round"/>
<polyline points="${from.join(',')} ${mid.join(',')} ${end.join(',')}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>${endColour ? `<circle cx="${end[0]}" cy="${end[1]}" r="${endR}" fill="${endColour}" stroke="${INK}" stroke-width="3.5"/>` : ''}`;
}

/** A face that reads on every skin tone: eyes always have whites, lines are light on dark skin. */
function face(kind: Face, skin: string) {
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
function player(f: Figure) {
  const p = POSES[f.pose];
  const [armB, armF] = p.arms;
  const [legB, legF] = p.legs;
  const sock = f.kit.shorts;
  const hand = f.kit.gloves ? '#FFFFFF' : f.skin;
  const body = `
${limb([-10, -62], legB!, f.skin, 15, INK, 9)}
${limb([10, -62], legF!, f.skin, 15, INK, 9)}
<polyline points="${legB![0].join(',')} ${legB![1].join(',')}" stroke="${sock}" stroke-width="15" stroke-linecap="round" fill="none"/>
<polyline points="${legF![0].join(',')} ${legF![1].join(',')}" stroke="${sock}" stroke-width="15" stroke-linecap="round" fill="none"/>
${limb([-18, -140], armB!, f.skin, 13, hand, f.kit.gloves ? 10 : 7)}
<path d="M-24 -150 L24 -150 L20 -80 L-20 -80 Z" fill="${f.kit.shirt}" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>
<rect x="-21" y="-82" width="42" height="24" rx="4" fill="${f.kit.shorts}" stroke="${INK}" stroke-width="4.5"/>
<text x="0" y="-102" text-anchor="middle" font-family="Archivo Black" font-size="26" fill="${f.kit.trim}"${f.flip ? ' transform="scale(-1 1)"' : ''}>${f.kit.number}</text>
${limb([18, -140], armF!, f.skin, 13, hand, f.kit.gloves ? 10 : 7)}
<circle cx="0" cy="-178" r="27" fill="${f.skin}" stroke="${INK}" stroke-width="4.5"/>
<path d="M-26 -186 Q-22 -210 2 -208 Q26 -208 26 -186 Q12 -198 -4 -196 Q-18 -196 -26 -186 Z" fill="${INK}"/>
${face(f.face, f.skin)}`;
  const rot = p.rot ? ` rotate(${p.rot} ${HIP[0]} ${HIP[1]})` : '';
  return `<g transform="translate(${f.x} ${f.y + (p.dy ?? 0) * f.s}) scale(${f.flip ? -f.s : f.s} ${f.s})${rot}">${body}</g>`;
}

const ball = (x: number, y: number, r = 17) =>
  `<g transform="translate(${x} ${y})"><circle r="${r}" fill="#FFFFFF" stroke="${INK}" stroke-width="4"/><path d="M0 ${-r * 0.45} L${r * 0.43} ${-r * 0.14} L${r * 0.27} ${r * 0.38} L${-r * 0.27} ${r * 0.38} L${-r * 0.43} ${-r * 0.14} Z" fill="${INK}"/></g>`;

const trail = (d: string) => `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-dasharray="4 18" stroke-linecap="round" opacity="0.9"/>`;

const burst = (x: number, y: number, r: number, colour: string = LIME) => {
  const pts = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 ? r * 0.55 : r;
    return `${(x + Math.cos(a) * rr).toFixed(1)},${(y + Math.sin(a) * rr).toFixed(1)}`;
  }).join(' ');
  return `<polygon points="${pts}" fill="${colour}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
};

/** A goal seen at an angle, mouth facing left. */
const goal = (x: number, y: number) => `
<path d="M${x} ${y} L${x + 150} ${y - 30} L${x + 150} ${y + 190} L${x} ${y + 220} Z" fill="#FFFFFF" fill-opacity="0.18"/>
${Array.from({ length: 6 }, (_, i) => `<line x1="${x + i * 25}" y1="${y - i * 5}" x2="${x + i * 25}" y2="${y + 220 - i * 5}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2.5"/>`).join('')}
${Array.from({ length: 8 }, (_, i) => `<line x1="${x}" y1="${y + i * 28}" x2="${x + 150}" y2="${y - 30 + i * 28}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2.5"/>`).join('')}
<path d="M${x} ${y + 220} L${x} ${y} L${x + 150} ${y - 30} L${x + 150} ${y + 190}" fill="none" stroke="#FFFFFF" stroke-width="13" stroke-linejoin="round"/>
<path d="M${x} ${y + 220} L${x} ${y} L${x + 150} ${y - 30} L${x + 150} ${y + 190}" fill="none" stroke="${INK}" stroke-width="3" stroke-linejoin="round" opacity="0.5"/>`;

/** Stands with fans in the two colours; `cheering` puts their arms up. */
function stands(home: string, away: string, cheering: 'home' | 'away' | null) {
  let out = `<rect x="0" y="0" width="1000" height="330" fill="#20242C"/><rect x="0" y="300" width="1000" height="30" fill="${INK}"/>`;
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 22; i++) {
      const x = 22 + i * 46 + (row % 2) * 23;
      const y = 70 + row * 62;
      const side = i < 11 ? 'home' : 'away';
      const c = side === 'home' ? home : away;
      out += `<circle cx="${x}" cy="${y}" r="15" fill="${c}" stroke="${INK}" stroke-width="3"/>`;
      if (cheering === side) out += `<path d="M${x - 14} ${y - 6} l-8 -22 M${x + 14} ${y - 6} l8 -22" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`;
    }
  }
  return out;
}

const pitch = () =>
  `<rect x="0" y="330" width="1000" height="670" fill="#1E8A4C"/>${Array.from({ length: 5 }, (_, i) => `<rect x="0" y="${330 + i * 140}" width="1000" height="70" fill="#23964F"/>`).join('')}`;

/** The VAR screen: a monitor with the two offside lines. */
const varScreen = (away: string) => `
<rect x="170" y="360" width="660" height="420" rx="26" fill="${INK}"/>
<rect x="196" y="386" width="608" height="368" rx="12" fill="#1E8A4C"/>
<line x1="430" y1="386" x2="380" y2="754" stroke="#FF5A36" stroke-width="9"/>
<line x1="470" y1="386" x2="420" y2="754" stroke="${LIME}" stroke-width="9"/>
<circle cx="470" cy="560" r="30" fill="${away}" stroke="${INK}" stroke-width="5"/>
<circle cx="380" cy="590" r="30" fill="#FFFFFF" stroke="${INK}" stroke-width="5"/>
<text x="222" y="446" font-family="Archivo Black" font-size="46" fill="#FFFFFF">VAR</text>
<rect x="470" y="790" width="60" height="70" fill="${INK}"/><rect x="380" y="850" width="240" height="22" rx="8" fill="${INK}"/>`;

const kit = (shirt: string, number: number): Kit => {
  const light = luminance(shirt) > 0.36;
  return { shirt, shorts: light ? INK : '#FFFFFF', trim: light ? INK : '#FFFFFF', number };
};
const keeperKit = (other: string[], number = 1): Kit => {
  const shirt = other.some((c) => c.toUpperCase() === KEEPER) ? '#7A3CFF' : KEEPER;
  return { shirt, shorts: INK, trim: '#FFFFFF', number, gloves: true };
};

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export interface MomentBeat {
  caption: { en: string; am: string };
  narration: { en: string; am: string };
  visualPrompt: string;
  durationMs: number;
  motion: 'zoom_in' | 'zoom_out' | 'still';
}

/** Captions, narration and timing for each beat. Fiction about generic players; no names. */
export const MOMENT_BEATS: Record<PitchMoment, [MomentBeat, MomentBeat, MomentBeat]> = {
  penalty_miss: [
    { caption: { en: 'Penalty. Big moment.', am: 'ፍፁም ቅጣት ምት። ትልቅ ጊዜ።' }, narration: { en: 'Penalty. One kick. The whole city is watching.', am: 'ፍፁም ቅጣት ምት። አንድ ምት። ከተማው በሙሉ እያየ ነው።' }, visualPrompt: 'Cartoon: a footballer in the rival kit stands over the ball at the penalty spot, a goalkeeper waits on the line, packed stands. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'Row Z says thanks.', am: 'ኳሷ ወደ ሰማይ ሄደች።' }, narration: { en: 'And that ball is still climbing.', am: 'ኳሷ አሁንም ወደ ላይ እየወጣች ነው።' }, visualPrompt: 'Cartoon: the penalty taker strikes and the ball flies high over the crossbar into the crowd. Flat comic style, motion lines, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Practise. Please.', am: 'እባክህ ተለማመድ።' }, narration: { en: 'Maybe next season. Maybe.', am: 'ምናልባት በሚቀጥለው ዓመት።' }, visualPrompt: 'Cartoon: the penalty taker holds their head in despair while the goalkeeper grins and fans cheer. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  screamer: [
    { caption: { en: 'From way out there?', am: 'ከዚያ ርቀት?' }, narration: { en: 'Surely not from way out there.', am: 'ከዚያ ርቀት ሊመታ ነው?' }, visualPrompt: 'Cartoon: a footballer runs with the ball far from goal, a defender chasing. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'TOP. CORNER.', am: 'ከላይኛው ጥግ!' }, narration: { en: 'Top corner. The keeper had no chance.', am: 'ከላይኛው ጥግ! በረኛው ምንም ማድረግ አልቻለም።' }, visualPrompt: 'Cartoon: a long-range shot rockets into the top corner while the goalkeeper dives too late. Flat comic style, motion lines, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Frame it.', am: 'ይህን በፍሬም ስቀሉት።' }, narration: { en: 'Somebody frame that one.', am: 'ይህንን ጎል በፍሬም ስቀሉት።' }, visualPrompt: 'Cartoon: the scorer celebrates with arms up while the goalkeeper lies stunned on the grass. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  tackle: [
    { caption: { en: 'Clear run on goal…', am: 'ወደ ግብ ነፃ ሩጫ…' }, narration: { en: 'A clear run on goal. Or so they thought.', am: 'ወደ ግብ ነፃ ሩጫ። እንደዚያ መስሏቸው ነበር።' }, visualPrompt: 'Cartoon: an attacker dribbles towards goal while a defender closes in from behind. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'Not today.', am: 'ዛሬ አይሆንም።' }, narration: { en: 'Not today. Clean as you like.', am: 'ዛሬ አይሆንም። ንፁህ ቅልበሳ።' }, visualPrompt: 'Cartoon: the defender makes a clean sliding tackle and wins the ball; the attacker is in mid-air. Flat comic style, impact burst, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Ball first. Always.', am: 'መጀመሪያ ኳሱ።' }, narration: { en: 'Ball first. Every single time.', am: 'ሁልጊዜ መጀመሪያ ኳሱ።' }, visualPrompt: 'Cartoon: the defender celebrates while the attacker sits on the grass, shocked. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  keeper_save: [
    { caption: { en: 'Shot incoming!', am: 'ምት እየመጣ ነው!' }, narration: { en: 'Here comes the shot.', am: 'ምቱ እየመጣ ነው።' }, visualPrompt: 'Cartoon: an attacker shoots at goal, the goalkeeper set on the line. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'SAVED.', am: 'አዳነ!' }, narration: { en: 'Saved! What a stop.', am: 'አዳነ! እንዴት ያለ ማዳን።' }, visualPrompt: 'Cartoon: the goalkeeper flies across the goal and stops the ball with their gloves. Flat comic style, impact burst, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Brick wall.', am: 'የጡብ ግድግዳ።' }, narration: { en: 'Nothing gets past today.', am: 'ዛሬ ምንም አያልፍም።' }, visualPrompt: 'Cartoon: the goalkeeper celebrates while the shooter holds their head. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  open_goal_miss: [
    { caption: { en: 'Empty net. Easy.', am: 'ባዶ ግብ። ቀላል።' }, narration: { en: 'Empty net. The easiest goal of the season.', am: 'ባዶ ግብ። የዓመቱ ቀላሉ ጎል።' }, visualPrompt: 'Cartoon: an attacker alone in front of an empty goal, the goalkeeper lying far away. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: '…how?', am: '…እንዴት?' }, narration: { en: 'How? Just how?', am: 'እንዴት? በእውነት እንዴት?' }, visualPrompt: 'Cartoon: the attacker shoots and the ball goes wide of the empty goal. Flat comic style, motion lines, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Still thinking about it.', am: 'ሳምንቱን ሙሉ ያስቡበታል።' }, narration: { en: "They'll be thinking about this one all week.", am: 'ይህን ሳምንቱን ሙሉ ያስቡበታል።' }, visualPrompt: 'Cartoon: the attacker holds their head in despair while fans in the stands laugh. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  var_offside: [
    { caption: { en: "They think they've scored.", am: 'ጎል ያገቡ መስሏቸዋል።' }, narration: { en: "They think they've scored. Look at that celebration.", am: 'ጎል ያገቡ መስሏቸዋል። ደስታቸውን ተመልከቱ።' }, visualPrompt: 'Cartoon: a footballer celebrates wildly, the ball in the net behind them. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'VAR is checking…', am: 'VAR እያጣራ ነው…' }, narration: { en: 'Hold on. VAR is checking.', am: 'ቆይ። VAR እያጣራ ነው።' }, visualPrompt: 'Cartoon: a video review monitor shows two offside lines across a pitch. Flat comic style, no real people, no logos.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Offside. Sit down.', am: 'ከጨዋታ ውጪ። ተቀመጡ።' }, narration: { en: 'Offside. You can sit down now.', am: 'ከጨዋታ ውጪ። አሁን መቀመጥ ትችላላችሁ።' }, visualPrompt: 'Cartoon: the celebrating footballer freezes in shock while a defender looks smug. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
};

/** Draws one beat of a pitch moment as an SVG of W×H. `seed` keeps the cast the same across the beats. */
export function momentSvg(moment: PitchMoment, beat: 0 | 1 | 2, W: number, H: number, brand: LookBrand, seed: string): string {
  const h = hash(seed);
  const skin = (k: number) => SKINS[(h >>> (k * 3)) % SKINS.length]!;
  const hero = kit(brand.home, 4 + (h % 6));
  const heroKeeper = keeperKit([brand.home, brand.away]);
  const villain = kit(brand.away, 7 + ((h >>> 4) % 4));
  const villainKeeper = keeperKit([brand.home, brand.away]);
  const S = Math.min(W, H);
  const ox = (W - S) / 2;
  const oy = (H - S) / 2;
  const scale = S / 1000;
  const parts: string[] = [];
  let cheering: 'home' | 'away' | null = null;
  const add = (...p: string[]) => parts.push(...p);

  switch (moment) {
    case 'penalty_miss':
      if (beat === 0) add(goal(760, 430), `<ellipse cx="520" cy="842" rx="10" ry="4" fill="#FFFFFF"/>`, player({ x: 820, y: 660, s: 1, kit: heroKeeper, pose: 'crouch', face: 'smug', skin: skin(1), flip: true }), ball(540, 830), player({ x: 420, y: 860, s: 1.45, kit: villain, pose: 'stand', face: 'neutral', skin: skin(0) }));
      if (beat === 1) add(goal(760, 430), trail('M560 820 Q760 520 930 120'), ball(930, 120, 20), burst(930, 120, 54, '#FFFFFF'), player({ x: 820, y: 660, s: 1, kit: heroKeeper, pose: 'stand', face: 'shock', skin: skin(1), flip: true }), player({ x: 470, y: 860, s: 1.45, kit: villain, pose: 'kick', face: 'shock', skin: skin(0) }));
      if (beat === 2) {
        cheering = 'home';
        add(goal(760, 430), player({ x: 830, y: 680, s: 1.05, kit: heroKeeper, pose: 'celebrate', face: 'smug', skin: skin(1), flip: true }), player({ x: 440, y: 870, s: 1.5, kit: villain, pose: 'handsOnHead', face: 'despair', skin: skin(0) }));
      }
      break;
    case 'screamer':
      if (beat === 0) add(goal(820, 460), player({ x: 880, y: 690, s: 0.8, kit: villainKeeper, pose: 'crouch', face: 'neutral', skin: skin(2), flip: true }), player({ x: 200, y: 880, s: 1.2, kit: villain, pose: 'run', face: 'shock', skin: skin(3) }), player({ x: 430, y: 870, s: 1.45, kit: hero, pose: 'run', face: 'smug', skin: skin(0) }), ball(560, 860));
      if (beat === 1) add(goal(820, 460), trail('M560 840 Q740 380 900 470'), ball(905, 468, 20), burst(905, 468, 60), player({ x: 860, y: 640, s: 0.85, kit: villainKeeper, pose: 'dive', face: 'shock', skin: skin(2), flip: true }), player({ x: 450, y: 870, s: 1.45, kit: hero, pose: 'kick', face: 'happy', skin: skin(0) }));
      if (beat === 2) {
        cheering = 'home';
        add(goal(820, 460), player({ x: 860, y: 720, s: 0.9, kit: villainKeeper, pose: 'fall', face: 'shock', skin: skin(2), flip: true }), player({ x: 430, y: 880, s: 1.55, kit: hero, pose: 'celebrate', face: 'happy', skin: skin(0) }));
      }
      break;
    case 'tackle':
      if (beat === 0) add(player({ x: 600, y: 860, s: 1.4, kit: villain, pose: 'run', face: 'smug', skin: skin(3) }), ball(720, 850), player({ x: 280, y: 870, s: 1.4, kit: hero, pose: 'run', face: 'neutral', skin: skin(0) }));
      if (beat === 1) add(burst(690, 820, 70), ball(800, 760), trail('M690 830 Q760 760 800 760'), player({ x: 650, y: 760, s: 1.35, kit: villain, pose: 'fall', face: 'shock', skin: skin(3) }), player({ x: 470, y: 880, s: 1.4, kit: hero, pose: 'slide', face: 'happy', skin: skin(0) }));
      if (beat === 2) {
        cheering = 'home';
        add(ball(880, 860), player({ x: 680, y: 880, s: 1.3, kit: villain, pose: 'fall', face: 'shock', skin: skin(3) }), `<text x="700" y="560" font-family="Archivo Black" font-size="80" fill="#FFFFFF" stroke="${INK}" stroke-width="5">?</text>`, player({ x: 330, y: 880, s: 1.5, kit: hero, pose: 'celebrate', face: 'happy', skin: skin(0) }));
      }
      break;
    case 'keeper_save':
      if (beat === 0) add(goal(760, 430), player({ x: 830, y: 660, s: 1, kit: heroKeeper, pose: 'crouch', face: 'neutral', skin: skin(1), flip: true }), player({ x: 400, y: 870, s: 1.45, kit: villain, pose: 'kick', face: 'smug', skin: skin(3) }), ball(520, 800), trail('M520 800 Q620 720 700 640'));
      if (beat === 1) add(goal(760, 430), burst(820, 500, 64), player({ x: 800, y: 600, s: 1.05, kit: heroKeeper, pose: 'dive', face: 'happy', skin: skin(1), flip: true }), ball(825, 498, 19), player({ x: 380, y: 870, s: 1.4, kit: villain, pose: 'stand', face: 'shock', skin: skin(3) }));
      if (beat === 2) {
        cheering = 'home';
        add(goal(760, 430), player({ x: 820, y: 680, s: 1.1, kit: heroKeeper, pose: 'celebrate', face: 'happy', skin: skin(1), flip: true }), ball(860, 700), player({ x: 400, y: 880, s: 1.5, kit: villain, pose: 'handsOnHead', face: 'despair', skin: skin(3) }));
      }
      break;
    case 'open_goal_miss':
      if (beat === 0) add(goal(760, 430), player({ x: 250, y: 800, s: 0.9, kit: heroKeeper, pose: 'fall', face: 'shock', skin: skin(1) }), player({ x: 500, y: 870, s: 1.45, kit: villain, pose: 'run', face: 'happy', skin: skin(3) }), ball(620, 860));
      if (beat === 1) add(goal(760, 430), trail('M620 840 Q780 700 990 760'), ball(980, 760, 18), `<text x="880" y="420" font-family="Archivo Black" font-size="90" fill="#FFFFFF" stroke="${INK}" stroke-width="5">?</text>`, player({ x: 520, y: 870, s: 1.45, kit: villain, pose: 'kick', face: 'shock', skin: skin(3) }));
      if (beat === 2) {
        cheering = 'home';
        add(goal(760, 430), player({ x: 480, y: 880, s: 1.55, kit: villain, pose: 'handsOnHead', face: 'despair', skin: skin(3) }));
      }
      break;
    case 'var_offside':
      if (beat === 0) {
        cheering = 'away';
        add(goal(760, 430), ball(880, 560), player({ x: 440, y: 880, s: 1.55, kit: villain, pose: 'celebrate', face: 'happy', skin: skin(3) }));
      }
      if (beat === 1) add(varScreen(brand.away));
      if (beat === 2) {
        cheering = 'home';
        add(player({ x: 330, y: 880, s: 1.5, kit: villain, pose: 'celebrate', face: 'shock', skin: skin(3) }), player({ x: 690, y: 880, s: 1.45, kit: hero, pose: 'stand', face: 'smug', skin: skin(0), flip: true }));
      }
      break;
  }

  const badge = brand.language === 'am' ? 'ምናባዊ ትዕይንት' : 'SIMULATION';
  const badgeW = brand.language === 'am' ? 300 : 260;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#1E8A4C"/>
<rect width="${W}" height="${oy + 330 * scale}" fill="#20242C"/>
<g transform="translate(${ox} ${oy}) scale(${scale})">
${stands(brand.home, brand.away, cheering)}
${pitch()}
<path d="M0 520 L1000 470" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="5"/>
${parts.join('\n')}
<rect x="28" y="922" width="${badgeW}" height="52" rx="26" fill="${INK}"/>
<text x="${28 + badgeW / 2}" y="957" text-anchor="middle" font-family="${brand.language === 'am' ? 'Noto Sans Ethiopic' : 'Archivo Black'}" font-weight="700" font-size="26" fill="#FFFFFF" letter-spacing="${brand.language === 'am' ? 0 : 3}">${badge}</text>
</g>
</svg>`;
}
