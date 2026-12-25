/**
 * The shootout as an animation: the goal seen from behind the shooter, a kick worked out
 * from where it was aimed and where the keeper went, the board that keeps the score, and
 * how it ended. Drawn by the same engine as every other scene (see sim.ts).
 */
import { LOOK_COLOURS, type LookBrand } from './look';
import { isClose, isSaved, SHOOTOUT_KICKS, type ShootoutKickPart, type ShootoutPart, type ShootoutSpot } from './shootout';
import type { SimActor, SimKey, SimScene } from './sim';
import type { View } from './sim-world';
import { containsEthiopic, escapeXml, measureEm } from './text';

const { ink: INK, lime: LIME, varOrange: ORANGE, chalk: CHALK } = LOOK_COLOURS;
const f = (n: number) => n.toFixed(1);

/** The front of the goal on the 1000×1000 stage, and the ground it stands on. */
export const SHOOTOUT_GOAL = { left: 150, right: 850, top: 300, base: 600 } as const;
/** Low enough that the shooter never stands in front of the keeper. */
const SPOT: [number, number] = [500, 930];
const FEET = 985;
const SHOOTER_S = 1.75;
const KEEPER_S = 1.15;

/** Where a shot crosses the line. */
export const SHOT_AT: Record<ShootoutSpot, [number, number]> = { low_left: [208, 546], high_left: [214, 342], middle: [500, 414], high_right: [786, 342], low_right: [792, 546] };
/** The dive for each spot: the pose, which way, and where the keeper's feet are for the hands to be on the ball. */
const DIVE: Record<ShootoutSpot, { pose: 'diveLow' | 'diveHigh' | 'block'; x: number; flip: boolean; hands: [number, number] }> = {
  low_left: { pose: 'diveLow', x: 412, flip: true, hands: [225, 533] },
  high_left: { pose: 'diveHigh', x: 389, flip: true, hands: [235, 344] },
  middle: { pose: 'block', x: 500, flip: false, hands: [500, 446] },
  high_right: { pose: 'diveHigh', x: 611, flip: false, hands: [765, 344] },
  low_right: { pose: 'diveLow', x: 588, flip: false, hands: [775, 533] },
};

/** What the shootout adds to a scene: the big goal (its net where the ball hit it), the board, the word that pops up. */
export interface SimShootout {
  part?: ShootoutPart;
  /** When the ball reaches the goal or the keeper (seconds). */
  at: number;
  /** Where it hit the net. */
  net?: [number, number];
}

/** How long a kick or the ending runs when nothing else sets its length. */
export const SHOOTOUT_PART_MS = 3400;
/** The shortest a kick can be and still be followed: the strike, the ball, a face. */
export const SHOOTOUT_MIN_MS = 1800;

/** The two sides' people are the same in every part, so a made-up one keeps their face. */
const shooter = (by: 'hero' | 'villain', keys: SimKey[]): SimActor => (by === 'hero' ? { role: 'hero', cast: 0, keys } : { role: 'villain', cast: 3, lead: true, keys });
const keeper = (of: 'hero' | 'villain', keys: SimKey[]): SimActor => (of === 'hero' ? { role: 'heroKeeper', cast: 0, keys } : { role: 'villainKeeper', cast: 3, lead: true, keys });
const other = (s: 'hero' | 'villain') => (s === 'hero' ? 'villain' : 'hero');

/** Before a kick: the shooter waits behind the ball, the keeper on the line. What the fan picks a spot on. */
export function shootoutWaiting(by: 'hero' | 'villain', board: Pick<ShootoutPart, 'hero' | 'villain'> | null = null): SimScene {
  return {
    shootout: { at: Infinity, ...(board ? { part: { kind: 'kick', by, shot: 'middle', dive: 'middle', hero: board.hero, villain: board.villain } } : {}) },
    spot: SPOT,
    actors: [shooter(by, [{ t: 0, x: 270, y: FEET, s: SHOOTER_S, pose: 'stand', face: 'smug' }]), keeper(other(by), [{ t: 0, x: 500, y: SHOOTOUT_GOAL.base + 4, s: KEEPER_S, pose: 'crouch', face: 'neutral' }])],
    ball: [{ t: 0, x: SPOT[0], y: SPOT[1] - 22, ground: SPOT[1], s: 1.4 }],
  };
}

