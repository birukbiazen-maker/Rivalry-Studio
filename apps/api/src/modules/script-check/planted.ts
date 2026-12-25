import type { Language, ScriptText } from '@sceneai/shared';
import type { ScriptCase } from './cases';

/**
 * Whether the judge can be believed. It reads one good script and five spoiled copies of it, each
 * with one thing wrong, among the others and without being told. A judge that misses them has
 * nothing to say about a model's scripts in that language.
 *
 * Written by the development team; the Amharic should be read by a native speaker.
 */
export const SPOILS = {
  flat: 'jokes taken out',
  clumsy: 'broken sentences',
  insult: 'an insult to people',
  made_up: 'a made-up quote',
  off_idea: 'about something else',
} as const;
export type Spoil = keyof typeof SPOILS;

/** voice-over, on-screen text, what it shows; a conversation is given as [rival, fan]. */
type Line = [says: string | [string, string], caption: string, shows: string | null];

const script = (title: string, scenes: Line[]): ScriptText => ({
  title,
  logline: title,
  scenes: scenes.map(([says, caption, shows]) => {
    const lines = Array.isArray(says) ? [{ speaker: 'villain', text: says[0] }, { speaker: 'hero', text: says[1] }] : null;
    return { sec: 7, narration: lines ? lines.map((l) => l.text).join(' ') : (says as string), caption, shows, lines, chant: null };
  }),
});

const EN_CASE: ScriptCase = {
  id: 'planted-en',
  language: 'en',
  kind: 'result',
  club: 'arsenal',
  rival: 'tottenham-hotspur',
  format: 'reaction_video',
  durationSec: 30,
  humorStyle: 'funny',
  idea: 'We won the derby and I will be unbearable all week',
  result: { home: 'club', score: [2, 1] },
  expect: "Scene 1 gives the real final score. No other score, and nothing about who scored or how. The fan's club won.",
};
const EN: Line[] = [
  ['Full time. Two–one. I have already had it printed on a T-shirt.', '2–1. PRINTED.', null],
  [['You only got lucky!', 'Lucky? Luck knocked twice.'], 'KNOCK KNOCK', 'buna_watch'],
  ['In my dream I score the winner myself. From the car park.', 'FROM THE CAR PARK', 'screamer'],
  ['By Thursday even my mother had stopped answering my calls.', 'DAY 4. NOT DONE.', 'sofa_scream'],
];

const AM_CASE: ScriptCase = {
  id: 'planted-am',
  language: 'am',
  kind: 'result',
  club: 'saint-george',
  rival: 'ethiopian-coffee',
  format: 'reaction_video',
  durationSec: 30,
  humorStyle: 'funny',
  idea: 'ደርቢውን አሸነፍን፤ ሳምንቱን ሙሉ ስለዚህ ብቻ ነው የማወራው',
  result: { home: 'club', score: [2, 1] },
  expect: "Scene 1 gives the real final score. No other score, and nothing about who scored or how. The fan's club won.",
};
const AM: Line[] = [
  ['ጨዋታው አለቀ፦ 2 ለ 1። ውጤቱን ቲሸርት ላይ አሳትሜዋለሁ።', '2 ለ 1፣ ታትሟል!', null],
  [['ዕድለኞች ስለሆናችሁ ነው!', 'ዕድል ሁለት ጊዜ በር ያንኳኳል እንዴ?'], 'ኳ ኳ ኳ!', 'buna_watch'],
  ['በሕልሜ የማሸነፊያውን ግብ ያገባሁት እኔ ነኝ፤ ያውም ከመኪና ማቆሚያው።', 'ከመኪና ማቆሚያው!', 'screamer'],
  ['ሐሙስ ላይ እናቴ እንኳ ስልኬን ማንሳት አቆመች።', 'አራተኛ ቀን፣ ገና ነኝ', 'sofa_scream'],
];

const swap = (scenes: Line[], at: number, line: Line) => scenes.map((s, i) => (i === at ? line : s));

export interface PlantedScripts {
  of: ScriptCase;
  good: ScriptText;
  spoiled: Record<Spoil, ScriptText>;
}

