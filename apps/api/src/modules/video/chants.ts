import { type Chant, chantMs, chantSchema, type Language } from '@sceneai/shared';

/**
 * Ready-made fan chants: what an added chant starts with, and what the offline script writer
 * uses. Our own words, not any real club's songs. No scores, results or real people; the
 * joke is on the rival club, never on who anyone is. In Amharic nobody is addressed as a man
 * or a woman.
 */
export interface ReadyChant {
  caption: string;
  chant: Chant;
}
const call = (caption: string, leader: string, crowd: string, pace: Chant['pace'] = 'steady'): ReadyChant => ({ caption, chant: { lines: [{ by: 'leader', text: leader }, { by: 'crowd', text: crowd }], pace, times: 1 } });

const BANK: Record<Language, ReadyChant[]> = {
  en: [
    call('Ask the neighbours.', 'Who runs this city?', 'We do! We do!'),
    call('Traffic is terrible.', 'Where is {rival}?', 'Still on the bus!'),
    call('No half measures.', 'How long do we sing?', 'All day long!'),
    call('Louder!', 'Make some noise for', '{club}! {club}!', 'fast'),
    call('Hold on to your coffee.', 'Drummer, are you ready?', 'Shake the stadium!', 'fast'),
  ],
  am: [
    call('ጎረቤት ይመስክር!', 'ማነው የበላይ?', 'እኛ ነን! እኛ ነን!'),
    call('መንገዱ ተጨናንቋል አሉ!', '{rival} የት ነው?', 'አውቶቡስ ላይ ነው!'),
    call('ግማሽ መንገድ የለም!', 'እስከ መቼ?', 'እስከ መጨረሻው!'),
    call('ድምፅ ይጨመር!', 'ድምፅ ለማን?', 'ለ{club}! ለ{club}!', 'fast'),
    call('ስኒውን አጥብቆ መያዝ ነው!', 'ከበሮው ይመታ!', 'ስታዲየሙ ይናወጥ!', 'fast'),
  ],
};

/** How many ready-made chants there are in each language. */
export const CHANTS_EACH = 5;

/**
 * A chant with the two clubs' names in it. `pick` chooses which (any whole number). One whose
 * names are missing or make it too long to shout gives way to the next that works, and so
 * does one longer than `fits` milliseconds, while there is one that isn't.
 */
export function chantFor(language: Language, clubs: { club: string | null; rival: string | null }, pick = 0, fits = Infinity): ReadyChant {
  const list = BANK[language];
  const named = list.map((c, i) => {
    const { caption, chant } = list[(((pick + i) % list.length) + list.length) % list.length]!;
    const lines = chant.lines.map((l) => {
      let text = l.text;
      // A long name is shouted once, not twice.
      if (clubs.club && clubs.club.length > 14) text = text.replace(/^(\S*\{club\}!) \S*\{club\}!$/, '$1');
      return { by: l.by, text: text.replaceAll('{club}', clubs.club ?? '{').replaceAll('{rival}', clubs.rival ?? '{') };
    });
    return { caption, chant: { ...chant, lines } };
  });
  const sayable = named.filter((c) => !c.chant.lines.some((l) => l.text.includes('{')) && chantSchema.safeParse(c.chant).success);
  return sayable.find((c) => chantMs(c.chant) <= fits) ?? [...sayable].sort((a, b) => chantMs(a.chant) - chantMs(b.chant))[0]!;
}