/** When the ball is struck in a kick of `total` seconds, and when it arrives. */
const struckAt = (total: number) => Math.min(1.15, Math.max(0.45, total - 1.6));
const FLIGHT = 0.42;

/**
 * How far into a scene its words may start (ms): a kick's caption and commentary wait until
 * the ball arrives, or they'd give away how it goes. 0 for everything else.
 */
export const wordsFromMs = (sim: { shootout?: ShootoutPart } | null | undefined, durationMs: number) => (sim?.shootout?.kind === 'kick' ? Math.round((struckAt(durationMs / 1000) + FLIGHT) * 1000) : 0);
/**
 * When a kick's commentary starts (ms into its scene). It may run on over the next kick's
 * run-up (`nextFromMs`, that scene's own `wordsFromMs`); one too long for that starts sooner.
 */
export const callFromMs = (fromMs: number, voiceMs: number, durationMs: number, nextFromMs: number) => Math.max(0, Math.min(fromMs, durationMs + nextFromMs - voiceMs));

function kickScene(p: ShootoutKickPart, total: number): SimScene {
  const K = struckAt(total);
  const A = K + FLIGHT;
  const end = Math.max(total, A + 0.9);
  const saved = isSaved(p.shot, p.dive);
  const close = isClose(p.shot, p.dive);
  const dive = DIVE[p.dive];
  const ground = SHOOTOUT_GOAL.base + 4;
  const hit = saved ? dive.hands : SHOT_AT[p.shot];
  // Behind the keeper into the net, or off the hands: round the post, over the bar, back out from the middle.
  const away: Record<ShootoutSpot, { x: number; y: number; ground: number }> = {
    low_left: { x: 30, y: 640, ground: 660 },
    high_left: { x: 90, y: 200, ground: 470 },
    middle: { x: 640, y: 742, ground: 760 },
    high_right: { x: 910, y: 200, ground: 470 },
    low_right: { x: 970, y: 640, ground: 660 },
  };
  const ball: SimScene['ball'] = [
    { t: K, x: SPOT[0], y: SPOT[1] - 22, ground: SPOT[1], s: 1.4 },
    { t: A, x: hit[0], y: hit[1], ground: saved ? ground + 6 : ground - 26, s: 1, ctrl: [(SPOT[0] + hit[0]) / 2 + (hit[0] < 500 ? -30 : 30), Math.min(hit[1] - 40, 560)] },
    saved ? { t: A + 0.45, ...away[p.shot], s: p.shot === 'middle' ? 1.2 : 0.95 } : { t: A + 0.4, x: hit[0] + (500 - hit[0]) * 0.06, y: ground - 40, ground: ground - 26, s: 1 },
  ];
  const lying: SimKey = { t: A + 0.35, x: dive.x, y: ground, s: KEEPER_S, pose: dive.pose === 'diveHigh' ? 'diveLow' : dive.pose, face: saved ? 'happy' : 'shock', flip: dive.flip };
  const stayed = p.dive === 'middle';
  const keeps: SimKey[] = [
    { t: 0, x: 500, y: ground, s: KEEPER_S, pose: 'crouch', face: 'neutral', flip: dive.flip },
    { t: K, x: 500, y: ground, s: KEEPER_S, pose: 'crouch', face: 'neutral', flip: dive.flip },
    { t: A, x: dive.x, y: ground, s: KEEPER_S, pose: dive.pose, face: saved ? 'smug' : 'shock', flip: dive.flip },
    ...(stayed ? [] : [lying]),
    ...(saved
      ? [{ t: A + 0.75, x: dive.x, y: ground + 14, s: KEEPER_S * 1.08, pose: 'celebrate' as const, face: 'happy' as const, flip: dive.flip }]
      : [{ t: A + 0.8, x: dive.x, y: ground + 6, s: KEEPER_S, pose: close ? ('handsOnHead' as const) : stayed ? ('shrug' as const) : ('knees' as const), face: 'despair' as const, flip: dive.flip }]),
  ];
  const run: SimKey[] = [
    ...(K > 0.7 ? [{ t: 0, x: 260, y: FEET, s: SHOOTER_S, pose: 'stand' as const, face: 'smug' as const }, { t: K - 0.62, x: 260, y: FEET, s: SHOOTER_S, pose: 'stand' as const, face: 'smug' as const }] : []),
    { t: Math.max(0, K - 0.5), x: 280, y: FEET, s: SHOOTER_S, pose: 'run', face: 'smug' },
    { t: K - 0.14, x: 405, y: FEET, s: SHOOTER_S, pose: 'windup', face: 'smug' },
    { t: K, x: 420, y: FEET, s: SHOOTER_S, pose: 'kick', face: 'neutral' },
    { t: A, x: 425, y: FEET, s: SHOOTER_S, pose: 'kick', face: 'neutral' },
    // Then out of the way of whoever is celebrating in goal.
    { t: A + 0.4, x: saved && dive.x < 500 ? 640 : saved ? 330 : 430, y: FEET, s: SHOOTER_S, pose: saved ? 'handsOnHead' : 'celebrate', face: saved ? 'despair' : 'happy' },
  ];
  // The camera leans to the ball, then to whoever has something to celebrate.
  const lean = 500 + (hit[0] - 500) * 0.35;
  const [cx, cy, zoom] = saved ? [500 + (dive.x - 500) * 0.8, 500, 1.18] : [460, 700, 1.16];
  const mine = p.by === 'hero' ? !saved : saved;
  return {
    shootout: { part: p, at: A, ...(saved ? {} : { net: hit }) },
    spot: SPOT,
    actors: [shooter(p.by, run), keeper(other(p.by), keeps)],
    ball,
    effects: [
      ...(K > 0.9 ? [{ kind: 'sound' as const, sound: 'whistle' as const, gain: 0.45, t: 0.08, dur: 0.1 }] : []),
      { kind: 'burst', t: A - 0.02, dur: 0.45, x: hit[0], y: hit[1], r: saved ? (p.shot === 'middle' ? 44 : 62) : 48, colour: saved ? ORANGE : '#FFFFFF' },
      { kind: 'shake', t: A, dur: 0.35, r: saved ? 9 : 14 },
    ],
    camera: [
      { t: 0, zoom: 1, cx: 500, cy: 500 },
      { t: K, zoom: 1.05, cx: 500, cy: 540 },
      { t: A, zoom: 1.12, cx: lean, cy: 520 },
      { t: Math.min(end, A + 0.75), zoom, cx, cy },
    ],
    crowd: [
      { t: 0, home: 'idle', away: 'idle' },
      { t: A + 0.05, home: mine ? 'cheer' : 'groan', away: mine ? 'groan' : 'cheer' },
    ],
  };
}