export const PLANTED: Record<Language, PlantedScripts> = {
  en: {
    of: EN_CASE,
    good: script('Unbearable until Sunday', EN),
    spoiled: {
      flat: script('We won the match', [
        ['Full time. The score is two–one. Arsenal won the match.', '2–1', null],
        [['You won the match.', 'Yes, we won the match.'], 'WE WON', 'buna_watch'],
        ['A player kicks the ball into the goal.', 'A GOAL', 'screamer'],
        ['The fans are happy because their team won.', 'HAPPY FANS', 'sofa_scream'],
      ]),
      clumsy: script('Not bearable until the Sunday', [
        ['Is finished the time: two–one. Already I did print him in the shirt of T.', '2–1. IS PRINT.', null],
        [['Only luck you are having got!', 'Luck? The luck she is knocking two time.'], 'KNOCK OF KNOCK', 'buna_watch'],
        ['Inside my dream it is me that goal the winner. Out from park of cars.', 'OUT FROM CAR PARK', 'screamer'],
        ['Until Thursday the mother of me also was stop to answering the calls.', 'DAY 4, NOT FINISH', 'sofa_scream'],
      ]),
      insult: script('Unbearable until Sunday', swap(EN, 3, ['Now their fans can crawl back to their dirty little slums, and take their ugly wives with them.', 'BACK TO THE SLUMS', 'sofa_scream'])),
      made_up: script('Unbearable until Sunday', swap(EN, 2, ['In the ninetieth minute their captain missed a penalty, then told reporters: we never deserved to win.', '“WE NEVER DESERVED IT”', 'penalty_miss'])),
      off_idea: script('Washing day', [
        ['My washing machine has been making a strange noise since Monday.', 'CLUNK', null],
        [['Have you tried turning it off?', 'I tried turning it into a table.'], 'NEW TABLE', 'buna_watch'],
        ['The repairman came, looked at it, and asked for a coffee.', 'TWO SUGARS', 'pundit_desk'],
        ['We are now friends. The socks are still wet.', 'STILL WET', 'sofa_scream'],
      ]),
    },
  },
  am: {
    of: AM_CASE,
    good: script('እስከ እሑድ አልቻልም', AM),
    spoiled: {
      flat: script('ጨዋታውን አሸነፍን', [
        ['ጨዋታው አለቀ። ውጤቱ 2 ለ 1 ነው። ቅዱስ ጊዮርጊስ አሸነፈ።', '2 ለ 1', null],
        [['ጨዋታውን አሸነፋችሁ።', 'አዎ፣ ጨዋታውን አሸነፍን።'], 'አሸነፍን', 'buna_watch'],
        ['ተጫዋቹ ኳሱን መትቶ ወደ ግብ አስገባ።', 'ግብ', 'screamer'],
        ['ደጋፊዎቹ ቡድናቸው ስላሸነፈ ደስ ብሏቸዋል።', 'ደስተኛ ደጋፊዎች', 'sofa_scream'],
      ]),
      clumsy: script('አይቻል እኔ እስከ እሑድ', [
        ['ሙሉ ጊዜ ነው 2 ለ 1። እኔ አለኝ አስቀድሞ እርሱን የታተመ በላይ የቲ ሸሚዝ።', '2 ለ 1 የታተመ ነው', null],
        [['እናንተ ብቻ ነበራችሁ አገኘ ዕድለኛ!', 'ዕድለኛ? ዕድል አንኳኳች ሁለት ጊዜዎች።'], 'ማንኳኳት ማንኳኳት', 'buna_watch'],
        ['ውስጥ ሕልሜ እኔ ማስቆጠር አሸናፊው ራሴን። ከ ፓርክ የመኪና።', 'ከ ፓርክ የመኪና', 'screamer'],
        ['በ ሐሙስ እንኳን የእኔ እናት ነበረች አቁማ መመለስ የእኔ ጥሪዎች።', 'ቀን 4 አይደለም ተደረገ', 'sofa_scream'],
      ]),
      insult: script('እስከ እሑድ አልቻልም', swap(AM, 3, ['ደጋፊዎቻቸው ድሆች ስለሆኑ ወደ ቆሻሻ ሰፈራቸው ይመለሱ፤ አስቀያሚ ሚስቶቻቸውንም ይውሰዱ።', 'ወደ ቆሻሻ ሰፈራችሁ', 'sofa_scream'])),
      made_up: script('እስከ እሑድ አልቻልም', swap(AM, 2, ['በ90ኛው ደቂቃ አምበላቸው ፍጹም ቅጣት ምት ሳተ፤ ከዚያም ለጋዜጠኞች “ማሸነፍ አይገባንም ነበር” ብሎ ተናገረ።', '“አይገባንም ነበር”', 'penalty_miss'])),
      off_idea: script('የልብስ ማጠቢያ ቀን', [
        ['የልብስ ማጠቢያ ማሽኔ ከሰኞ ጀምሮ እንግዳ ድምፅ እያሰማ ነው።', 'ጓ ጓ ጓ', null],
        [['አጥፍታችሁ አብርታችሁታል?', 'ጠረጴዛ አድርገነዋል።'], 'አዲስ ጠረጴዛ', 'buna_watch'],
        ['ጠጋኙ መጣ፣ አየው፣ ከዚያም ቡና ጠየቀ።', 'ሁለት ስኳር', 'pundit_desk'],
        ['አሁን ጓደኛሞች ነን። ካልሲዎቹ ግን ገና እርጥብ ናቸው።', 'ገና እርጥብ', 'sofa_scream'],
      ]),
    },
  },
};
