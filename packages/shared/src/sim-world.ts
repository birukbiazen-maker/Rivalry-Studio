/**
 * Places off the pitch for animated scenes: where fans watch, argue, travel and
 * celebrate. Drawn on the same 1000×1000 stage as the pitch (camera and all).
 * Generic, original places and objects: no real venues, brands or people.
 */
import { LOOK_COLOURS } from './look';

const { ink: INK, lime: LIME } = LOOK_COLOURS;

export type SimSetting = 'stadium' | 'cafe' | 'living' | 'studio' | 'terrace' | 'road' | 'street';

/** Colours filling the frame outside the square stage (a portrait or landscape frame), top and bottom. */
export const SETTING_FILL: Record<SimSetting, [string, string]> = {
  stadium: ['#20242C', '#1E8A4C'],
  cafe: ['#E8B96A', '#7A4E2D'],
  living: ['#CFE3E6', '#B98A5E'],
  studio: ['#0F1A38', '#0B1430'],
  terrace: ['#20242C', '#3A3F4A'],
  road: ['#8FD3F4', '#5A5F69'],
  street: ['#F4D7A8', '#9AA0A8'],
};
/** Where the frame's top colour gives way to the bottom one, in stage units. */
export const SETTING_HORIZON: Record<SimSetting, number> = { stadium: 330, cafe: 640, living: 640, studio: 780, terrace: 600, road: 700, street: 720 };

const f = (n: number) => n.toFixed(1);

/** A woven border of zigzags in the two clubs' colours. */
function zigzag(y: number, a: string, b: string) {
  let d = '';
  for (let x = -200; x < 1200; x += 40) d += `<polygon points="${x},${y + 24} ${x + 20},${y} ${x + 40},${y + 24}" fill="${(x / 40) % 2 ? a : b}"/>`;
  return `<rect x="-200" y="${y - 4}" width="1400" height="32" fill="#F6F3EC"/>${d}<rect x="-200" y="${y - 4}" width="1400" height="32" fill="none" stroke="${INK}" stroke-width="4"/>`;
}