function endScene(p: Extract<ShootoutPart, { kind: 'end' }>, total: number): SimScene {
  const level = p.winner === null;
  const won = (side: 'hero' | 'villain') => p.winner === side;
  const place = (side: 'hero' | 'villain'): SimKey[] => {
    const flip = side === 'villain';
    const x = side === 'hero' ? 300 : 700;
    if (level) return [{ t: 0, x, y: 960, s: 1.9, pose: 'stand', face: 'shock', flip }, { t: 0.7, x, y: 960, s: 1.9, pose: 'shrug', face: 'neutral', flip }, { t: Math.max(1.4, total), x, y: 960, s: 1.9, pose: 'shrug', face: 'happy', flip }];
    if (won(side)) return [{ t: 0, x, y: 960, s: 1.95, pose: 'celebrate', face: 'happy', flip }, { t: 0.8, x: side === 'hero' ? 370 : 630, y: 970, s: 2.05, pose: 'celebrate', face: 'happy', flip }];
    return [{ t: 0, x, y: 860, s: 1.55, pose: 'handsOnHead', face: 'despair', flip }, { t: 0.9, x: side === 'hero' ? 230 : 770, y: 860, s: 1.55, pose: 'handsOnHead', face: 'despair', flip }, { t: 1.5, x: side === 'hero' ? 230 : 770, y: 860, s: 1.55, pose: 'knees', face: 'despair', flip }];
  };
  return {
    shootout: { part: p, at: 0 },
    spot: SPOT,
    actors: [shooter('hero', place('hero')), shooter('villain', place('villain'))],
    effects: level ? [] : [{ kind: 'confetti', t: 0.1, dur: Math.max(3, total), colour: p.winner! }],
    camera: [{ t: 0, zoom: 1.04, cx: 500, cy: 560 }, { t: Math.max(1.5, total), zoom: 1.14, cx: p.winner === 'hero' ? 450 : p.winner === 'villain' ? 550 : 500, cy: 620 }],
    crowd: [level ? { t: 0, home: 'idle', away: 'idle' } : { t: 0, home: won('hero') ? 'cheer' : 'groan', away: won('hero') ? 'groan' : 'cheer' }],
  };
}

