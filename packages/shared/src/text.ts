/** Unicode ranges for the Ethiopic script (Ge'ez/Amharic). */
const ETHIOPIC = /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/u;
const ETHIOPIC_G = /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/gu;

export function isEthiopicChar(ch: string): boolean {
  return ETHIOPIC.test(ch);
}

/** Share of letters that are Ethiopic (0..1). Used to validate Amharic output. */
export function ethiopicRatio(text: string): number {
  const letters = Array.from(text).filter((c) => /\p{L}/u.test(c));
  if (letters.length === 0) return 0;
  const eth = text.match(ETHIOPIC_G)?.length ?? 0;
  return eth / letters.length;
}

export function containsEthiopic(text: string): boolean {
  return ETHIOPIC.test(text);
}

/**
 * Approximate advance width of a character in em units. Good enough for
 * line-breaking decisions; final rendering is done by a real shaper.
 */
export function charWidthEm(ch: string, fontWidthFactor = 1): number {
  if (ch === ' ') return 0.26 * fontWidthFactor;
  if (isEthiopicChar(ch)) return 0.92; // Noto Sans Ethiopic glyphs are near-square
  if (/[A-Z0-9]/.test(ch)) return 0.5 * fontWidthFactor;
  if (/[MW@%]/.test(ch)) return 0.75 * fontWidthFactor;
  if (/[a-z]/.test(ch)) return 0.44 * fontWidthFactor;
  if (/[.,:;'!|il]/.test(ch)) return 0.22 * fontWidthFactor;
  return 0.5 * fontWidthFactor;
}

export function measureEm(text: string, fontWidthFactor = 1): number {
  let w = 0;
  for (const ch of Array.from(text)) w += charWidthEm(ch, fontWidthFactor);
  return w;
}

/** Split into breakable tokens, keeping Ethiopic word separators attached. */
function tokenize(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[\s፡።፣፤])/u)
    .map((t) => t.trimEnd())
    .filter(Boolean);
}

/**
 * Greedy line wrap for both Latin and Ethiopic text.
 * @param maxEm width available in em units (box width / font size)
 */
export function wrapText(text: string, maxEm: number, fontWidthFactor = 1, maxLines = 6): string[] {
  const lines: string[] = [];
  let current = '';
  const push = (l: string) => {
    if (l.trim()) lines.push(l.trim());
  };
  for (const token of tokenize(text)) {
    const candidate = current ? `${current} ${token}`.replace(/([፡።፣፤]) /gu, '$1 ') : token;
    if (measureEm(candidate, fontWidthFactor) <= maxEm) {
      current = candidate;
      continue;
    }
    if (current) push(current);
    if (measureEm(token, fontWidthFactor) <= maxEm) {
      current = token;
      continue;
    }
    // Hard-break an over-long token character by character.
    let chunk = '';
    for (const ch of Array.from(token)) {
      if (measureEm(chunk + ch, fontWidthFactor) > maxEm && chunk) {
        push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    current = chunk;
  }
  push(current);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1]!.replace(/\s*\S{0,3}$/u, '')}…`;
    return kept;
  }
  return lines;
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function timeAgo(date: Date | string, now = new Date()): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const s = Math.max(0, Math.round((now.getTime() - d.getTime()) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function compactNumber(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}
