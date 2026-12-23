import { escapeXml } from '@sceneai/shared';

/**
 * Procedural illustration engine: composes original flat-vector scenes from a
 * library of hand-built motifs chosen by keywords in the prompt. Output is
 * deterministic per seed and contains no third-party artwork, logos or likenesses.
 */

type Motif = (p: Palette, rand: () => number) => string;
interface Palette {
  primary: string;
  secondary: string;
  ink: string;
  paper: string;
  skin: string[];
}

const SKIN = ['#8D5524', '#A0673A', '#6B4226', '#C68642', '#5A3A22'];

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 4294967296;
  };
}

const ball = (x: number, y: number, r: number, ink = '#14161A') =>
  `<g transform="translate(${x} ${y})"><circle r="${r}" fill="#FFFFFF" stroke="${ink}" stroke-width="${r * 0.08}"/><path d="M0 ${-r * 0.42} L${r * 0.4} ${-r * 0.13} L${r * 0.25} ${r * 0.34} L${-r * 0.25} ${r * 0.34} L${-r * 0.4} ${-r * 0.13} Z" fill="${ink}"/><path d="M0 ${-r * 0.42} V${-r} M${r * 0.4} ${-r * 0.13} L${r * 0.95} ${-r * 0.3} M${r * 0.25} ${r * 0.34} L${r * 0.58} ${r * 0.8} M${-r * 0.25} ${r * 0.34} L${-r * 0.58} ${r * 0.8} M${-r * 0.4} ${-r * 0.13} L${-r * 0.95} ${-r * 0.3}" stroke="${ink}" stroke-width="${r * 0.07}"/></g>`;

/** A friendly flat character: round head, scarf in team colour, expressive face. */
const fan = (x: number, y: number, s: number, shirt: string, scarf: string, skin: string, mood: 'happy' | 'shock' | 'calm' = 'happy') => {
  const mouth =
    mood === 'shock'
      ? `<ellipse cx="0" cy="${-s * 0.62}" rx="${s * 0.07}" ry="${s * 0.09}" fill="#14161A"/>`
      : mood === 'calm'
        ? `<path d="M${-s * 0.08} ${-s * 0.62} Q0 ${-s * 0.58} ${s * 0.08} ${-s * 0.62}" stroke="#14161A" stroke-width="${s * 0.025}" fill="none" stroke-linecap="round"/>`
        : `<path d="M${-s * 0.11} ${-s * 0.64} Q0 ${-s * 0.52} ${s * 0.11} ${-s * 0.64}" stroke="#14161A" stroke-width="${s * 0.03}" fill="#FFFFFF" stroke-linecap="round"/>`;
  return `<g transform="translate(${x} ${y})">
<path d="M${-s * 0.42} 0 C${-s * 0.42} ${-s * 0.42} ${s * 0.42} ${-s * 0.42} ${s * 0.42} 0 Z" fill="${shirt}"/>
<circle cx="0" cy="${-s * 0.7}" r="${s * 0.26}" fill="${skin}"/>
<path d="M${-s * 0.27} ${-s * 0.78} C${-s * 0.25} ${-s * 1.05} ${s * 0.25} ${-s * 1.05} ${s * 0.27} ${-s * 0.78} C${s * 0.1} ${-s * 0.9} ${-s * 0.1} ${-s * 0.9} ${-s * 0.27} ${-s * 0.78} Z" fill="#14161A"/>
<circle cx="${-s * 0.09}" cy="${-s * 0.74}" r="${s * 0.03}" fill="#14161A"/><circle cx="${s * 0.09}" cy="${-s * 0.74}" r="${s * 0.03}" fill="#14161A"/>
${mouth}
<path d="M${-s * 0.26} ${-s * 0.45} Q0 ${-s * 0.32} ${s * 0.26} ${-s * 0.45} L${s * 0.26} ${-s * 0.36} Q0 ${-s * 0.22} ${-s * 0.26} ${-s * 0.36} Z" fill="${scarf}"/>
<rect x="${s * 0.1}" y="${-s * 0.36}" width="${s * 0.1}" height="${s * 0.3}" rx="${s * 0.03}" fill="${scarf}"/>
</g>`;
};