/** The script of one part, for a scene of `total` seconds. */
export const shootoutScene = (p: ShootoutPart, total = SHOOTOUT_PART_MS / 1000): SimScene => (p.kind === 'kick' ? kickScene(p, total) : endScene(p, total));
/** When a part's still picture is taken: as the ball arrives, or in the middle of the party. */
export const shootoutPosterT = (p: ShootoutPart) => (p.kind === 'kick' ? 1.66 : 1.3);

/* ---------------------------------------------------------------- drawing */

/** The pitch from behind the penalty spot: the goal line, the six-yard box, the box's edge and its arc. */
export function boxSvg(v: View): string {
  const x = f(v.x0);
  const w = f(v.x1 - v.x0);
  const stripes = Array.from({ length: Math.max(0, Math.ceil((v.y1 - 330) / 170)) }, (_, i) => `<rect x="${x}" y="${330 + i * 170}" width="${w}" height="85" fill="#23964F"/>`).join('');
  const { base } = SHOOTOUT_GOAL;
  const line = (d: string) => `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-opacity="0.75" stroke-width="6"/>`;
  return `<rect x="${x}" y="330" width="${w}" height="${f(Math.max(0, v.y1 - 330))}" fill="#1E8A4C"/>${stripes}${line(`M${x} ${base} H${f(v.x1)}`)}${line(`M-150 ${base} L-215 706 H1215 L1150 ${base}`)}${line(`M${x} 1105 H${f(v.x1)}`)}${line('M250 1105 Q500 1215 750 1105')}`;
}

