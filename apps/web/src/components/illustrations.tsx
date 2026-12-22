/** Original spot illustrations for empty/error states. Flat, on-palette, no third-party art. */
type P = { className?: string };
const INK = '#14161A';

export function PitchArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <rect x="10" y="20" width="180" height="104" rx="14" fill="#0E5C3A" />
      <rect x="10" y="20" width="180" height="104" rx="14" fill="none" stroke={INK} strokeWidth="3" />
      <g stroke="#F6F3EC" strokeOpacity=".7" strokeWidth="2.5" fill="none">
        <line x1="100" y1="22" x2="100" y2="122" />
        <circle cx="100" cy="72" r="16" />
        <rect x="12" y="50" width="22" height="44" />
        <rect x="166" y="50" width="22" height="44" />
      </g>
      <circle cx="132" cy="58" r="9" fill="#fff" stroke={INK} strokeWidth="2.5" />
      <path d="M132 53 l4 3 -1.5 5 h-5 l-1.5 -5z" fill={INK} />
      <path d="M150 28 l6 -12 M160 34 l12 -6 M144 30 l-2 -12" stroke="#C6F432" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function MegaphoneArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <circle cx="100" cy="70" r="58" fill="#C6F432" />
      <path d="M56 62 L120 36 L120 104 L56 82 Z" fill="#F6F3EC" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <rect x="44" y="58" width="16" height="28" rx="6" fill="#FF5A1F" stroke={INK} strokeWidth="4" />
      <path d="M66 84 L74 112 L86 108 L80 86" fill="#F6F3EC" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M134 52 q14 18 0 36 M146 40 q24 30 0 60" stroke={INK} strokeWidth="4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function TrophyArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <rect x="40" y="110" width="120" height="10" rx="5" fill={INK} opacity=".12" />
      <path d="M72 26 H128 V58 C128 80 114 92 100 92 C86 92 72 80 72 58 Z" fill="#E9A800" stroke={INK} strokeWidth="4" />
      <path d="M72 36 H56 C56 58 66 66 76 66 M128 36 H144 C144 58 134 66 124 66" fill="none" stroke={INK} strokeWidth="4" />
      <rect x="90" y="92" width="20" height="14" fill="#E9A800" stroke={INK} strokeWidth="4" />
      <rect x="74" y="106" width="52" height="10" rx="3" fill={INK} />
      <path d="M88 44 l12 -8 12 8" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".7" />
    </svg>
  );
}

export function ClapperArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <rect x="44" y="52" width="112" height="70" rx="10" fill="#14161A" />
      <path d="M44 38 L152 22 L156 46 L48 62 Z" fill="#F6F3EC" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${62 + i * 24} ${35 - i * 3.5} l14 -2 -6 20 -14 2z`} fill={INK} />
      ))}
      <polygon points="92,72 92,104 118,88" fill="#C6F432" />
    </svg>
  );
}

export function BellArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <circle cx="100" cy="70" r="56" fill="#E7F1EA" />
      <path d="M100 30 C78 30 70 48 70 66 V86 L60 98 H140 L130 86 V66 C130 48 122 30 100 30 Z" fill="#F6F3EC" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <circle cx="100" cy="106" r="9" fill="#C6F432" stroke={INK} strokeWidth="4" />
      <path d="M140 40 l10 -8 M146 56 l14 0" stroke={INK} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function CrowdArt({ className }: P) {
  const heads = [
    [56, '#0E5C3A', '#8D5524'],
    [100, '#FF5A1F', '#6B4226'],
    [144, '#2F6FED', '#C68642'],
  ] as const;
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      {heads.map(([x, shirt, skin]) => (
        <g key={x} transform={`translate(${x} 118)`}>
          <path d="M-26 0 C-26 -26 26 -26 26 0 Z" fill={shirt} stroke={INK} strokeWidth="3.5" />
          <circle cy="-44" r="16" fill={skin} stroke={INK} strokeWidth="3.5" />
          <path d="M-16 -30 Q0 -22 16 -30 L16 -24 Q0 -16 -16 -24Z" fill="#C6F432" stroke={INK} strokeWidth="2.5" />
        </g>
      ))}
      <path d="M40 30 l8 10 M100 18 v14 M160 30 l-8 10" stroke={INK} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function VersusArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <path d="M20 20 H112 L88 120 H20 Z" fill="#0E5C3A" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M180 20 H118 L94 120 H180 Z" fill="#FF5A1F" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <circle cx="103" cy="70" r="24" fill={INK} />
      <text x="103" y="79" textAnchor="middle" fontFamily="Anton, sans-serif" fontSize="24" fill="#C6F432">VS</text>
    </svg>
  );
}

export function OfflineArt({ className }: P) {
  return (
    <svg viewBox="0 0 200 140" className={className} aria-hidden>
      <path d="M58 100 H146 C166 100 170 72 150 66 C150 46 126 36 112 50 C104 32 72 34 72 60 C52 60 46 100 58 100 Z" fill="#F6F3EC" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M86 70 l28 22 M114 70 l-28 22" stroke="#D7263D" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