const MOTIFS: Record<string, { keywords: string[]; draw: Motif }> = {
  stadium: {
    keywords: ['stadium', 'floodlight', 'pitch', 'kick-off', 'kickoff', 'match', 'derby'],
    draw: (p) => `
<ellipse cx="500" cy="760" rx="460" ry="150" fill="${p.ink}" opacity="0.9"/>
<ellipse cx="500" cy="740" rx="400" ry="110" fill="#2F8F4E"/>
<ellipse cx="500" cy="740" rx="330" ry="80" fill="none" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="5"/>
<line x1="500" y1="660" x2="500" y2="820" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="5"/>
<circle cx="500" cy="740" r="34" fill="none" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="5"/>
${[140, 860].map((x) => `<g><rect x="${x - 10}" y="280" width="20" height="420" fill="${p.ink}"/><rect x="${x - 70}" y="230" width="140" height="70" rx="10" fill="${p.ink}"/>${[0, 1, 2].map((i) => `<circle cx="${x - 40 + i * 40}" cy="265" r="15" fill="#FFF7C2"/>`).join('')}<path d="M${x} 300 L${x < 500 ? 520 : 480} 740 L${x < 500 ? 380 : 620} 740 Z" fill="#FFF7C2" opacity="0.16"/></g>`).join('')}
${ball(500, 700, 34)}`,
  },
  trophy: {
    keywords: ['trophy', 'cabinet', 'cup', 'title', 'museum'],
    draw: (p) => `
<rect x="250" y="220" width="500" height="600" rx="24" fill="${p.paper}" stroke="${p.ink}" stroke-width="14"/>
<line x1="250" y1="420" x2="750" y2="420" stroke="${p.ink}" stroke-width="10"/><line x1="250" y1="620" x2="750" y2="620" stroke="${p.ink}" stroke-width="10"/>
<g stroke="${p.ink}" stroke-width="3" fill="none" opacity="0.7"><path d="M260 230 L340 310 M260 290 L320 230 M260 230 Q300 270 260 310"/><circle cx="300" cy="270" r="22"/><circle cx="300" cy="270" r="40"/></g>
<g transform="translate(560 690)"><path d="M-50 -90 H50 V-40 C50 0 25 20 0 20 C-25 20 -50 0 -50 -40 Z" fill="${p.secondary}" stroke="${p.ink}" stroke-width="8"/><rect x="-14" y="20" width="28" height="40" fill="${p.secondary}" stroke="${p.ink}" stroke-width="8"/><rect x="-45" y="60" width="90" height="22" rx="4" fill="${p.ink}"/></g>
<g transform="translate(330 280)"><circle r="12" fill="${p.ink}"/><line x1="0" y1="12" x2="0" y2="60" stroke="${p.ink}" stroke-width="2"/></g>
<rect x="250" y="220" width="500" height="600" rx="24" fill="#FFFFFF" opacity="0.08"/>`,
  },
  minibus: {
    keywords: ['minibus', 'bus', 'taxi', 'door', 'get in'],
    draw: (p, r) => `
<g transform="translate(150 380)">
<rect x="0" y="0" width="700" height="330" rx="60" fill="#2C6EB5"/><rect x="0" y="200" width="700" height="130" rx="30" fill="#FFFFFF"/>
${[60, 220, 380].map((x) => `<rect x="${x}" y="50" width="130" height="110" rx="16" fill="#CFE6FF" stroke="${p.ink}" stroke-width="6"/>`).join('')}
<rect x="550" y="50" width="110" height="250" rx="12" fill="${p.ink}"/><rect x="560" y="60" width="90" height="230" rx="8" fill="#FFF7C2"/>
<circle cx="160" cy="340" r="62" fill="${p.ink}"/><circle cx="160" cy="340" r="26" fill="#BFC5CE"/><circle cx="560" cy="340" r="62" fill="${p.ink}"/><circle cx="560" cy="340" r="26" fill="#BFC5CE"/>
${fan(605, 290, 150, p.primary, p.secondary, p.skin[Math.floor(r() * p.skin.length)]!, 'happy')}
<path d="M690 170 C780 150 820 120 840 80" stroke="${p.ink}" stroke-width="14" fill="none" stroke-linecap="round"/>
</g>`,
  },
  coffee: {
    keywords: ['coffee', 'buna', 'jebena', 'cup', 'café', 'cafe', 'sipping'],
    draw: (p) => `
<ellipse cx="500" cy="800" rx="360" ry="60" fill="${p.ink}" opacity="0.12"/>
<g transform="translate(380 520)"><path d="M-60 -200 C-30 -260 30 -260 60 -200 L50 -120 C140 -60 150 120 60 180 C20 210 -20 210 -60 180 C-150 120 -140 -60 -50 -120 Z" fill="${p.ink}"/><path d="M60 -40 C150 -80 190 -170 230 -190" stroke="${p.ink}" stroke-width="26" fill="none" stroke-linecap="round"/><path d="M-80 -40 C-150 -20 -160 80 -100 110" stroke="${p.ink}" stroke-width="22" fill="none"/><rect x="-30" y="-290" width="60" height="70" rx="20" fill="${p.secondary}"/></g>
<g transform="translate(660 700)"><path d="M-70 -60 H70 L55 40 C50 60 -50 60 -55 40 Z" fill="${p.paper}" stroke="${p.ink}" stroke-width="10"/><path d="M-40 -110 C-10 -140 -50 -170 -20 -200 M20 -110 C50 -140 10 -170 40 -200" stroke="${p.ink}" stroke-width="8" fill="none" stroke-linecap="round" opacity="0.6"/></g>
${ball(720, 470, 40)}`,
  },
  gps: {
    keywords: ['gps', 'recalculating', 'screen', 'phone', 'tag', 'sat-nav'],
    draw: (p) => `
<rect x="250" y="200" width="500" height="640" rx="60" fill="${p.ink}"/><rect x="280" y="250" width="440" height="520" rx="24" fill="${p.paper}"/>
<path d="M340 680 C340 520 660 560 640 400 C630 320 520 300 460 360" stroke="${p.primary}" stroke-width="22" fill="none" stroke-linecap="round" stroke-dasharray="2 40"/>
<circle cx="500" cy="480" r="120" fill="none" stroke="${p.secondary}" stroke-width="18" stroke-dasharray="60 30"/>
${ball(500, 480, 50)}
<rect x="330" y="290" width="340" height="56" rx="28" fill="${p.secondary}"/><text x="500" y="327" text-anchor="middle" font-family="Archivo Black" font-size="26" fill="${p.ink}">RECALCULATING…</text>`,
  },
  clouds: {
    keywords: ['cloud', 'rain', 'storm', 'weather', 'sunset', 'sky', 'skyline', 'city', 'dusk'],
    draw: (p) => `
<circle cx="500" cy="420" r="170" fill="#FFC94A"/>
${[[230, 300], [700, 260], [520, 180]].map(([x, y]) => `<g transform="translate(${x} ${y})" fill="#FFFFFF"><circle r="70"/><circle cx="70" cy="10" r="56"/><circle cx="-70" cy="16" r="52"/><rect x="-120" y="10" width="240" height="60" rx="30"/></g>`).join('')}
<g fill="${p.ink}">${[[120, 260], [220, 360], [320, 300], [420, 420], [540, 340], [640, 400], [760, 280], [860, 360]].map(([x, h]) => `<rect x="${x! - 45}" y="${880 - h!}" width="90" height="${h}"/>`).join('')}</g>
<g fill="#FFF7C2" opacity="0.85">${[[100, 650], [200, 560], [300, 610], [420, 500], [520, 580], [640, 520], [740, 640], [840, 560]].map(([x, y]) => `<rect x="${x}" y="${y}" width="18" height="22"/>`).join('')}</g>`,
  },
  doctor: {
    keywords: ['doctor', 'stress', 'clipboard', 'nervous'],
    draw: (p, r) => `
${fan(330, 820, 420, '#FFFFFF', '#2C6EB5', p.skin[Math.floor(r() * p.skin.length)]!, 'calm')}
<rect x="220" y="560" width="120" height="160" rx="10" fill="${p.paper}" stroke="${p.ink}" stroke-width="8"/><line x1="245" y1="600" x2="315" y2="600" stroke="${p.ink}" stroke-width="6"/><line x1="245" y1="635" x2="315" y2="635" stroke="${p.ink}" stroke-width="6"/>
${fan(680, 840, 380, p.primary, p.secondary, p.skin[Math.floor(r() * p.skin.length)]!, 'shock')}
<g stroke="${p.ink}" stroke-width="8" stroke-linecap="round"><line x1="620" y1="330" x2="600" y2="290"/><line x1="680" y1="320" x2="680" y2="275"/><line x1="740" y1="330" x2="760" y2="290"/></g>`,
  },
  fans: {
    keywords: ['fan', 'fans', 'crowd', 'supporters', 'celebrat', 'laughing', 'calm', 'relaxed', 'plan'],
    draw: (p, r) => {
      const c = (i: number) => p.skin[Math.floor(r() * p.skin.length + i) % p.skin.length]!;
      return `${fan(250, 860, 330, p.primary, p.secondary, c(0), 'happy')}${fan(500, 900, 380, p.secondary, p.primary, c(1), 'shock')}${fan(750, 860, 330, p.primary, p.secondary, c(2), 'happy')}
<g transform="translate(500 330) rotate(-8)"><rect x="-260" y="-70" width="520" height="140" rx="16" fill="${p.paper}" stroke="${p.ink}" stroke-width="10"/><path d="M-200 -20 H120 M-200 20 H60" stroke="${p.ink}" stroke-width="14" stroke-linecap="round"/>${ball(190, 0, 44)}</g>`;
    },
  },
  spider: {
    keywords: ['spider', 'web', 'suitcase'],
    draw: (p) => `
<g stroke="${p.ink}" stroke-width="4" fill="none" opacity="0.75" transform="translate(500 420)">${[60, 130, 200, 270].map((r) => `<circle r="${r}"/>`).join('')}${Array.from({ length: 8 }, (_, i) => `<line x1="0" y1="0" x2="${Math.cos((i * Math.PI) / 4) * 300}" y2="${Math.sin((i * Math.PI) / 4) * 300}"/>`).join('')}</g>
<g transform="translate(500 640)"><ellipse rx="60" ry="46" fill="${p.ink}"/><circle cx="-20" cy="-10" r="10" fill="#FFFFFF"/><circle cx="20" cy="-10" r="10" fill="#FFFFFF"/>${[-1, 1].map((d) => [0, 1, 2].map((i) => `<path d="M${d * 50} ${-10 + i * 20} Q${d * 110} ${-40 + i * 30} ${d * 130} ${10 + i * 30}" stroke="${p.ink}" stroke-width="9" fill="none"/>`).join('')).join('')}<rect x="60" y="20" width="90" height="70" rx="10" fill="${p.secondary}" stroke="${p.ink}" stroke-width="6"/></g>`,
  },
  desk: {
    keywords: ['desk', 'excuses', 'scroll', 'paper', 'writer', 'history', 'book'],
    draw: (p, r) => `
<rect x="140" y="640" width="720" height="40" rx="10" fill="${p.ink}"/><rect x="190" y="680" width="30" height="200" fill="${p.ink}"/><rect x="780" y="680" width="30" height="200" fill="${p.ink}"/>
${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${430 + (i % 2) * 20}" y="${600 - i * 60}" width="320" height="50" rx="8" fill="${p.paper}" stroke="${p.ink}" stroke-width="6" transform="rotate(${(i % 3) - 1} 590 ${620 - i * 60})"/>`).join('')}
${fan(320, 650, 300, p.primary, p.secondary, p.skin[Math.floor(r() * p.skin.length)]!, 'shock')}`,
  },
  poster: {
    keywords: [],
    draw: (p) => `
