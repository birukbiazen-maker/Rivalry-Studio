/**
 * Places off the pitch for animated scenes: where fans watch, argue, travel and
 * celebrate. Drawn on the same 1000×1000 stage as the pitch (camera and all).
 * Generic, original places and objects: no real venues, brands or people.
 */
import { chantLineAt, chantMouth, type ChantTrack, clappingAt, handsApart } from './chant';
import { LOOK_COLOURS } from './look';

const { ink: INK, lime: LIME } = LOOK_COLOURS;

export type SimSetting = 'stadium' | 'cafe' | 'living' | 'studio' | 'terrace' | 'road' | 'street' | 'bus';

/** Colours filling the frame outside the square stage (a portrait or landscape frame), top and bottom. */
export const SETTING_FILL: Record<SimSetting, [string, string]> = {
  stadium: ['#20242C', '#1E8A4C'],
  cafe: ['#E8B96A', '#7A4E2D'],
  living: ['#CFE3E6', '#B98A5E'],
  studio: ['#0F1A38', '#0B1430'],
  terrace: ['#20242C', '#3A3F4A'],
  road: ['#8FD3F4', '#5A5F69'],
  street: ['#F4D7A8', '#9AA0A8'],
  bus: ['#F1F5FA', '#3F4754'],
};
/** Where the frame's top colour gives way to the bottom one, in stage units. */
export const SETTING_HORIZON: Record<SimSetting, number> = { stadium: 330, cafe: 640, living: 640, studio: 780, terrace: 600, road: 700, street: 720, bus: 850 };

const f = (n: number) => n.toFixed(1);
/** A modulo that stays positive (columns left of the stage have negative indices). */
const mod = (n: number, k: number) => ((n % k) + k) % k;

/**
 * The part of the world a frame shows, in stage coordinates. A set is drawn out to it, so
 * the world reaches the frame's edges whatever its shape (portrait, square, landscape).
 */
export interface View {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
/** The square stage and a margin: enough for a square frame. */
export const STAGE_VIEW: View = { x0: -200, x1: 1200, y0: -200, y1: 1200 };
/** The indices of a repeating element (every `step` from `origin`) that cover the view's width. */
export const span = (v: View, step: number, origin = 0) => {
  const from = Math.max(-60, Math.floor((v.x0 - origin) / step) - 1);
  const to = Math.min(120, Math.ceil((v.x1 - origin) / step) + 1);
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k);
};
/** A rectangle the view's full width, from y0 to y1. */
const band = (v: View, y0: number, y1: number, fill: string, extra = '') => (y1 > y0 ? `<rect x="${f(v.x0)}" y="${f(y0)}" width="${f(v.x1 - v.x0)}" height="${f(y1 - y0)}" fill="${fill}"${extra}/>` : '');

/** A woven border of zigzags in the two clubs' colours. */
function zigzag(y: number, a: string, b: string, v: View) {
  const d = span(v, 40)
    .map((i) => `<polygon points="${i * 40},${y + 24} ${i * 40 + 20},${y} ${i * 40 + 40},${y + 24}" fill="${mod(i, 2) ? a : b}"/>`)
    .join('');
  return `${band(v, y - 4, y + 28, '#F6F3EC')}${d}${band(v, y - 4, y + 28, 'none', ` stroke="${INK}" stroke-width="4"`)}`;
}