/** A coffee house: warm walls, a window, wooden floor, a low table with a steaming jebena and cups. */
function cafe(home: string, away: string, T: number) {
  const planks = Array.from({ length: 9 }, (_, i) => `<line x1="-200" y1="${660 + i * 42}" x2="1200" y2="${660 + i * 42}" stroke="#5E3B21" stroke-width="3"/>`).join('');
  const steam = [0, 1, 2]
    .map((i) => {
      const t = (T * 0.6 + i / 3) % 1;
      const y = 700 - t * 140;
      return `<path d="M${f(512 + i * 8 + 10 * Math.sin(T * 3 + i))} ${f(y)} q12 -18 0 -36 q-12 -18 0 -36" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" stroke-opacity="${f(0.75 * (1 - t))}"/>`;
    })
    .join('');
  return `<rect x="-200" y="-200" width="1400" height="840" fill="#E8B96A"/>
<rect x="60" y="130" width="230" height="300" rx="10" fill="#9ED8F5" stroke="${INK}" stroke-width="8"/><line x1="175" y1="130" x2="175" y2="430" stroke="${INK}" stroke-width="6"/><line x1="60" y1="280" x2="290" y2="280" stroke="${INK}" stroke-width="6"/>
${zigzag(560, home, away)}
<rect x="-200" y="640" width="1400" height="560" fill="#7A4E2D"/>${planks}
<ellipse cx="520" cy="828" rx="170" ry="34" fill="${INK}" fill-opacity="0.2"/>
<path d="M370 780 L670 780 L650 820 L390 820 Z" fill="#B5793F" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
<ellipse cx="520" cy="780" rx="150" ry="22" fill="#C98B4E" stroke="${INK}" stroke-width="6"/>
<path d="M496 772 q-26 -10 -20 -44 q6 -30 40 -32 q34 2 40 32 q6 34 -20 44 Z" fill="#3A2416" stroke="${INK}" stroke-width="5"/>
<path d="M516 700 l0 -36 q0 -8 8 -8" fill="none" stroke="#3A2416" stroke-width="12" stroke-linecap="round"/><path d="M546 716 q22 -4 20 16 q-2 16 -22 14" fill="none" stroke="#3A2416" stroke-width="7"/>
${[420, 450, 590, 620].map((x) => `<path d="M${x} 770 l18 0 l-3 -18 l-12 0 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`).join('')}
${steam}`;
}

/** A living room: pale walls, a lamp, a rug and a big sofa. */
function living(home: string, T: number) {
  return `<rect x="-200" y="-200" width="1400" height="840" fill="#CFE3E6"/>
<rect x="-200" y="560" width="1400" height="14" fill="#A9C6CB"/>
<rect x="-200" y="640" width="1400" height="560" fill="#B98A5E"/>
<ellipse cx="500" cy="905" rx="420" ry="60" fill="#D9C27E" stroke="${INK}" stroke-width="5"/>
<line x1="880" y1="380" x2="880" y2="840" stroke="${INK}" stroke-width="8"/><path d="M830 380 L930 380 L905 300 L855 300 Z" fill="#FFE08A" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
<circle cx="880" cy="340" r="${f(70 + 6 * Math.sin(T * 2))}" fill="#FFF4C2" fill-opacity="0.25"/>
<path d="M190 620 q0 -120 90 -120 L720 500 q90 0 90 120 L810 760 L190 760 Z" fill="#7C5A86" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
<rect x="150" y="640" width="70" height="170" rx="30" fill="#8E6C98" stroke="${INK}" stroke-width="7"/><rect x="780" y="640" width="70" height="170" rx="30" fill="#8E6C98" stroke="${INK}" stroke-width="7"/>
<rect x="210" y="700" width="580" height="90" rx="22" fill="#8E6C98" stroke="${INK}" stroke-width="7"/>
<rect x="430" y="610" width="90" height="70" rx="14" fill="${home}" stroke="${INK}" stroke-width="5" transform="rotate(-8 475 645)"/>`;
}

/** A TV studio: deep blue with moving light beams. The desk is drawn in front of the pundits (studioDesk). */
function studio(T: number) {
  const beams = [0, 1, 2, 3]
    .map((i) => {
      const x = 120 + i * 260 + 40 * Math.sin(T * 0.8 + i);
      return `<polygon points="${f(x - 30)},-100 ${f(x + 30)},-100 ${f(x + 140)},700 ${f(x - 140)},700" fill="#FFFFFF" fill-opacity="0.05"/>`;
    })
    .join('');
  return `<rect x="-200" y="-200" width="1400" height="1400" fill="#0F1A38"/>${beams}
${Array.from({ length: 12 }, (_, i) => `<circle cx="${40 + i * 85}" cy="${60 + (i % 2) * 18}" r="7" fill="#9FB4FF" fill-opacity="0.6"/>`).join('')}
<rect x="-200" y="780" width="1400" height="420" fill="#0B1430"/>`;
}

/** The pundits' desk, split in the two clubs' colours. */
export function studioDesk(home: string, away: string) {
  return `<path d="M120 800 L880 800 L930 1020 L70 1020 Z" fill="#E9EEF5" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>
<path d="M135 840 L500 840 L500 885 L128 885 Z" fill="${home}"/><path d="M500 840 L865 840 L872 885 L500 885 Z" fill="${away}"/>
<rect x="100" y="790" width="800" height="22" rx="8" fill="#FFFFFF" stroke="${INK}" stroke-width="6"/>`;
}

/** Close up in the stands: rows of fans in the home club's colours, and a giant flag waving above. */
function terrace(home: string, away: string, T: number) {
  let crowd = '';
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 12; i++) {
      const x = -20 + i * 92 + (row % 2) * 46;
      const y = 380 + row * 95 - Math.abs(Math.sin(T * 5.4 + i * 1.3 + row)) * 16;
      const c = i % 5 === 3 ? away : home;
      crowd += `<circle cx="${x}" cy="${f(y)}" r="30" fill="#7A4E2D" stroke="${INK}" stroke-width="4"/><path d="M${x - 34} ${f(y + 66)} q34 -44 68 0 Z" fill="${c}" stroke="${INK}" stroke-width="4"/><path d="M${x - 26} ${f(y + 20)} l-14 -44 M${x + 26} ${f(y + 20)} l14 -44" stroke="#7A4E2D" stroke-width="12" stroke-linecap="round"/>`;
    }
  }
  const flag = Array.from({ length: 21 }, (_, i) => {
    const x = 40 + i * 46;
    return `${x},${f(70 + 18 * Math.sin(T * 4 - i * 0.6))}`;
  });
  const flagBottom = Array.from({ length: 21 }, (_, i) => {
    const x = 40 + (20 - i) * 46;
    return `${x},${f(260 + 18 * Math.sin(T * 4 - (20 - i) * 0.6))}`;
  });
  return `<rect x="-200" y="-200" width="1400" height="1400" fill="#20242C"/>
<polygon points="${[...flag, ...flagBottom].join(' ')}" fill="${home}" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
<polyline points="${Array.from({ length: 21 }, (_, i) => `${40 + i * 46},${f(165 + 18 * Math.sin(T * 4 - i * 0.6))}`).join(' ')}" fill="none" stroke="${LIME}" stroke-width="26"/>
${crowd}
<rect x="-200" y="660" width="1400" height="540" fill="#3A3F4A"/>`;
}

/** The front railing of the terrace (drawn in front of the back rows, behind the front row). */
export const terraceRail = () => `<rect x="-200" y="700" width="1400" height="18" rx="9" fill="#C9CED6" stroke="${INK}" stroke-width="5"/>${Array.from({ length: 16 }, (_, i) => `<rect x="${-180 + i * 90}" y="712" width="12" height="90" fill="#C9CED6" stroke="${INK}" stroke-width="4"/>`).join('')}`;

/** On the road: sky, a skyline scrolling slower than the road, lane markings. */
function road(T: number) {
  const skyline = (speed: number, base: number, colour: string, seed: number) => {
    const shift = (T * speed) % 160;
    return Array.from({ length: 12 }, (_, i) => {
      const w = 70 + ((i * seed) % 5) * 18;
      const h = 90 + ((i * seed * 7) % 6) * 40;
      const x = -200 + i * 160 + shift;
      return `<rect x="${f(x)}" y="${base - h}" width="${w}" height="${h + 10}" fill="${colour}" stroke="${INK}" stroke-width="4"/>${Array.from({ length: Math.floor(h / 50) }, (_, k) => `<rect x="${f(x + 14)}" y="${base - h + 18 + k * 46}" width="${w - 28}" height="14" fill="#FFE9A8" fill-opacity="0.7"/>`).join('')}`;
    }).join('');
  };
  const dashes = Array.from({ length: 10 }, (_, i) => `<rect x="${f(-200 + i * 180 + ((T * 520) % 180))}" y="842" width="100" height="14" rx="6" fill="#F6F3EC"/>`).join('');
  return `<rect x="-200" y="-200" width="1400" height="900" fill="#8FD3F4"/>
<circle cx="820" cy="140" r="70" fill="#FFE27A" fill-opacity="0.9"/>
${skyline(40, 640, '#B7C3D6', 3)}${skyline(120, 700, '#8C9AB3', 7)}
<rect x="-200" y="700" width="1400" height="500" fill="#5A5F69"/>
<rect x="-200" y="700" width="1400" height="16" fill="#C9CED6"/>${dashes}`;
}

/** A street after the win: house fronts, bunting in the club's colours across the road. */
function street(home: string, T: number) {
  const fronts = ['#F7C59F', '#A7D7C5', '#F4E285', '#C9B6E4', '#F7A9A8', '#B8D8F2']
    .map((c, i) => {
      const x = -200 + i * 240;
      return `<rect x="${x}" y="200" width="240" height="520" fill="${c}" stroke="${INK}" stroke-width="5"/>${[0, 1].map((r) => [0, 1].map((k) => `<rect x="${x + 40 + k * 100}" y="${260 + r * 150}" width="60" height="90" rx="6" fill="#5B7DB1" stroke="${INK}" stroke-width="4"/>`).join('')).join('')}`;
    })
    .join('');
  const bunting = (y: number, phase: number) =>
    Array.from({ length: 18 }, (_, i) => {
      const x = -180 + i * 80;
      const sway = 6 * Math.sin(T * 3 + i + phase);
      return `<polygon points="${x},${y} ${x + 50},${y + 6} ${f(x + 24 + sway)},${y + 62}" fill="${i % 2 ? home : LIME}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`;
    }).join('') + `<path d="M-200 ${y} Q500 ${y + 40} 1200 ${y}" fill="none" stroke="${INK}" stroke-width="4"/>`;
  return `<rect x="-200" y="-200" width="1400" height="420" fill="#F4D7A8"/>${fronts}
${bunting(150, 0)}${bunting(330, 1.5)}
<rect x="-200" y="720" width="1400" height="480" fill="#9AA0A8"/><rect x="-200" y="720" width="1400" height="24" fill="#C9CED6" stroke="${INK}" stroke-width="4"/>`;
}