<g transform="translate(500 500) rotate(-12)"><rect x="-380" y="-120" width="760" height="240" fill="${p.secondary}"/><rect x="-380" y="-120" width="760" height="240" fill="none" stroke="${p.ink}" stroke-width="12"/></g>
<path d="M120 860 L500 300 L880 860 Z" fill="${p.primary}" opacity="0.9"/>
${ball(500, 560, 130)}
${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<line x1="500" y1="560" x2="${500 + Math.cos((i * Math.PI) / 4) * 300}" y2="${560 + Math.sin((i * Math.PI) / 4) * 300}" stroke="${p.ink}" stroke-width="10" stroke-linecap="round" opacity="0.35" stroke-dasharray="30 30"/>`).join('')}`,
  },
};

function background(style: string, w: number, h: number, p: Palette): string {
  switch (style) {
    case 'neon':
      return `<rect width="${w}" height="${h}" fill="#0B0D12"/><defs><radialGradient id="glow" cx="0.5" cy="0.4" r="0.6"><stop offset="0" stop-color="${p.secondary}" stop-opacity="0.45"/><stop offset="1" stop-color="#0B0D12" stop-opacity="0"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#glow)"/>`;
    case 'retro':
      return `<rect width="${w}" height="${h}" fill="#EFE6D2"/>${Array.from({ length: Math.ceil(w / 80) + Math.ceil(h / 80) }, (_, i) => `<rect x="${i * 80 - h}" y="0" width="34" height="${h * 2}" fill="${p.primary}" opacity="0.08" transform="rotate(30 ${w / 2} ${h / 2})"/>`).join('')}`;
    case 'comic':
      return `<rect width="${w}" height="${h}" fill="${p.secondary}"/><defs><pattern id="ht" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="4" fill="#14161A" opacity="0.12"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#ht)"/>${Array.from({ length: 16 }, (_, i) => `<path d="M${w / 2} ${h / 2} L${w / 2 + Math.cos((i * Math.PI) / 8) * w * 1.5} ${h / 2 + Math.sin((i * Math.PI) / 8) * w * 1.5} L${w / 2 + Math.cos(((i + 0.5) * Math.PI) / 8) * w * 1.5} ${h / 2 + Math.sin(((i + 0.5) * Math.PI) / 8) * w * 1.5} Z" fill="#FFFFFF" opacity="${i % 2 ? 0.18 : 0}"/>`).join('')}`;
    case 'minimal':
      return `<rect width="${w}" height="${h}" fill="${p.paper}"/>`;
    default:
      return `<rect width="${w}" height="${h}" fill="${p.primary}"/><path d="M0 ${h * 0.62} L${w} ${h * 0.38} L${w} ${h} L0 ${h} Z" fill="${p.secondary}" opacity="0.9"/><circle cx="${w * 0.85}" cy="${h * 0.15}" r="${w * 0.25}" fill="#FFFFFF" opacity="0.08"/>`;
  }
}

