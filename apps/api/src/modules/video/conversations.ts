import { type Language, MAX_LINE_CHARS, type SceneLine, type TalkScene } from '@sceneai/shared';

/**
 * Ready-made conversations for the talking scenes: what an added scene starts with, and
 * what the offline script writer uses. Fiction about two generic fans; the fan's side has
 * the better lines. No scores, results or real people. In Amharic the two address each
 * other without a gender (plural forms), because either may speak in either voice.
 */
export interface Conversation {
  caption: string;
  lines: SceneLine[];
}
const h = (text: string): SceneLine => ({ speaker: 'hero', text });
const v = (text: string): SceneLine => ({ speaker: 'villain', text });

const BANK: Record<TalkScene, Record<Language, Conversation[]>> = {
  buna_watch: {
    en: [
      { caption: 'The spider has seniority.', lines: [v('This year the trophy is ours.'), h('You said that last year. A spider lives in your cabinet!'), v('She is our longest-serving player.')] },
      { caption: 'A plan needs a map.', lines: [v('Today {rival} have a plan.'), h('A plan? Your team needs a map!'), v('Does it show where the goal is?')] },
      { caption: 'Strong coffee. Sure.', lines: [h('Why is your cup shaking?'), v('Not nerves. Strong coffee.'), h('My friend, the match is tomorrow!')] },
      { caption: 'The cup says otherwise.', lines: [v('I am not nervous.'), h('Then why is your cup dancing?')] },
    ],
    am: [
      { caption: 'ነባሯ ተጫዋች!', lines: [v('ዘንድሮ ዋንጫው የኛ ነው።'), h('አምናም ብላችሁ ነበር፤ ካቢኔው ውስጥ ሸረሪት አለች!'), v('እሷ የረጅም ጊዜ ተጫዋቻችን ናት።')] },
      { caption: 'ካርታ ይፈለጋል!', lines: [v('ዛሬ {rival} ዕቅድ አለው።'), h('ዕቅድ ሳይሆን ካርታ ነው የሚያስፈልጋችሁ!'), v('ካርታው ጎሉ የት እንዳለ ያሳያል?')] },
      { caption: 'ጠንካራ ቡና ነው አሉ!', lines: [h('ስኒው ለምን ይንቀጠቀጣል?'), v('ፍርሃት አይደለም፤ ቡናው ጠንካራ ነው።'), h('ወዳጄ፣ ጨዋታው እኮ ነገ ነው!')] },
      { caption: 'ስኒው ግን ይጨፍራል!', lines: [v('እኔ አልፈራሁም።'), h('ታዲያ ስኒው ለምን ይጨፍራል?')] },
    ],
  },
  sofa_scream: {
    en: [
      { caption: 'Total control.', lines: [v('Relax. {rival} are controlling this.'), h('Controlling it? We have the ball!'), v('We gave it to you. On purpose.')] },
      { caption: 'Wrong remote.', lines: [h('Do you want the remote?'), v('What for?'), h('To change the result. Nothing else will!')] },
      { caption: 'Mind the welcome mat.', lines: [v('Our defence is a wall.'), h('A wall with a welcome mat!')] },
      { caption: 'Wrong end of the pitch.', lines: [h('Why are you hiding your eyes?'), v('I am resting them.'), h('Rest them later. We are attacking!')] },
    ],
    am: [
      { caption: 'ሁሉም በዕቅድ ነው!', lines: [v('ይረጋጉ፤ {rival} ጨዋታውን ተቆጣጥሮታል።'), h('ተቆጣጥሮ? ኳሷ እኮ እኛ ጋር ናት!'), v('እኛው ነን የሰጠናችሁ፤ በዕቅድ።')] },
      { caption: 'ሪሞቱ አይረዳም!', lines: [h('ሪሞቱ ያስፈልጋል?'), v('ለምን?'), h('ውጤቱን ለመቀየር፤ ሌላ ነገር አይቀይረውም!')] },
      { caption: 'እንኳን ደህና መጡ!', lines: [v('መከላከያችን ግድግዳ ነው።'), h('በሩ የተከፈተ ግድግዳ!')] },
      { caption: 'ዓይን ይረፍ!', lines: [h('ዓይናችሁን ለምን ሸፈናችሁ?'), v('እያሳረፍኩት ነው።'), h('በኋላ ይረፍ፤ እኛ እያጠቃን ነው!')] },
    ],
  },
  pundit_desk: {
    en: [
      { caption: 'Tactics, explained.', lines: [h("Explain {rival}'s tactics."), v('We pass sideways to confuse them.'), h('It worked. Even your striker is lost!')] },
      { caption: 'Unlucky, apparently.', lines: [v('We were very unlucky.'), h('With what, exactly?'), v('Mostly the football.')] },
      { caption: 'Two goals. Who knew?', lines: [h('So what did {rival} learn?'), v('That the pitch has two goals.'), h('And you defended neither!')] },
      { caption: 'Strange weather.', lines: [v('The wind was against us.'), h('In both halves? Strange wind!')] },
    ],
    am: [
      { caption: 'ታክቲኩ ሲብራራ!', lines: [h('የ{rival} ታክቲክ ምንድን ነው?'), v('ወደ ጎን እያቀበልን ግራ እናጋባቸዋለን።'), h('ተሳክቷል፤ አጥቂያችሁም ግራ ገብቶታል!')] },
      { caption: 'ዕድል የለም አሉ!', lines: [v('ዛሬ ዕድለኞች አልነበርንም።'), h('ምኑ ላይ?'), v('በአብዛኛው እግር ኳሱ ላይ።')] },
      { caption: 'ሁለት ጎል አለ ለካ!', lines: [h('{rival} ዛሬ ምን ተማረ?'), v('ሜዳው ሁለት ጎል እንዳለው።'), h('የትኛውንም አልጠበቃችሁም እኮ!')] },
      { caption: 'የሚገርም ነፋስ!', lines: [v('ነፋሱ ከእኛ ተቃራኒ ነበር።'), h('በሁለቱም አጋማሽ? ይገርማል!')] },
    ],
  },
  minibus_ride: {
    en: [
      { caption: '“Get in, there’s space!”', lines: [h('Your defence is like this minibus.'), v('Strong and reliable?'), h('The door is always open. Get in, there is space!')] },
      { caption: 'Running late.', lines: [v('Driver, are we there yet?'), h('Relax. {rival} never arrive on time either!')] },
      { caption: 'Somebody hold the drum.', lines: [v('Can I sit with the {club} fans?'), h('Of course. Somebody has to hold the drum!')] },
      { caption: 'Two directions.', lines: [v('Where are we going?'), h('Us? Up. You? The other way!')] },
    ],
    am: [
      { caption: 'ግባ ግባ፣ ቦታ አለ!', lines: [h('መከላከያችሁ እንደዚህ ሚኒባስ ነው።'), v('ጠንካራ እና አስተማማኝ?'), h('በሩ ሁሌ ክፍት ነው፤ ግባ ግባ፣ ቦታ አለ!')] },
      { caption: 'ዘገየን!', lines: [v('ሹፌር፣ አልደረስንም?'), h('ይረጋጉ፤ {rival} መቼ በሰዓቱ ደርሶ ያውቃል!')] },
      { caption: 'ከበሮውን ያዙ!', lines: [v('ከ{club} ደጋፊዎች ጋር ልቀመጥ?'), h('ይቻላል፤ ከበሮውን የሚይዝ ሰው እንፈልጋለን!')] },
      { caption: 'ሁለት አቅጣጫ!', lines: [v('ወዴት እየሄድን ነው?'), h('እኛ ወደ ላይ፤ እናንተ ወደ ታች!')] },
    ],
  },
};

/** How many conversations each talking place has. */
export const CONVERSATIONS_EACH = 4;

/** A conversation for a place, with the two clubs' names in it. `pick` chooses which (any whole number); `quick` ones are one claim, one comeback, for a 15-second video. */
export function conversationFor(place: TalkScene, language: Language, clubs: { club: string | null; rival: string | null }, pick = 0, quick = false): Conversation {
  const list = quick ? BANK[place][language].filter((c) => c.lines.length === 2 && !c.lines.some((l) => l.text.includes('{'))) : BANK[place][language];
  const c = list[((pick % list.length) + list.length) % list.length]!;
  const am = language === 'am';
  const named = (t: string) =>
    t
      .replaceAll('{rival}', clubs.rival ?? (am ? 'ተቀናቃኙ' : 'the visitors'))
      .replaceAll('{club}', clubs.club ?? (am ? 'ከተማው' : 'home'))
      .replaceAll("s's", "s'")
      .replace(/(^|[.!?] )the /g, '$1The ');
  return { caption: c.caption, lines: c.lines.map((l) => ({ speaker: l.speaker, text: named(l.text).slice(0, MAX_LINE_CHARS) })) };
}