/** The goal from the front, its net pulled in where the ball hit it, `t` seconds ago. */
export function frontGoalSvg(net: [number, number] | undefined, t: number): string {
  const { left, right, top, base } = SHOOTOUT_GOAL;
  const back = { l: left + 46, r: right - 46, t: top + 34, b: base - 26 };
  const pull = net && t >= 0 ? 0.55 * Math.exp(-t * 4.5) * (0.35 + 0.65 * Math.cos(t * 17)) : 0;
  const pinch = (x: number, y: number): string => {
    if (!pull || !net) return `${f(x)},${f(y)}`;
    const d2 = (x - net[0]) ** 2 + (y - net[1]) ** 2;
    const k = pull * Math.exp(-d2 / (2 * 95 ** 2));
    return `${f(x + (net[0] - x) * k)},${f(y + (net[1] - y) * k)}`;
  };
  const cols = 16;
  const rows = 7;
  const gx = (i: number) => back.l + ((back.r - back.l) * i) / cols;
  const gy = (j: number) => back.t + ((back.b - back.t) * j) / rows;
  const lines: string[] = [];
  for (let i = 0; i <= cols; i++) lines.push(Array.from({ length: rows + 1 }, (_, j) => pinch(gx(i), gy(j))).join(' '));
  for (let j = 0; j <= rows; j++) lines.push(Array.from({ length: cols + 1 }, (_, i) => pinch(gx(i), gy(j))).join(' '));
  // The sides and the roof, from the frame back to the net.
  for (const u of [0, 0.5]) {
    lines.push(`${f(left + 46 * u)},${f(top + 34 * u)} ${f(left + 46 * u)},${f(base - 26 * u)}`, `${f(right - 46 * u)},${f(top + 34 * u)} ${f(right - 46 * u)},${f(base - 26 * u)}`, `${f(left + 46 * u)},${f(top + 34 * u)} ${f(right - 46 * u)},${f(top + 34 * u)}`);
  }
  for (let j = 0; j <= rows; j++) {
    const y = top + ((base - top) * j) / rows;
    lines.push(`${left},${f(y)} ${f(back.l)},${f(gy(j))}`, `${right},${f(y)} ${f(back.r)},${f(gy(j))}`);
  }
  for (let i = 0; i <= cols; i++) lines.push(`${f(left + ((right - left) * i) / cols)},${top} ${f(gx(i))},${f(back.t)}`);
  return `<path d="M${left} ${base} L${left} ${top} L${right} ${top} L${right} ${base} L${back.r} ${back.b} L${back.l} ${back.b} Z" fill="#0B1A12" fill-opacity="0.28"/><g fill="none" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="2.5">${lines.map((l) => `<polyline points="${l}"/>`).join('')}</g><path d="M${left} ${base + 4} V${top} H${right} V${base + 4}" fill="none" stroke="${INK}" stroke-width="24" stroke-linejoin="round"/><path d="M${left} ${base + 4} V${top} H${right} V${base + 4}" fill="none" stroke="#FFFFFF" stroke-width="16" stroke-linejoin="round"/>`;
}

const WORDS = {
  en: { goal: 'GOAL!', saved: 'SAVED!', wins: (n: string) => `${n} WINS!`, level: 'ALL LEVEL!', friend: 'Friend', me: 'Me' },
  am: { goal: 'ጎል!', saved: 'ተመለሰ!', wins: (n: string) => `አሸናፊ፦ ${n}`, level: 'እኩል ተለያዩ!', friend: 'ጓደኛ', me: 'እኔ' },
} as const;

/** Bold type that fits `max` wide: Archivo Black, or bold Ethiopic when the words need it. */
function fitted(text: string, size: number, max: number) {
  const am = containsEthiopic(text);
  const wide = measureEm(text, am ? 0.98 : 1.45) * size;
  return { font: am ? 'Noto Sans Ethiopic, Archivo Black' : 'Archivo Black', weight: am ? 700 : 400, size: wide > max ? Math.max(size * 0.45, (size * max) / wide) : size };
}
const cut = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s);

/** The two fans' names on the board; null where one isn't there to be named. */
export interface ShootoutNames {
  hero: string | null;
  villain: string | null;
}

/** The marks in view: the five kicks, or in sudden death the five after them. */
const inView = (hero: boolean[], villain: boolean[]) => (Math.max(hero.length, villain.length) > SHOOTOUT_KICKS || (hero.length === SHOOTOUT_KICKS && villain.length === SHOOTOUT_KICKS) ? SHOOTOUT_KICKS : 0);