export interface IllustrationInput {
  prompt: string;
  style: string;
  width: number;
  height: number;
  primary: string;
  secondary: string;
  seed: string;
}

export function chooseMotifs(prompt: string): string[] {
  const lower = prompt.toLowerCase();
  const scored = Object.entries(MOTIFS)
    .map(([name, m]) => ({ name, score: m.keywords.filter((k) => lower.includes(k)).length }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.length ? scored.slice(0, 1).map((s) => s.name) : ['poster'];
}

export function illustrationSvg(input: IllustrationInput): string {
  const rand = rng(input.seed);
  const p: Palette = { primary: input.primary, secondary: input.secondary, ink: '#14161A', paper: '#F6F3EC', skin: SKIN };
  const [motif] = chooseMotifs(input.prompt);
  const size = Math.min(input.width, input.height) * (input.height > input.width ? 0.95 : 0.85);
  const scale = size / 1000;
  const tx = (input.width - size) / 2;
  const ty = input.height > input.width ? input.height * 0.2 : (input.height - size) / 2;
  const sparkles = Array.from({ length: 6 }, () => {
    const x = rand() * input.width;
    const y = rand() * input.height * 0.6;
    const r = 6 + rand() * 12;
    return `<path d="M${x} ${y - r} L${x + r * 0.3} ${y - r * 0.3} L${x + r} ${y} L${x + r * 0.3} ${y + r * 0.3} L${x} ${y + r} L${x - r * 0.3} ${y + r * 0.3} L${x - r} ${y} L${x - r * 0.3} ${y - r * 0.3} Z" fill="#FFFFFF" opacity="0.5"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${input.width} ${input.height}" width="${input.width}" height="${input.height}">
<title>${escapeXml(input.prompt.slice(0, 120))}</title>
${background(input.style, input.width, input.height, p)}${sparkles}
<g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${scale.toFixed(4)})">${MOTIFS[motif!]!.draw(p, rand)}</g>
</svg>`;
}
