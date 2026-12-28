import { describe, expect, it } from 'vitest';
import { freeVoice, MY_VOICE, VOICES } from './constants';
import { sayMs } from './commentary';
import { appLanguage, languageProblem, VIDEO_LANGUAGE_META, VIDEO_LANGUAGES } from './languages';
import { CATEGORY_LINES, CHAOS_LINES } from './mashup-captions';
import { recipeOf } from './mashup-formats';
import { CATEGORY_SAY, STYLE_LINES } from './mashup-lines';
import { allReadyMade, ownFormatIn, readyMade, sameIn } from './mashup-words';
import { defaultVideoSettings, voicedIn } from './video';

describe('the languages of a video', () => {
  it('each have a man’s and a woman’s voice that every plan has', () => {
    for (const l of VIDEO_LANGUAGES)
      for (const gender of ['male', 'female'] as const) expect(VOICES[freeVoice(l, gender)], l).toMatchObject({ language: l, gender, premium: false });
    expect(VIDEO_LANGUAGES.map(appLanguage)).toEqual(['en', 'am', 'en', 'en', 'en', 'en']);
  });

  it('are told apart by a few sentences, and a name or a short caption never fails', () => {
    const text = Object.fromEntries(VIDEO_LANGUAGES.map((l) => [l, Object.values(CATEGORY_SAY[l]).flat().join('\n')]));
    for (const is of VIDEO_LANGUAGES) for (const asked of VIDEO_LANGUAGES) expect(languageProblem(text[is]!, asked) === null, `${is} for ${asked}`).toBe(is === asked);
    for (const t of ['VAR', 'Ronaldo?', 'Déjà vu', 'Mamma mia', '…', '3-1', 'No!']) for (const l of ['en', 'om', 'fr', 'es'] as const) expect(languageProblem(t, l), `${t} ${l}`).toBeNull();
    // A club's name in the middle of an Arabic or Amharic line is fine.
    expect(languageProblem('Arsenal خسر مرة أخرى يا جماعة', 'ar')).toBeNull();
    expect(languageProblem('What a miss, that is not the goal', 'ar')).toBe('not written in Arabic script');
  });

  it('take about as long to say as they are heard to take', () => {
    // The same remarks: none of them twice as long, or half as long, as in English.
    const long = (l: (typeof VIDEO_LANGUAGES)[number]) => Object.values(STYLE_LINES[l]).flatMap((s) => s.any).reduce((n, t) => n + sayMs(t), 0);
    for (const l of VIDEO_LANGUAGES) expect(long(l) / long('en'), l).toBeGreaterThan(0.6);
    for (const l of VIDEO_LANGUAGES) expect(long(l) / long('en'), l).toBeLessThan(1.6);
  });
});

describe('the same joke in another language', () => {
  it('is found by its place, there and back', () => {
    expect(sameIn('Expectation', 'fr')).toBe('L’attente');
    expect(sameIn('Round 2', 'es', 'en')).toBe('Asalto 2');
    expect(sameIn('ቁጥር 3', 'ar', 'am')).toBe('رقم 3');
    expect(sameIn('7', 'om')).toBe('7');
    expect(sameIn('', 'om')).toBe('');
    expect(sameIn('My cousin did this', 'fr')).toBeNull();
    for (const from of VIDEO_LANGUAGES)
      for (const to of VIDEO_LANGUAGES)
        for (const [i, [, line]] of [...CHAOS_LINES[from], ...CATEGORY_LINES[from].miss!].entries()) {
          expect(sameIn(line, to, from), `${line} → ${to}`).toBe([...CHAOS_LINES[to], ...CATEGORY_LINES[to].miss!][i]![1]);
          expect(sameIn(sameIn(line, to, from)!, from, to)).toBe(line);
        }
  });
  it('knows all of them as the app’s own', () => {
    expect(readyMade('Le ballon a demandé son transfert')).toEqual({ level: 3, about: 'miss' });
    expect(allReadyMade([{ caption: 'الخطة', say: '' }, { caption: '', say: CATEGORY_SAY.om.goal![0]! }])).toBe(true);
    expect(allReadyMade([{ caption: 'Mon cousin', say: '' }])).toBe(false);
  });
  it('writes what a creator kept of a ready-made format in the video’s language', () => {
    const own = ownFormatIn({ ...recipeOf('expectation', 'en'), second: 'What my uncle saw' }, 'es');
    expect(own.words).toEqual({ first: ['Expectativa'], second: ['What my uncle saw'], opening: '', ending: '' });
  });
});

describe('the settings of a video that changes its language', () => {
  it('keep the kind of voice, and take a font that has the letters', () => {
    const en = { ...defaultVideoSettings('en'), captionFont: 'archivo_black' };
    expect(voicedIn(en, 'fr')).toEqual({ voiceId: 'commentator_fr', rivalVoiceId: 'auto', captionFont: 'archivo_black' });
    expect(voicedIn({ ...en, voiceId: 'storyteller_en', rivalVoiceId: 'hype_en' }, 'ar')).toEqual({ voiceId: 'storyteller_ar', rivalVoiceId: 'commentator_ar', captionFont: 'dejavu' });
    expect(voicedIn(defaultVideoSettings('am'), 'es')).toEqual({ voiceId: 'commentator_es', rivalVoiceId: 'auto', captionFont: 'anton' });
  });
  it('keep the creator’s own voice where it can speak the language', () => {
    const mine = { ...defaultVideoSettings('en'), voiceId: MY_VOICE };
    expect(voicedIn(mine, 'fr').voiceId).toBe(MY_VOICE);
    expect(voicedIn(mine, 'om').voiceId).toBe('commentator_om');
    expect(VIDEO_LANGUAGE_META.ar.rtl).toBe(true);
  });
});