/** The background for a setting (the stadium is drawn by the engine itself). */
export function settingSvg(setting: Exclude<SimSetting, 'stadium'>, home: string, away: string, T: number) {
  switch (setting) {
    case 'cafe':
      return cafe(home, away, T);
    case 'living':
      return living(home, T);
    case 'studio':
      return studio(T);
    case 'terrace':
      return terrace(home, away, T);
    case 'road':
      return road(T);
    case 'street':
      return street(home, T);
  }
}

/** A TV set around a screen at (x, y, w, h). */
export const tvFrame = (x: number, y: number, w: number, h: number, wall: boolean) =>
  `<rect x="${x - 16}" y="${y - 16}" width="${w + 32}" height="${h + 32}" rx="16" fill="${INK}"/>${wall ? '' : `<rect x="${x + w / 2 - 50}" y="${y + h + 16}" width="100" height="40" fill="${INK}"/><rect x="${x + w / 2 - 110}" y="${y + h + 52}" width="220" height="16" rx="6" fill="${INK}"/>`}`;

/**
 * An Addis-style blue-and-white minibus taxi at (x, y), scale s, wheels turned by
 * `roll` (radians), with `riders` fans in the windows waving scarves in `colour`.
 */
export function minibus(x: number, y: number, s: number, roll: number, riders: string[], colour: string, T: number, banner: string | null = null, aspect: number | null = null) {
  const side = fitBanner({ x: -145, y: -150, w: 310, h: 80 }, aspect, 'middle');
  const wheel = (cx: number) =>
    `<g transform="translate(${cx} 0) rotate(${f((roll * 180) / Math.PI)})"><circle r="44" fill="${INK}"/><circle r="22" fill="#C9CED6" stroke="${INK}" stroke-width="4"/>${[0, 60, 120].map((a) => `<line x1="0" y1="-20" x2="0" y2="20" stroke="${INK}" stroke-width="5" transform="rotate(${a})"/>`).join('')}</g>`;
  const windows = riders
    .map((skinColour, i) => {
      const wx = -250 + i * 150;
      const wave = 14 * Math.sin(T * 7 + i * 1.7);
      return `<rect x="${wx}" y="-250" width="120" height="90" rx="12" fill="#BFE6F7" stroke="${INK}" stroke-width="6"/>
<circle cx="${wx + 48}" cy="-200" r="27" fill="${skinColour}" stroke="${INK}" stroke-width="5"/><path d="M${wx + 22} -208 Q${wx + 26} -232 ${wx + 48} -230 Q${wx + 70} -232 ${wx + 74} -208 Q${wx + 62} -220 ${wx + 48} -219 Q${wx + 34} -220 ${wx + 22} -208 Z" fill="${INK}"/>
<circle cx="${wx + 39}" cy="-204" r="6" fill="#FFFFFF" stroke="${INK}" stroke-width="2.5"/><circle cx="${wx + 57}" cy="-204" r="6" fill="#FFFFFF" stroke="${INK}" stroke-width="2.5"/><circle cx="${wx + 40}" cy="-203" r="2.8" fill="${INK}"/><circle cx="${wx + 58}" cy="-203" r="2.8" fill="${INK}"/>
<path d="M${wx + 36} -190 Q${wx + 48} -176 ${wx + 60} -190 Z" fill="#FFFFFF" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
<path d="M${wx + 104} -178 l18 ${f(-82 - wave)}" stroke="${INK}" stroke-width="22" stroke-linecap="round"/><path d="M${wx + 104} -178 l18 ${f(-82 - wave)}" stroke="${skinColour}" stroke-width="14" stroke-linecap="round"/>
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

