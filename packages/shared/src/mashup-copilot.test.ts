import { describe, expect, it } from 'vitest';
import { askCopilotSchema, COPILOT_ACTIONS, type CopilotOrder, type CopilotScene, editsOf, orderOf, understand } from './mashup-copilot';

const clips = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => ({ id }));
const scene = (selected: string | null = null): CopilotScene => ({ clips, selected });
const ask = (text: string, selected: string | null = null) => understand(text, scene(selected));
/** Only what an order says, without what it leaves open. */
const said = (o: CopilotOrder | null) => o && Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v)));

describe('a request in words', () => {
  it('understands the brief’s own example', () => {
    expect(said(ask('Create a savage Manchester United roast using these three videos. Make it 40 seconds and finish with the funniest reaction.'))).toEqual({
      plan: true, choices: { comedy: 3, voices: 'one', targetSec: 40 }, edits: [{ do: 'ending', want: 'reaction' }],
    });
  });

  it.each<[string, object]>([
    ['Make this funnier', { edits: [{ do: 'funnier', clip: null }] }],
    ['Find a better ending', { edits: [{ do: 'ending', want: 'funny' }] }],
    ['Make the roast more aggressive', { choices: { comedy: 3 } }],
    ['Shorten it', { edits: [{ do: 'shorten', clip: null }] }],
    ['Regenerate the storyline', { plan: true }],
    ['Replace clip 3', { edits: [{ do: 'replace', clip: 'c3' }] }],
    ['remove clips 2 and 4', { edits: [{ do: 'remove', clip: 'c2' }, { do: 'remove', clip: 'c4' }] }],
    ['Shorten the last clip and make clip 2 slow motion', { edits: [{ do: 'shorten', clip: 'c5' }, { do: 'change', clip: 'c2', set: { effect: 'slowmo' } }] }],
    ['clip 2 should be 4 seconds', { edits: [{ do: 'change', clip: 'c2', set: { seconds: 4 } }] }],
    ['make it 25 seconds', { choices: { targetSec: 25 } }],
    ['Move clip 4 to the start', { edits: [{ do: 'move', clip: 'c4', to: 0 }] }],
    ['move the first clip to the end', { edits: [{ do: 'move', clip: 'c1', to: 4 }] }],
    ['put clip 5 after clip 2', { edits: [{ do: 'move', clip: 'c5', to: 2 }] }],
    ['put clip 1 after clip 3', { edits: [{ do: 'move', clip: 'c1', to: 2 }] }],
    ['Add my reaction after clip 3', { edits: [{ do: 'react', after: 'c3' }] }],
    ['end with my reaction', { edits: [{ do: 'ending', want: 'reaction' }] }],
    ['finish on the coach’s face', { edits: [{ do: 'ending', want: 'coach_reaction' }] }],
    ['start with the goal', { edits: [{ do: 'add', moment: null, want: 'goal', to: 0 }] }],
    ['show the miss again', { edits: [{ do: 'add', moment: null, want: 'miss', to: null }] }],
    ['replay clip 2', { edits: [{ do: 'replay', clip: 'c2' }] }],
    ['No music please', { settings: { musicTrack: 'none' } }],
    ['Turn it into a roast battle', { plan: true, choices: { format: 'battle' } }],
    ['Expectation vs reality, please', { plan: true, choices: { format: 'expectation' } }],
    ['something more chaotic', { plan: true, choices: { mode: 'chaotic', format: null } }],
    ['Two commentators, arguing', { choices: { voices: 'two' } }],
    ['no commentary', { choices: { voices: 'none' } }],
    ['use a sarcastic commentator', { choices: { voices: 'one', style: 'sarcastic' } }],
    ['less savage', { choices: { comedy: 1 } }],
    ['Make it for TikTok', { settings: { aspectRatio: '9:16' } }],
    ['turn off the captions', { settings: { captionsEnabled: false } }],
    ['remove the caption on clip 2', { edits: [{ do: 'change', clip: 'c2', set: { caption: '' } }] }],
    ['Write "Top of the league" on clip 1', { edits: [{ do: 'change', clip: 'c1', set: { caption: 'Top of the league' } }] }],
    ['The commentator says “Call his mother” on clip 3', { edits: [{ do: 'change', clip: 'c3', set: { say: 'Call his mother' } }] }],
    ['not so savage', { choices: { comedy: 1 } }],
    ['undo that', { undo: true }],
    ['render it', { render: true }],
    ['replace clip 9', { edits: [{ do: 'replace', clip: 'none' }] }],
  ])('%s', (text, order) => {
    expect(said(ask(text))).toEqual(order);
  });

  it.each<[string, object]>([
    ['ይህን ይበልጥ አስቂኝ አድርገው', { edits: [{ do: 'funnier', clip: null }] }],
    ['የተሻለ አጨራረስ ፈልግ', { edits: [{ do: 'ending', want: 'funny' }] }],
    ['ቀልዱን ያለ ምሕረት አድርገው', { choices: { comedy: 3 } }],
    // The same words, spelt with the letters that sound alike.
    ['ቀልዱን ያለ ምህረት አድርገው', { choices: { comedy: 3 } }],
    ['ቀለል ያለ ይሁን', { choices: { comedy: 1 } }],
    ['ቁራጭ 3ን ቀይር', { edits: [{ do: 'replace', clip: 'c3' }] }],
    ['ቁራጭ 2ን አስወግድ', { edits: [{ do: 'remove', clip: 'c2' }] }],
    ['የመጨረሻውን ቁራጭ አሳጥር', { edits: [{ do: 'shorten', clip: 'c5' }] }],
    ['ቪዲዮውን አሳጥረው', { edits: [{ do: 'shorten', clip: null }] }],
    ['20 ሰከንድ ይሁን', { choices: { targetSec: 20 } }],
    ['ከቁራጭ 3 በኋላ የእኔን ምላሽ አክል', { edits: [{ do: 'react', after: 'c3' }] }],
    ['በደጋፊዎች ምላሽ ጨርስ', { edits: [{ do: 'ending', want: 'fan_reaction' }] }],
    ['በአሰልጣኙ ምላሽ ጨርስ', { edits: [{ do: 'ending', want: 'coach_reaction' }] }],
    ['ያለ ሙዚቃ', { settings: { musicTrack: 'none' } }],
    ['የቀልድ ፍልሚያ አድርገው', { plan: true, choices: { format: 'battle' } }],
    ['አዲስ ታሪክ ሥራ', { plan: true }],
    ['ሁለት ተንታኞች ይኑሩ', { choices: { voices: 'two' } }],
    ['ለቲክቶክ አድርገው', { settings: { aspectRatio: '9:16' } }],
    ['ቀልብስ', { undo: true }],
    ['ቁራጭ 1 ላይ «የሊጉ መሪ» ብለህ ጻፍ', { edits: [{ do: 'change', clip: 'c1', set: { caption: 'የሊጉ መሪ' } }] }],
  ])('%s', (text, order) => {
    expect(said(ask(text))).toEqual(order);
  });

  it.each<[string, Partial<CopilotOrder>]>([
    ['Put it in French', { language: 'fr' }],
    ['French captions please', { language: 'fr' }],
    ['change the language to Spanish', { language: 'es' }],
    ['Translate it to Arabic', { language: 'ar' }],
    ['Afaan Oromo', { language: 'om' }],
    ['now in Oromo and make it funnier', { language: 'om', edits: [{ do: 'funnier', clip: null }] }],
    ['replace clip 2 and put everything in English', { language: 'en', edits: [{ do: 'replace', clip: 'c2' }] }],
    ['Make a new video in Arabic', { language: 'ar', plan: true }],
    ['ወደ አረብኛ ቀይረው', { language: 'ar' }],
    ['ሁሉንም በፈረንሳይኛ አድርገው', { language: 'fr' }],
    ['ቪዲዮውን በእንግሊዝኛ አድርግ', { language: 'en' }],
    ['en français', { language: 'fr' }],
    ['بالعربية', { language: 'ar' }],
  ])('a language: %s', (text, order) => {
    expect(said(ask(text))).toEqual(order);
  });
  it('people of a country are not a language', () => {
    for (const text of ['show the French fans', 'use the Spanish clip', 'the fans in English shirts']) expect(ask(text)?.language ?? null, text).toBeNull();
  });
  it('understands an Amharic wish with words between the video and what to do', () => {
    expect(said(ask('ቪዲዮ ከእነዚህ ቁራጮች ሥራ'))).toEqual({ plan: true });
  });

  it('leaves alone what it is told to leave alone', () => {
    expect(ask('don’t remove clip 2')).toBeNull();
    expect(ask('ቁራጭ 2ን አታስወግድ')).toBeNull();
    expect(said(ask('don’t touch the music, just make it funnier'))).toEqual({ edits: [{ do: 'funnier', clip: null }] });
  });

  it('takes “make it funnier” for the whole video, also while a clip is open', () => {
    expect(said(ask('make it funnier', 'c2'))).toEqual({ edits: [{ do: 'funnier', clip: null }] });
    expect(said(ask('make this clip funnier', 'c2'))).toEqual({ edits: [{ do: 'funnier', clip: 'c2' }] });
  });

  it('means the clip that is open by “this one”, and asks when it can’t know', () => {
    expect(said(ask('Replace this clip', 'c2'))).toEqual({ edits: [{ do: 'replace', clip: 'c2' }] });
    expect(said(ask('Shorten this scene', 'c4'))).toEqual({ edits: [{ do: 'shorten', clip: 'c4' }] });
    expect(said(ask('Add my reaction here', 'c3'))).toEqual({ edits: [{ do: 'react', after: 'c3' }] });
    expect(said(ask('ይህን ቁራጭ ቀይር', 'c2'))).toEqual({ edits: [{ do: 'replace', clip: 'c2' }] });
    expect(said(ask('make it slow motion'))).toEqual({ notes: [{ what: 'which_clip' }] });
  });

  it('does several things in one go, in both languages', () => {
    expect(said(ask('Make clip 2 shorter, no music, and end with a penalty'))).toEqual({
      settings: { musicTrack: 'none' }, edits: [{ do: 'shorten', clip: 'c2' }, { do: 'ending', want: 'penalty' }],
    });
    expect(said(ask('ቁራጭ 2ን አሳጥር፣ ያለ ሙዚቃ፣ በፍጹም ቅጣት ምት ጨርስ'))).toEqual({
      settings: { musicTrack: 'none' }, edits: [{ do: 'shorten', clip: 'c2' }, { do: 'ending', want: 'penalty' }],
    });
  });

  it('forgets about old clips when everything is made anew', () => {
    expect(said(ask('Start over, replace clip 2 and end with a goal'))).toEqual({ plan: true, edits: [{ do: 'ending', want: 'goal' }] });
  });

  it('admits when it understood nothing', () => {
    for (const text of ['hello', 'What do you think about Arsenal?', 'ሰላም ነው', '???', 'the weather is nice today']) expect(ask(text), text).toBeNull();
  });
});