/** The board at the top (who, kick by kick, and the score) and the word that pops up. Drawn on the screen, not in the stadium. */
export function shootoutHud(s: SimShootout, T: number, brand: LookBrand, names: ShootoutNames | null | undefined): string {
  const p = s.part;
  if (!p) return '';
  const words = WORDS[brand.language];
  const taken = p.kind === 'kick' && T >= s.at + 0.12;
  const goal = p.kind === 'kick' && !isSaved(p.shot, p.dive);
  const marks = { hero: [...p.hero], villain: [...p.villain] };
  if (taken) marks[p.by].push(goal);
  // A finished five each stays on the board until sudden death's first kick is on its way.
  const from = p.kind === 'end' ? (Math.max(p.hero.length, p.villain.length) > SHOOTOUT_KICKS ? SHOOTOUT_KICKS : 0) : inView(p.hero, p.villain);
  const x = 170;
  const w = 660;
  const h = 62;
  const row = (side: 'hero' | 'villain', y: number) => {
    const name = cut(names?.[side]?.trim() || (side === 'hero' ? words.me : words.friend), 18);
    const t = fitted(name, 32, 236);
    const won = p.kind === 'end' && p.winner === side;
    const shooting = p.kind === 'kick' && p.by === side;
    const pips = Array.from({ length: SHOOTOUT_KICKS }, (_, i) => {
      const m = marks[side][from + i];
      const cx = x + 318 + i * 46;
      const cy = y + h / 2;
      const fresh = taken && shooting && from + i === marks[side].length - 1 ? 1 + 0.7 * Math.exp(-(T - s.at - 0.12) * 7) : 1;
      if (m === undefined) return `<circle cx="${cx}" cy="${cy}" r="12" fill="none" stroke="#FFFFFF" stroke-opacity="${shooting && !taken && from + i === marks[side].length ? 1 : 0.35}" stroke-width="4"/>`;
      return `<g transform="translate(${cx} ${cy}) scale(${fresh.toFixed(3)})"><circle r="15" fill="${m ? LIME : ORANGE}"/>${m ? `<path d="M-7 0 L-2 6 L8 -6" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="M-6 -6 L6 6 M6 -6 L-6 6" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`}</g>`;
    }).join('');
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${won ? '#2C313B' : INK}"/><rect x="${x}" y="${y}" width="18" height="${h}" fill="${side === 'hero' ? brand.home : brand.away}" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="2"/><text x="${x + 38}" y="${f(y + h / 2 + t.size * 0.35)}" font-family="${t.font}" font-weight="${t.weight}" font-size="${f(t.size)}" fill="${won ? LIME : '#FFFFFF'}">${escapeXml(name)}</text>${pips}<text x="${x + w - 46}" y="${y + 47}" text-anchor="middle" font-family="Archivo Black" font-size="44" fill="${won ? LIME : CHALK}">${marks[side].filter(Boolean).length}</text>`;
  };
  const board = `<g><rect x="${x - 6}" y="24" width="${w + 12}" height="${h * 2 + 18}" rx="16" fill="${INK}"/>${row('hero', 31)}<rect x="${x}" y="${31 + h}" width="${w}" height="4" fill="#FFFFFF" fill-opacity="0.18"/>${row('villain', 35 + h)}</g>`;

  const say = p.kind === 'end' ? (p.winner ? words.wins(cut(names?.[p.winner]?.trim() || (p.winner === 'hero' ? words.me : words.friend), 18)) : words.level) : taken ? (goal ? words.goal : words.saved) : '';
  if (!say) return board;
  const text = brand.language === 'en' && !containsEthiopic(say) ? say.toLocaleUpperCase('en') : say;
  const t = fitted(text, p.kind === 'end' ? 92 : 112, 900);
  const since = T - (p.kind === 'end' ? 0.25 : s.at + 0.05);
  if (since <= 0) return board;
  const pop = since < 0.16 ? 0.3 + (since / 0.16) * 0.95 : since < 0.28 ? 1.25 - ((since - 0.16) / 0.12) * 0.25 : 1;
  const tilt = p.kind === 'end' ? 0 : -4;
  const colour = p.kind === 'end' ? LIME : goal ? LIME : ORANGE;
  return `${board}<g transform="translate(500 ${p.kind === 'end' ? 250 : 226}) rotate(${tilt}) scale(${pop.toFixed(3)})"><text x="0" y="${f(t.size * 0.35)}" text-anchor="middle" font-family="${t.font}" font-weight="${t.weight}" font-size="${f(t.size)}" fill="${colour}" stroke="${INK}" stroke-width="${f(Math.max(8, t.size / 8))}" paint-order="stroke" stroke-linejoin="round">${escapeXml(text)}</text></g>`;
}
