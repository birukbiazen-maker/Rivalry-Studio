import { describe, expect, it } from 'vitest';
import { computeTimeline, DEFAULT_MEME_SPEC, estimateVideoCredits, ethiopicRatio, fitDurations, memeSpecSchema, registerSchema, renderMemeSvg, wrapText } from './index';

describe('text', () => {
  it('detects Ethiopic script', () => {
    expect(ethiopicRatio('ሸረሪቷ ብቻ ናት')).toBe(1);
    expect(ethiopicRatio('Spurs fans')).toBe(0);
  });
  it('wraps Amharic and Latin text within the width', () => {
    const lines = wrapText('የኢትዮጵያ ቡና የዋንጫ ካቢኔ ውስጥ ሸረሪት ቤት ሠርቷል', 8);
    expect(lines.length).toBeGreaterThan(1);
    expect(wrapText('SPURS FANS IN AUGUST', 20)).toEqual(['SPURS FANS IN AUGUST']);
    expect(wrapText('a'.repeat(100), 10).every((l) => l.length <= 23)).toBe(true);
  });
});

describe('meme compositor', () => {
  it('renders every template with escaped text', () => {
    for (const template of ['split_derby', 'headline', 'scoreboard', 'reaction', 'quote_card', 'versus'] as const) {
      const svg = renderMemeSvg({ ...DEFAULT_MEME_SPEC, template, topText: 'Tom & <Jerry>', bottomText: 'ሸረሪቷ' });
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.toUpperCase()).toContain('&LT;JERRY&GT;');
      expect(svg).not.toContain('<Jerry>');
    }
  });
  it('validates specs strictly', () => {
    expect(memeSpecSchema.safeParse({ ...DEFAULT_MEME_SPEC, textColor: 'red' }).success).toBe(false);
  });
});

describe('video timeline', () => {
  it('overlaps transitions and fits durations to the target', () => {
    const t = computeTimeline([
      { id: 'a', durationMs: 3000, transition: 'fade' },
      { id: 'b', durationMs: 3000, transition: 'fade' },
      { id: 'c', durationMs: 3000, transition: 'cut' },
    ]);
    expect(t.totalMs).toBe(8600);
    const fitted = fitDurations([2000, 2000, 2000, 2000], 15000, 3);
    expect(fitted.reduce((a, b) => a + b, 0)).toBe(15000 + 3 * 400);
  });
  it('estimates credits', () => {
    expect(estimateVideoCredits(4, 15).total).toBe(2 + 12 + 4 + 2);
  });
});

describe('auth schema', () => {
  it('requires strong-enough passwords and normalises usernames', () => {
    expect(registerSchema.safeParse({ email: 'a@b.co', username: 'Abc', displayName: 'A', password: 'short', acceptTerms: true }).success).toBe(false);
    const ok = registerSchema.parse({ email: 'A@B.co', username: 'Abc_1', displayName: 'A', password: 'long-enough-1', acceptTerms: true });
    expect(ok).toMatchObject({ email: 'a@b.co', username: 'abc_1' });
  });
});
