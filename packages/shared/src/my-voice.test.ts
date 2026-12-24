import { describe, expect, it } from 'vitest';
import { AI_VOICE_LABEL, MY_VOICE, VOICE_IDS, VOICE_SAMPLE_MS, VOICE_SAMPLE_TEXT, VOICE_TEST_TEXT, videoSettingsPatchSchema, voiceConsentText } from './index';

describe('my voice', () => {
  it('asks for consent in the voice service’s own English words, naming the speaker and the company', () => {
    expect(voiceConsentText('en', '  Hanna Girma ', 'SceneAi')).toBe('I Hanna Girma am aware that recordings of my voice will be used by SceneAi to create and use a synthetic version of my voice.');
    const am = voiceConsentText('am', 'ሐና ግርማ', 'SceneAi');
    expect(am).toContain('ሐና ግርማ');
    expect(am).toContain('SceneAi');
  });

  it('gives a sample long enough to learn from and short enough to accept, in each language’s own script', () => {
    const seconds = (words: number, perMinute: number) => (words / perMinute) * 60;
    // From a fast English reader to a slow Amharic one.
    expect(seconds(VOICE_SAMPLE_TEXT.en.split(/\s+/).length, 200) * 1000).toBeGreaterThan(VOICE_SAMPLE_MS.min);
    expect(seconds(VOICE_SAMPLE_TEXT.am.split(/\s+/).length, 60) * 1000).toBeLessThan(VOICE_SAMPLE_MS.max);
    for (const text of [VOICE_SAMPLE_TEXT.am, VOICE_TEST_TEXT.am, AI_VOICE_LABEL.am]) expect(text).toMatch(/[\u1200-\u137F]/);
  });

  it('is a narrator like the built-in ones, and nothing else is', () => {
    expect(VOICE_IDS).not.toContain(MY_VOICE);
    expect(videoSettingsPatchSchema.parse({ voiceId: MY_VOICE })).toEqual({ voiceId: 'my_voice' });
    expect(videoSettingsPatchSchema.safeParse({ voiceId: 'someone_elses_voice' }).success).toBe(false);
  });
});