/** A coffee house: warm walls, a window, wooden floor, a low table with a steaming jebena and cups. */
function cafe(home: string, away: string, T: number, v: View) {
  const planks = Array.from({ length: Math.max(0, Math.ceil((v.y1 - 660) / 42)) }, (_, i) => `<line x1="${f(v.x0)}" y1="${660 + i * 42}" x2="${f(v.x1)}" y2="${660 + i * 42}" stroke="#5E3B21" stroke-width="3"/>`).join('');
  const steam = [0, 1, 2]
    .map((i) => {
      const t = (T * 0.6 + i / 3) % 1;
      const y = 700 - t * 140;
      return `<path d="M${f(512 + i * 8 + 10 * Math.sin(T * 3 + i))} ${f(y)} q12 -18 0 -36 q-12 -18 0 -36" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" stroke-opacity="${f(0.75 * (1 - t))}"/>`;
    })
    .join('');
  return `${band(v, v.y0, 640, '#E8B96A')}
<rect x="60" y="130" width="230" height="300" rx="10" fill="#9ED8F5" stroke="${INK}" stroke-width="8"/><line x1="175" y1="130" x2="175" y2="430" stroke="${INK}" stroke-width="6"/><line x1="60" y1="280" x2="290" y2="280" stroke="${INK}" stroke-width="6"/>
${zigzag(560, home, away, v)}
${band(v, 640, v.y1, '#7A4E2D')}${planks}
<ellipse cx="520" cy="828" rx="170" ry="34" fill="${INK}" fill-opacity="0.2"/>
<path d="M370 780 L670 780 L650 820 L390 820 Z" fill="#B5793F" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
<ellipse cx="520" cy="780" rx="150" ry="22" fill="#C98B4E" stroke="${INK}" stroke-width="6"/>
<path d="M496 772 q-26 -10 -20 -44 q6 -30 40 -32 q34 2 40 32 q6 34 -20 44 Z" fill="#3A2416" stroke="${INK}" stroke-width="5"/>
<path d="M516 700 l0 -36 q0 -8 8 -8" fill="none" stroke="#3A2416" stroke-width="12" stroke-linecap="round"/><path d="M546 716 q22 -4 20 16 q-2 16 -22 14" fill="none" stroke="#3A2416" stroke-width="7"/>
${[420, 450, 590, 620].map((x) => `<path d="M${x} 770 l18 0 l-3 -18 l-12 0 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`).join('')}
${steam}`;
}

/** A living room: pale walls, a lamp, a rug and a big sofa. */
function living(home: string, T: number, v: View) {
  return `${band(v, v.y0, 640, '#CFE3E6')}
${band(v, 560, 574, '#A9C6CB')}
${band(v, 640, v.y1, '#B98A5E')}
<ellipse cx="500" cy="905" rx="420" ry="60" fill="#D9C27E" stroke="${INK}" stroke-width="5"/>
<line x1="880" y1="380" x2="880" y2="840" stroke="${INK}" stroke-width="8"/><path d="M830 380 L930 380 L905 300 L855 300 Z" fill="#FFE08A" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
<circle cx="880" cy="340" r="${f(70 + 6 * Math.sin(T * 2))}" fill="#FFF4C2" fill-opacity="0.25"/>
<path d="M190 620 q0 -120 90 -120 L720 500 q90 0 90 120 L810 760 L190 760 Z" fill="#7C5A86" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
<rect x="150" y="640" width="70" height="170" rx="30" fill="#8E6C98" stroke="${INK}" stroke-width="7"/><rect x="780" y="640" width="70" height="170" rx="30" fill="#8E6C98" stroke="${INK}" stroke-width="7"/>
<rect x="210" y="700" width="580" height="90" rx="22" fill="#8E6C98" stroke="${INK}" stroke-width="7"/>
<rect x="430" y="610" width="90" height="70" rx="14" fill="${home}" stroke="${INK}" stroke-width="5" transform="rotate(-8 475 645)"/>`;
}

/** A TV studio: deep blue with moving light beams. The desk is drawn in front of the pundits (studioDesk). */
function studio(T: number, v: View) {
  const beams = [0, 1, 2, 3]
    .map((i) => {
      const x = 120 + i * 260 + 40 * Math.sin(T * 0.8 + i);
      return `<polygon points="${f(x - 30)},-100 ${f(x + 30)},-100 ${f(x + 140)},700 ${f(x - 140)},700" fill="#FFFFFF" fill-opacity="0.05"/>`;
    })
    .join('');
  return `${band(v, v.y0, v.y1, '#0F1A38')}${beams}
${span(v, 85, 40).map((i) => `<circle cx="${40 + i * 85}" cy="${60 + mod(i, 2) * 18}" r="7" fill="#9FB4FF" fill-opacity="0.6"/>`).join('')}
${band(v, 780, v.y1, '#0B1430')}`;
}

/** The pundits' desk, split in the two clubs' colours. */
export function studioDesk(home: string, away: string) {
  return `<path d="M120 800 L880 800 L930 1020 L70 1020 Z" fill="#E9EEF5" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
<path d="M135 840 L500 840 L500 885 L128 885 Z" fill="${home}"/><path d="M500 840 L865 840 L872 885 L500 885 Z" fill="${away}"/>
<rect x="100" y="790" width="800" height="22" rx="8" fill="#FFFFFF" stroke="${INK}" stroke-width="6"/>`;
}

/** One fan of a chanting stand: a face with a mouth, hands that clap on the claps, a fist up on the beat. */
function chantingFan(x: number, y0: number, i: number, shirt: string, chant: ChantTrack, T: number) {
  // Nobody is quite in time: up to a twentieth of a second either way.
  const t = T - 0.05 * Math.sin(i * 12.9);
  const beat = (t - chant.start) / chant.step;
  const over = t >= chant.end;
  const y = y0 - Math.abs(Math.sin((over ? 1.4 : 1) * beat * Math.PI)) * (over ? 26 : 13);
  const skin = ['#7A4E2D', '#5C3A24', '#8A5A3B'][mod(i, 3)]!;
  const mouth = over ? 0.75 : chantMouth(chant, 'crowd', t);
  const up = ((1 + Math.cos(beat * Math.PI * 2)) / 2) ** 1.5;
  const arm = (side: 1 | -1, ex: number, ey: number, hx: number, hy: number) => `<path d="M${x + side * 24} ${f(y + 36)} L${f(x + side * ex)} ${f(y + ey)} L${f(x + side * hx)} ${f(y + hy)}" fill="none" stroke="${INK}" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/><path d="M${x + side * 24} ${f(y + 36)} L${f(x + side * ex)} ${f(y + ey)} L${f(x + side * hx)} ${f(y + hy)}" fill="none" stroke="${skin}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;
  let arms = '';
  if (over) arms = arm(-1, 42, 2, 46, -44) + arm(1, 42, 2, 46, -44);
  else if (clappingAt(chant, t)) {
    const apart = handsApart(chant, t);
    arms = arm(-1, 44, 0, 4 + 34 * apart, -50 + 12 * apart) + arm(1, 44, 0, 4 + 34 * apart, -50 + 12 * apart);
  } else if (mouth > 0 || chant.lines[chantLineAt(chant, t)]?.by === 'crowd') arms = arm(mod(i, 2) ? 1 : -1, 42, 6 - 8 * up, 42, -14 - 34 * up);
  const face = `<circle cx="${x - 10}" cy="${f(y - 5)}" r="3.6" fill="${INK}"/><circle cx="${x + 10}" cy="${f(y - 5)}" r="3.6" fill="${INK}"/>${mouth > 0.1 ? `<ellipse cx="${x}" cy="${f(y + 11 + 2 * mouth)}" rx="${f(7 + 2 * mouth)}" ry="${f(2 + 8 * mouth)}" fill="#4A1416" stroke="${INK}" stroke-width="2.5"/>` : `<path d="M${x - 8} ${f(y + 10)} q8 7 16 0" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`}`;
  return `<path d="M${x - 34} ${f(y + 80)} L${x - 34} ${f(y + 58)} Q${x} ${f(y + 16)} ${x + 34} ${f(y + 58)} L${x + 34} ${f(y + 80)} Z" fill="${shirt}" stroke="${INK}" stroke-width="4"/>${arms}<circle cx="${x}" cy="${f(y)}" r="30" fill="${skin}" stroke="${INK}" stroke-width="4"/>${face}`;
}

