import { type CopilotNote, DONE, ENDINGS, FORMAT_KEYS, MASHUP_MODES, MUSIC_TRACK_KEYS, NOT_DONE, understand } from '@sceneai/shared';
import { describe, expect, it } from 'vitest';
import { LOCALES, pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { noteText } from './copilot-notes';

const KEYS: Partial<Record<CopilotNote['what'], readonly string[]>> = {
  format: FORMAT_KEYS,
  mode: MASHUP_MODES,
  voices: ['none', 'one', 'two'],
  style: ['deadpan', 'hype', 'sarcastic', 'elder'],
  music: MUSIC_TRACK_KEYS,
  captions: ['on', 'off'],
  shape: ['9:16', '1:1', '16:9'],
  ending: ['', 'recording', ...ENDINGS.filter((e) => e !== 'funny' && e !== 'reaction')],
  no_match: ENDINGS.filter((e) => e !== 'funny'),
};

describe.each(LOCALES)('the copilot in %s', (locale) => {
  const all = pick(dict, locale);
  it('has words for everything it can answer', () => {
    for (const what of [...DONE, ...NOT_DONE])
      for (const key of KEYS[what] ?? [''])
        for (const n of [1, 3]) {
          const text = noteText(all, { what, n, ...(key ? { key } : {}) });
          expect(text, `${what} ${key}`).toMatch(/\S/);
          expect(text, `${what} ${key}`).not.toMatch(/undefined|_|\[object/);
        }
  });

  it('understands every example it gives, also without an AI', () => {
    const clips = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    const { whole, clips: some, words, voices } = all.copilot.examples;
    const order = (text: string) => understand(text, { clips, selected: null });
    expect(order(whole)).toMatchObject({ plan: true, choices: { comedy: 3, targetSec: 15 }, edits: [{ do: 'ending', want: 'reaction' }], notes: [] });
    expect(order(some)?.edits).toEqual([{ do: 'replace', clip: 'b' }, { do: 'shorten', clip: 'c' }]);
    expect(order(words)?.edits).toEqual([{ do: 'change', clip: 'a', set: { caption: locale === 'en' ? 'He had one job' : 'አንድ ሥራ ነበረው' } }]);
    expect(order(voices)).toMatchObject({ choices: { voices: 'two' }, settings: { musicTrack: 'none' }, plan: false });
  });
});
