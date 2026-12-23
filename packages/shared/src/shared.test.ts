import { describe, expect, it } from 'vitest';
import { aiBadgeSvg, clipSecondsFor, computeTimeline, DEFAULT_MEME_SPEC, defaultVideoSettings, estimateVideoCredits, ethiopicRatio, fitDurations, memeSpecSchema, registerSchema, renderMemeSvg, videoSettingsPatchSchema, videoSettingsSchema, wrapText } from './index';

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
    // Animated scenes are free; AI pictures cost per scene.
    expect(estimateVideoCredits(4, 15).total).toBe(2 + 0 + 4 + 2);
    expect(estimateVideoCredits(4, 15, undefined, { pictures: true }).total).toBe(2 + 12 + 4 + 2);
  });
});

describe('auth schema', () => {
  it('requires strong-enough passwords and normalises usernames', () => {
    expect(registerSchema.safeParse({ email: 'a@b.co', username: 'Abc', displayName: 'A', password: 'short', acceptTerms: true }).success).toBe(false);
    const ok = registerSchema.parse({ email: 'A@B.co', username: 'Abc_1', displayName: 'A', password: 'long-enough-1', acceptTerms: true });
    expect(ok).toMatchObject({ email: 'a@b.co', username: 'abc_1' });
  });
});

describe('video settings', () => {
  it('an edit carries only what was sent: no defaults for the rest', () => {
    expect(videoSettingsPatchSchema.parse({ celebration: 'dance' })).toEqual({ celebration: 'dance' });
    expect(videoSettingsPatchSchema.parse({ musicVolume: 0.3 })).toEqual({ musicVolume: 0.3 });
  });

  it('full settings saved before newer options existed still load, with their defaults', () => {
    const { look: _l, heroNumber: _h, celebration: _c, soundEffects: _e, soundVolume: _v, ...old } = defaultVideoSettings('en');
    expect(videoSettingsSchema.parse(old)).toMatchObject({ look: 'matchday', heroNumber: null, celebration: 'auto', soundEffects: true, soundVolume: 1 });
  });
});

describe('AI video clips', () => {
  it('picks the shortest clip length that covers the scene, or the longest', () => {
    expect([1000, 3000, 4000, 4020, 4500, 8000, 9000, 12000, 20000].map(clipSecondsFor)).toEqual([4, 4, 4, 4, 8, 8, 12, 12, 12]);
  });

  it('draws the AI VIDEO badge where the SIMULATION badge goes, in the video’s language', () => {
    expect(aiBadgeSvg(1080, 1920, 'en')).toContain('>AI VIDEO</text>');
    expect(aiBadgeSvg(1080, 1920, 'am')).toMatch(/[\u1200-\u137F]/);
    // Same place as the animations' badge: the frame's bottom-left, raised by badgeBottom.
    expect(aiBadgeSvg(1080, 1920, 'en', 86)).toContain('translate(0 754.0) scale(1.08000)');
  });
});