/** Close up in the stands: rows of fans in the home club's colours, and a giant flag waving above. With a chant, they all shout and clap it. */
function terrace(home: string, away: string, T: number, v: View, chant?: ChantTrack) {
  // Rows of fans: the three in front, and as many behind the giant flag as the frame shows.
  const rows = (from: number, to: number) => {
    let out = '';
    for (let row = from; row <= to; row++) {
      for (const i of span(v, 92, -20 + mod(row, 2) * 46)) {
        const x = -20 + i * 92 + mod(row, 2) * 46;
        if (chant) {
          out += chantingFan(x, 380 + row * 95, i * 7 + row * 3, home, chant, T);
          continue;
        }
        const y = 380 + row * 95 - Math.abs(Math.sin(T * 5.4 + i * 1.3 + row)) * 16;
        const c = mod(i, 5) === 3 ? away : home;
        out += `<circle cx="${x}" cy="${f(y)}" r="30" fill="#7A4E2D" stroke="${INK}" stroke-width="4"/><path d="M${x - 34} ${f(y + 66)} q34 -44 68 0 Z" fill="${c}" stroke="${INK}" stroke-width="4"/><path d="M${x - 26} ${f(y + 20)} l-14 -44 M${x + 26} ${f(y + 20)} l14 -44" stroke="#7A4E2D" stroke-width="12" stroke-linecap="round"/>`;
      }
    }
    return out;
  };
  const back = Math.max(-24, Math.floor((v.y0 - 380) / 95) - 1);
  // The giant flag runs the frame's full width.
  const cols = span(v, 46, 40);
  const flag = cols.map((i) => `${40 + i * 46},${f(70 + 18 * Math.sin(T * 4 - i * 0.6))}`);
  const flagBottom = [...cols].reverse().map((i) => `${40 + i * 46},${f(260 + 18 * Math.sin(T * 4 - i * 0.6))}`);
  return `${band(v, v.y0, v.y1, '#20242C')}
${back <= -4 ? rows(back, -4) : ''}
<polygon points="${[...flag, ...flagBottom].join(' ')}" fill="${home}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
<polyline points="${cols.map((i) => `${40 + i * 46},${f(165 + 18 * Math.sin(T * 4 - i * 0.6))}`).join(' ')}" fill="none" stroke="${LIME}" stroke-width="26"/>
${rows(0, 2)}
${band(v, 660, v.y1, '#3A3F4A')}`;
}