describe('the buttons', () => {
  it('each give the editor something to do', () => {
    for (const action of COPILOT_ACTIONS) {
      const o = orderOf(action, 'c2', { comedy: 2 }, action === 'language' ? 'fr' : null);
      expect(o.plan || editsOf(o).length, action).toBeTruthy();
    }
  });
  it('take words or a button, not both and not neither', () => {
    expect(askCopilotSchema.safeParse({ text: 'funnier' }).success).toBe(true);
    expect(askCopilotSchema.safeParse({ action: 'react', clipId: 'c1' }).success).toBe(true);
    expect(askCopilotSchema.safeParse({ action: 'language', language: 'om' }).success).toBe(true);
    for (const wrong of [{ action: 'language' }, { action: 'language', language: 'de' }, { action: 'funnier', language: 'fr' }]) expect(askCopilotSchema.safeParse(wrong).success).toBe(false);
    expect(askCopilotSchema.safeParse({ action: 'react', text: 'funnier' }).success).toBe(false);
    expect(askCopilotSchema.safeParse({}).success).toBe(false);
  });
  it('sets the tone before the edits, and the length after them', () => {
    const o = ask('Make it savage, 20 seconds, and replace clip 2')!;
    expect(editsOf(o).map((e) => e.do)).toEqual(['tone', 'replace', 'length']);
  });
});