/** The front railing of the terrace (drawn in front of the back rows, behind the front row). */
export const terraceRail = (v: View = STAGE_VIEW) =>
  `${band(v, 700, 718, '#C9CED6', ` stroke="${INK}" stroke-width="5"`)}${span(v, 90, -180).map((i) => `<rect x="${-180 + i * 90}" y="712" width="12" height="90" fill="#C9CED6" stroke="${INK}" stroke-width="4"/>`).join('')}`;

/** On the road: sky, a skyline scrolling slower than the road, lane markings. */
function road(T: number, v: View) {
  const skyline = (speed: number, base: number, colour: string, seed: number) => {
    const shift = (T * speed) % 160;
    return span(v, 160, -200 + shift).map((i) => {
      const w = 70 + mod(i * seed, 5) * 18;
      const h = 90 + mod(i * seed * 7, 6) * 40;
      const x = -200 + i * 160 + shift;
      return `<rect x="${f(x)}" y="${base - h}" width="${w}" height="${h + 10}" fill="${colour}" stroke="${INK}" stroke-width="4"/>${Array.from({ length: Math.floor(h / 50) }, (_, k) => `<rect x="${f(x + 14)}" y="${base - h + 18 + k * 46}" width="${w - 28}" height="14" fill="#FFE9A8" fill-opacity="0.7"/>`).join('')}`;
    }).join('');
  };
  const dash = (T * 520) % 180;
  const dashes = span(v, 180, -200 + dash).map((i) => `<rect x="${f(-200 + i * 180 + dash)}" y="842" width="100" height="14" rx="6" fill="#F6F3EC"/>`).join('');
  return `${band(v, v.y0, 700, '#8FD3F4')}
<circle cx="820" cy="140" r="70" fill="#FFE27A" fill-opacity="0.9"/>
${skyline(40, 640, '#B7C3D6', 3)}${skyline(120, 700, '#8C9AB3', 7)}
${band(v, 700, v.y1, '#5A5F69')}
${band(v, 700, 716, '#C9CED6')}${dashes}`;
}

/** A street after the win: house fronts, bunting in the club's colours across the road. */
function street(home: string, T: number, v: View) {
  const colours = ['#F7C59F', '#A7D7C5', '#F4E285', '#C9B6E4', '#F7A9A8', '#B8D8F2'];
  const fronts = span(v, 240, -200)
    .map((i) => {
      const c = colours[mod(i, 6)]!;
      const x = -200 + i * 240;
      return `<rect x="${x}" y="200" width="240" height="520" fill="${c}" stroke="${INK}" stroke-width="5"/>${[0, 1].map((r) => [0, 1].map((k) => `<rect x="${x + 40 + k * 100}" y="${260 + r * 150}" width="60" height="90" rx="6" fill="#5B7DB1" stroke="${INK}" stroke-width="4"/>`).join('')).join('')}`;
    })
    .join('');
  const bunting = (y: number, phase: number) =>
    span(v, 80, -180)
      .map((i) => {
        const x = -180 + i * 80;
        const sway = 6 * Math.sin(T * 3 + i + phase);
        return `<polygon points="${x},${y} ${x + 50},${y + 6} ${f(x + 24 + sway)},${y + 62}" fill="${mod(i, 2) ? home : LIME}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
      })
      .join('') + `<path d="M${f(v.x0)} ${y} Q500 ${y + 40} ${f(v.x1)} ${y}" fill="none" stroke="${INK}" stroke-width="4"/>`;
  return `${band(v, v.y0, 220, '#F4D7A8')}${fronts}
${bunting(150, 0)}${bunting(330, 1.5)}
${band(v, 720, v.y1, '#9AA0A8')}${band(v, 720, 744, '#C9CED6', ` stroke="${INK}" stroke-width="4"`)}`;
}

/**
 * Inside the minibus: the city going by its windows, a rail and a fringe in the clubs'
 * colours above them, and two seats face to face.
 */
function bus(home: string, away: string, T: number, v: View) {
  // The city, seen through the windows, passing right to left.
  const passing = (speed: number, base: number, colour: string, seed: number) => {
    const shift = -((T * speed) % 160);
    return span(v, 160, -200 + shift)
      .map((i) => {
        const n = i + Math.floor((T * speed) / 160);
        const w = 80 + mod(n * seed, 5) * 16;
        const h = 60 + mod(n * seed * 7, 6) * 32;
        return `<rect x="${f(-200 + i * 160 + shift)}" y="${base - h}" width="${w}" height="${h + 10}" fill="${colour}" stroke="${INK}" stroke-width="4"/>`;
      })
      .join('');
  };
  const windows = span(v, 330, 10);
  const wall = '#F1F5FA';
  const fringe = span(v, 40)
    .map((i) => `<path d="M${i * 40} 236 l40 0 l-20 ${f(34 + 5 * Math.sin(T * 6 + i))} Z" fill="${mod(i, 2) ? home : away}" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>`)
    .join('');
  // Two seats face to face: the fan's back on the left, the rival's on the right.
  const seat = (x: number, dir: 1 | -1) =>
    `<rect x="${x - dir * 118 - 30}" y="600" width="60" height="270" rx="24" fill="#2F6BD8" stroke="${INK}" stroke-width="7"/><rect x="${x - dir * 118 - 36}" y="590" width="72" height="62" rx="22" fill="#F6F3EC" stroke="${INK}" stroke-width="6"/><rect x="${x - 110}" y="838" width="220" height="52" rx="20" fill="#2F6BD8" stroke="${INK}" stroke-width="7"/><path d="M${x - 80} 890 l0 60 M${x + 80} 890 l0 60" stroke="${INK}" stroke-width="12" stroke-linecap="round"/>`;
  return `${band(v, v.y0, 600, '#8FD3F4')}
${passing(90, 560, '#B7C3D6', 3)}${passing(260, 600, '#8C9AB3', 7)}
${band(v, v.y0, 250, wall)}${band(v, 560, 850, wall)}
${windows.map((i) => `<rect x="${10 + i * 330 - 24}" y="240" width="48" height="330" fill="${wall}"/><rect x="${10 + i * 330 + 24}" y="250" width="282" height="310" rx="26" fill="none" stroke="${INK}" stroke-width="8"/><path d="M${10 + i * 330 + 60} 300 l70 -30 M${10 + i * 330 + 60} 350 l130 -56" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="10" stroke-linecap="round"/>`).join('')}
${band(v, 700, 740, '#2F6BD8', ` stroke="${INK}" stroke-width="5"`)}
${band(v, v.y0, 40, '#DCE5EF')}${band(v, 34, 46, '#C9CED6')}${span(v, 330, 175).map((i) => `<rect x="${175 + i * 330 - 70}" y="-120" width="140" height="46" rx="23" fill="#FFF4C2" stroke="${INK}" stroke-width="5"/><path d="M${175 + i * 330} 46 l0 70" stroke="${INK}" stroke-width="7"/><circle cx="${f(175 + i * 330 + 4 * Math.sin(T * 5 + i))}" cy="138" r="22" fill="none" stroke="${INK}" stroke-width="8"/>`).join('')}
${fringe}${band(v, 222, 240, '#C9CED6', ` stroke="${INK}" stroke-width="4"`)}
${band(v, 850, v.y1, '#3F4754')}${band(v, 850, 862, '#C9CED6')}
${seat(300, 1)}${seat(700, -1)}`;
}

/** The background for a setting (the stadium is drawn by the engine itself). */
export function settingSvg(setting: Exclude<SimSetting, 'stadium'>, home: string, away: string, T: number, v: View = STAGE_VIEW, chant?: ChantTrack) {
  switch (setting) {
    case 'cafe':
      return cafe(home, away, T, v);
    case 'living':
      return living(home, T, v);
    case 'studio':
      return studio(T, v);
    case 'terrace':
      return terrace(home, away, T, v, chant);
    case 'road':
      return road(T, v);
    case 'street':
      return street(home, T, v);
    case 'bus':
      return bus(home, away, T, v);
  }
}

/** A TV set around a screen at (x, y, w, h). */
export const tvFrame = (x: number, y: number, w: number, h: number, wall: boolean) =>
  `<rect x="${x - 16}" y="${y - 16}" width="${w + 32}" height="${h + 32}" rx="16" fill="${INK}"/>${wall ? '' : `<rect x="${x + w / 2 - 50}" y="${y + h + 16}" width="100" height="40" fill="${INK}"/><rect x="${x + w / 2 - 110}" y="${y + h + 52}" width="220" height="16" rx="6" fill="${INK}"/>`}`;

/**
 * An Addis-style blue-and-white minibus taxi at (x, y), scale s, wheels turned by
 * `roll` (radians), with `riders` fans in the windows waving scarves in `colour` (one may bring
 * their own `head`, drawn in a figure's units, and `sleeve`).
 */
export function minibus(x: number, y: number, s: number, roll: number, riders: { skin: string; sleeve?: string; head?: string }[], colour: string, T: number, banner: string | null = null, aspect: number | null = null) {
  const side = fitBanner({ x: -145, y: -150, w: 310, h: 80 }, aspect, 'middle');
  const wheel = (cx: number) =>
    `<g transform="translate(${cx} 0) rotate(${f((roll * 180) / Math.PI)})"><circle r="44" fill="${INK}"/><circle r="22" fill="#C9CED6" stroke="${INK}" stroke-width="4"/>${[0, 60, 120].map((a) => `<line x1="0" y1="-20" x2="0" y2="20" stroke="${INK}" stroke-width="5" transform="rotate(${a})"/>`).join('')}</g>`;
  const windows = riders
    .map(({ skin: skinColour, sleeve, head }, i) => {
      const wx = -250 + i * 150;
      const wave = 14 * Math.sin(T * 7 + i * 1.7);
      return `<rect x="${wx}" y="-250" width="120" height="90" rx="12" fill="#BFE6F7" stroke="${INK}" stroke-width="6"/>
${head ? `<g transform="translate(${wx + 48} -22)">${head}</g>` : `<circle cx="${wx + 48}" cy="-200" r="27" fill="${skinColour}" stroke="${INK}" stroke-width="5"/><path d="M${wx + 22} -208 Q${wx + 26} -232 ${wx + 48} -230 Q${wx + 70} -232 ${wx + 74} -208 Q${wx + 62} -220 ${wx + 48} -219 Q${wx + 34} -220 ${wx + 22} -208 Z" fill="${INK}"/>
<circle cx="${wx + 39}" cy="-204" r="6" fill="#FFFFFF" stroke="${INK}" stroke-width="2.5"/><circle cx="${wx + 57}" cy="-204" r="6" fill="#FFFFFF" stroke="${INK}" stroke-width="2.5"/><circle cx="${wx + 40}" cy="-203" r="2.8" fill="${INK}"/><circle cx="${wx + 58}" cy="-203" r="2.8" fill="${INK}"/>
<path d="M${wx + 36} -190 Q${wx + 48} -176 ${wx + 60} -190 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>`}
<path d="M${wx + 104} -178 l18 ${f(-82 - wave)}" stroke="${INK}" stroke-width="22" stroke-linecap="round"/><path d="M${wx + 104} -178 l18 ${f(-82 - wave)}" stroke="${sleeve ?? skinColour}" stroke-width="14" stroke-linecap="round"/>
<path d="M${wx + 122} ${f(-260 - wave)} q40 ${f(-10 + wave)} 70 ${f(10 + wave)}" fill="none" stroke="${INK}" stroke-width="28" stroke-linecap="round"/><path d="M${wx + 122} ${f(-260 - wave)} q40 ${f(-10 + wave)} 70 ${f(10 + wave)}" fill="none" stroke="${colour}" stroke-width="20" stroke-linecap="round"/><path d="M${wx + 122} ${f(-260 - wave)} q40 ${f(-10 + wave)} 70 ${f(10 + wave)}" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-dasharray="14 14"/>`;
    })
    .join('');
  return `<ellipse cx="${x}" cy="${y + 4}" rx="${f(330 * s)}" ry="${f(26 * s)}" fill="${INK}" fill-opacity="0.25"/>
<g transform="translate(${f(x)} ${f(y + 3 * Math.sin(T * 14))}) scale(${f(s)})">
<path d="M-320 -60 L-320 -230 Q-320 -290 -260 -290 L230 -290 Q300 -290 330 -210 L350 -120 L350 -60 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
<path d="M-320 -170 L340 -170 L350 -120 L350 -60 L-320 -60 Z" fill="#2F6BD8" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
${banner ? `<rect x="${f(side.x - 6)}" y="${f(side.y - 6)}" width="${f(side.w + 12)}" height="${f(side.h + 12)}" rx="6" fill="#F6F3EC" stroke="${INK}" stroke-width="5"/><image href="${banner}" x="${f(side.x)}" y="${f(side.y)}" width="${f(side.w)}" height="${f(side.h)}" preserveAspectRatio="xMidYMid slice"/>` : ''}
${windows}
<path d="M240 -250 L300 -250 L330 -180 L240 -180 Z" fill="#BFE6F7" stroke="${INK}" stroke-width="6"/>
<rect x="335" y="-110" width="24" height="18" rx="6" fill="#FFE27A" stroke="${INK}" stroke-width="4"/>
<g transform="translate(0 -60)">${wheel(-200)}${wheel(220)}</g>
</g>`;
}

/**
 * The fan's banner: their own picture, shown where a real banner would be (over the stand,
 * on a wall, on a screen, held up by the crowd, on the bus, across the street), never on
 * a person. Only an embedded PNG or JPEG, or a web address, is drawn.
 */
export function safeBannerHref(href: string | null | undefined): string | null {
  if (!href) return null;
  if (!/^(?:data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+|https?:\/\/[^\s"<>]+|\/[^\s"<>]*)$/.test(href)) return null;
  return href.replace(/&/g, '&amp;');
}

export type BannerStyle = 'cloth' | 'poster' | 'screen';
/** Where each setting hangs the banner (stage coordinates), and how. The minibus carries its own. */
export const BANNER_SPOTS: Record<Exclude<SimSetting, 'road'>, { x: number; y: number; w: number; h: number; style: BannerStyle }> = {
  stadium: { x: 190, y: 214, w: 300, h: 112, style: 'cloth' },
  cafe: { x: 455, y: 368, w: 330, h: 172, style: 'poster' },
  living: { x: 330, y: 210, w: 360, h: 230, style: 'poster' },
  studio: { x: 104, y: 244, w: 168, h: 124, style: 'screen' },
  terrace: { x: 150, y: 395, w: 410, h: 160, style: 'cloth' },
  street: { x: 300, y: 196, w: 400, h: 120, style: 'cloth' },
  bus: { x: 390, y: 60, w: 220, h: 140, style: 'poster' },
};

/**
 * The largest box of the picture's shape (width ÷ height) inside a spot, so the whole banner
 * shows, words and all: a cloth hangs from the spot's top, a poster sits in its middle.
 * Without a known shape, the spot itself (the picture is then cropped to fill it).
 */
export function fitBanner(spot: { x: number; y: number; w: number; h: number }, aspect: number | null | undefined, anchor: 'top' | 'middle') {
  if (!aspect || !Number.isFinite(aspect)) return spot;
  const a = Math.min(8, Math.max(0.25, aspect));
  const w = Math.min(spot.w, spot.h * a);
  const h = w / a;
  return { x: spot.x + (spot.w - w) / 2, y: anchor === 'top' ? spot.y : spot.y + (spot.h - h) / 2, w, h };
}

/** Draws the banner's picture in a cloth, a poster frame or a screen (a screen letterboxes it). */
export function bannerArt(href: string, x: number, y: number, w: number, h: number, style: BannerStyle, T: number) {
  const img = `<image href="${href}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" preserveAspectRatio="xMidYMid ${style === 'screen' ? 'meet' : 'slice'}"/>`;
  if (style === 'screen')
    return `<rect x="${f(x - 12)}" y="${f(y - 12)}" width="${f(w + 24)}" height="${f(h + 24)}" rx="16" fill="${INK}"/>${img}<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="none" stroke="#2B3550" stroke-width="3"/>`;
  if (style === 'poster')
    return `<rect x="${f(x - 14)}" y="${f(y - 14)}" width="${f(w + 28)}" height="${f(h + 28)}" rx="6" fill="#5E3B21" stroke="${INK}" stroke-width="6"/>${img}<circle cx="${f(x + w / 2)}" cy="${f(y - 7)}" r="7" fill="#E5262B" stroke="${INK}" stroke-width="3"/>`;
  // Cloth: tied at the top corners, swaying a little.
  const sway = 1.2 * Math.sin(T * 1.7);
  return `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x - 26)}" y2="${f(y - 22)}" stroke="${INK}" stroke-width="5"/><line x1="${f(x + w)}" y1="${f(y)}" x2="${f(x + w + 26)}" y2="${f(y - 22)}" stroke="${INK}" stroke-width="5"/><g transform="rotate(${f(sway)} ${f(x + w / 2)} ${f(y)})"><rect x="${f(x - 9)}" y="${f(y - 9)}" width="${f(w + 18)}" height="${f(h + 18)}" fill="#F6F3EC" stroke="${INK}" stroke-width="6"/>${img}</g>`;
}

