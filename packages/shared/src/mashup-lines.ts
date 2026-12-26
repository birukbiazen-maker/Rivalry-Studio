import type { VideoLanguage } from './languages';
import type { CommentaryStyle, MomentCategory } from './mashup';
import { TONGUES } from './tongues';

/**
 * What the commentators say when no AI writes for them. Like the ready-made captions, a
 * line claims nothing about what happened: the ones that do belong to a kind of moment, and
 * are said only over a moment somebody (an AI that watched it, or the creator) has labelled.
 * `…` is a pause, `*word*` is leaned on.
 */

export interface StyleLines {
  opening: string[];
  any: string[];
  ending: string[];
}
export const STYLE_LINES: Record<VideoLanguage, Record<CommentaryStyle, StyleLines>> = {
  en: {
    deadpan: {
      opening: ['Good evening. This is football… apparently.', 'Let us study this calmly.'],
      any: ['As we say in the business… no.', 'A bold decision. Not a good one.', 'The plan was different. I hope.', 'Nothing to worry about… except everything.', 'I have watched this twice. It does not improve.', 'Interesting.', 'Let the record show… this.'],
      ending: ['That concludes the evidence.', 'Thank you. I need a quiet room.'],
    },
    hype: {
      opening: ['Hold on to your *chairs*, everybody!', 'Are you ready? You are *not* ready!'],
      any: ['Oh no. Oh no no *no*!', 'Look at this! *Look* at this!', 'You cannot teach that! Please, do *not* teach that!', 'I cannot believe it! *Nobody* can believe it!', 'Somebody call somebody!', 'What are we *watching*?', 'My heart! My poor *heart*!'],
      ending: ['Unbelievable! Absolutely *unbelievable*!', 'I have lost my voice… and my patience!'],
    },
    sarcastic: {
      opening: ['Oh good… the experts are at work.', 'Sit down. You will want to see this.'],
      any: ['Wonderful. Just *wonderful*.', 'Very nice. Which team was that for?', 'Yes… that was the plan. Surely.', 'Somebody practised this. Imagine.', 'Brilliant. Frame it.', 'No no, please, continue.', 'And we paid for the internet to see this.'],
      ending: ['And they will do it again next week.', 'Don’t clap. It only encourages them.'],
    },
    elder: {
      opening: ['Come closer… let me tell you a story.', 'In my day, the ball was made of *socks*.'],
      any: ['I have seen many things… this is one of them.', 'We used to walk two hours for this.', 'Patience, my child. It gets worse.', 'The ball is round… but not everybody was told.', 'At this point, even the goats went home.', 'My tea went cold watching this.', 'Write this down… as a warning.'],
      ending: ['And that is why I listen to the radio.', 'Remember this… and do the opposite.'],
    },
  },
  am: {
    deadpan: {
      opening: ['እንደምን አመሻችሁ። ይህ እግር ኳስ ነው… ይመስላል።', 'በእርጋታ እንመርምረው።'],
      any: ['በሙያው ቋንቋ… አይሆንም።', 'ደፋር ውሳኔ። ጥሩ ግን አይደለም።', 'ዕቅዱ ሌላ ነበር። ተስፋ አደርጋለሁ።', 'ምንም አያሳስብም… ከሁሉም ነገር በቀር።', 'ሁለት ጊዜ አየሁት። አይሻሻልም።', 'ደስ ይላል። ይመስለኛል።', 'በመዝገብ ይያዝ… ይህ።'],
      ending: ['ማስረጃው እዚህ ያበቃል።', 'አመሰግናለሁ። ጸጥ ያለ ክፍል እፈልጋለሁ።'],
    },
    hype: {
      opening: ['ሁላችሁም ወንበራችሁን *ያዙ*!', 'ዝግጁ ናችሁ? *አይደላችሁም*!'],
      any: ['ኧረ አይሆንም! *አይሆንም*!', 'ይህን ተመልከቱ! *ተመልከቱ*!', 'ይህ በትምህርት አይገኝም! እባካችሁ *አታስተምሩት*!', 'ማመን አልቻልኩም! *ማንም* አይችልም!', 'ኧረ ሰው ጥሩ! ሰው ጥሩ!', 'ምንድን ነው *የምናየው*?', 'ልቤ! ወይኔ *ልቤ*!'],
      ending: ['የማይታመን! ፈጽሞ *የማይታመን*!', 'ድምፄም… ትዕግስቴም አለቀ!'],
    },
    sarcastic: {
      opening: ['እሰይ… ሊቃውንቱ ሥራ ላይ ናቸው።', 'ቁጭ በሉ። ይህን ማየት አለባችሁ።'],
      any: ['ድንቅ ነው። በጣም *ድንቅ*።', 'ጎበዝ። ለየትኛው ቡድን ነበር?', 'አዎ… ዕቅዱ ይህ ነበር። በእርግጥ።', 'ይህ ልምምድ ተደርጎበታል። አስቡት።', 'ግሩም ነው። በፍሬም ይሰቀል።', 'አይ አይ፣ እባካችሁ ቀጥሉ።', 'ይህን ለማየት ኢንተርኔት ከፍለናል።'],
      ending: ['በሚቀጥለው ሳምንትም ይደግሙታል።', 'አታጨብጭቡ። ያበረታታቸዋል።'],
    },
    elder: {
      opening: ['ቀረብ በሉ… አንድ ታሪክ ልንገራችሁ።', 'በእኛ ጊዜ ኳሱ *የካልሲ* ነበር።'],
      any: ['ብዙ ነገር አይቻለሁ… ይህም አንዱ ነው።', 'ለዚህ ሁለት ሰዓት በእግር እንሄድ ነበር።', 'ትዕግስት ልጆቼ። ገና ይብሳል።', 'ኳስ ክብ ናት… ለሁሉም ግን አልተነገረም።', 'በዚህ ሰዓት ፍየሎቹም ወደ ቤት ሄዱ።', 'ይህን ሳይ ሻዬ ቀዘቀዘ።', 'ይህን ጻፉት… ለማስጠንቀቂያ።'],
      ending: ['ለዚህ ነው ሬዲዮ የምሰማው።', 'ይህን አስታውሱ… ተቃራኒውን አድርጉ።'],
    },
  },
  om: TONGUES.om.styles,
  ar: TONGUES.ar.styles,
  fr: TONGUES.fr.styles,
  es: TONGUES.es.styles,
};

export const CATEGORY_SAY: Record<VideoLanguage, Partial<Record<MomentCategory, string[]>>> = {
  en: {
    goal: ['And it goes *in*! Somebody write that down.', 'A goal! They remembered how it works.'],
    miss: ['So close… to the car park.', 'The goal was right there. It has been there all day.'],
    penalty: ['One kick… and a very dry mouth.', 'No excuses now. Many excuses later.'],
    save: ['The goalkeeper says no. *No*.', 'Those are good hands. Hire those hands.'],
    mistake: ['And here… is the mistake. Take your time, enjoy it.', 'Everybody saw it. Nobody will admit it.'],
    foul: ['That was not the ball. That was a *person*.', 'He only wanted to say hello… with both feet.'],
    tackle: ['Ball, grass, everything. A full harvest.', 'Clean. Mostly.'],
    skill: ['Excuse me? Do that *again*.', 'Somebody should check that ball for magnets.'],
    celebration: ['They are celebrating… let us not ask why.', 'Look how happy they are. It won’t last.'],
    player_reaction: ['Read the face. It is all written there.', 'That is a face that wants to go home.'],
    coach_reaction: ['The coach is thinking… about another job.', 'That is the look of a long meeting tomorrow.'],
    fan_reaction: ['And here we are. *All* of us.', 'Somebody hug these people.'],
    referee: ['The referee has seen something. We may never know what.', 'He is sure. That is the worrying part.'],
    funny_movement: ['I do not know what that is. But I *respect* it.', 'Is that a new dance? Teach me.'],
    unexpected: ['I am sorry… *what* was that?', 'Nobody move. I need a moment.'],
  },
  am: {
    goal: ['*ገባ*! እባካችሁ ይመዝገብ።', 'ጎል! እንዴት እንደሚገባ አስታወሱ።'],
    miss: ['ትንሽ ቀረው… ወደ መኪና ማቆሚያው።', 'ጎሉ እዚያው ነበር። ቀኑን ሙሉ እዚያው ነበር።'],
    penalty: ['አንድ ምት… አፍም ደርቋል።', 'አሁን ምክንያት የለም። በኋላ ግን ብዙ ምክንያት።'],
    save: ['በረኛው አይሆንም አለ። *አይሆንም*።', 'እነዚያ እጆች ጥሩ ናቸው። ይቀጠሩ።'],
    mistake: ['ስህተቱ ይኸውና… ተረጋግታችሁ ተመልከቱት።', 'ሁሉም አይቶታል። ማንም ግን አይቀበለውም።'],
    foul: ['ያ ኳሱ አልነበረም። *ሰው* ነበር።', 'ሰላም ሊል ነው እኮ… በሁለት እግሩ።'],
    tackle: ['ኳሱንም፣ ሣሩንም፣ ሁሉንም። ሙሉ አዝመራ።', 'ንጹህ ነው። በአብዛኛው።'],
    skill: ['ይቅርታ? እስኪ *ይደገም*።', 'ኳሱ ውስጥ ማግኔት አለ እንዴ? ይፈተሽ።'],
    celebration: ['እየጨፈሩ ነው… ለምን ብለን አንጠይቅ።', 'ደስታቸውን ተመልከቱ። አይቆይም።'],
    player_reaction: ['ፊቱን አንብቡት። ሁሉም ተጽፏል።', 'ይህ ወደ ቤት መሄድ የሚፈልግ ፊት ነው።'],
    coach_reaction: ['አሰልጣኙ እያሰቡ ነው… ስለ ሌላ ሥራ።', 'ነገ ረጅም ስብሰባ አለ።'],
    fan_reaction: ['እኛም እዚህ ነን። *ሁላችንም*።', 'እነዚህን ሰዎች አንድ ሰው ይቀፋቸው።'],
    referee: ['ዳኛው አንድ ነገር አይተዋል። ምን እንደሆነ ላናውቅ እንችላለን።', 'እርግጠኛ ናቸው። የሚያሳስበውም ይህ ነው።'],
    funny_movement: ['ምን እንደሆነ አላውቅም። ግን *አከብረዋለሁ*።', 'አዲስ ጭፈራ ነው? አስተምሩኝ።'],
    unexpected: ['ይቅርታ… ያ *ምን* ነበር?', 'ማንም እንዳይንቀሳቀስ። ትንሽ ጊዜ ስጡኝ።'],
  },
  om: TONGUES.om.say,
  ar: TONGUES.ar.say,
  fr: TONGUES.fr.say,
  es: TONGUES.es.say,
};

/** A roast and its answer. About the football only. */
export const ROASTS: Record<VideoLanguage, [roast: string, answer: string][]> = {
  en: [
    ['Your team needs a map. The goal is *that* way.', 'And yours needs a mirror. Start there.'],
    ['I have seen traffic cones move faster.', 'At least a cone stays in position. Look at *yours*.'],
    ['Do they train together… or just meet on the bus?', 'We train. You take selfies.'],
    ['That was brave. Not good. *Brave*.', 'Brave is wearing your shirt in public.'],
    ['Even the ball has left you.', 'Yours… it never met.'],
    ['Is this the warm-up?', 'You would know. You never got past yours.'],
  ],
  am: [
    ['ቡድናችሁ ካርታ ያስፈልገዋል። ጎሉ *በዚያ* ነው።', 'የእናንተ ደግሞ መስታወት ያስፈልገዋል። ከዚያ ጀምሩ።'],
    ['የመንገድ ምልክት እንኳ ከዚህ ይፈጥናል።', 'ምልክቱ ቢያንስ ቦታውን ይጠብቃል። *የእናንተን* ተመልከቱ።'],
    ['አብረው ይለማመዳሉ… ወይስ አውቶቡስ ላይ ነው የሚገናኙት?', 'እኛ እንለማመዳለን። እናንተ ሰልፊ ትነሳላችሁ።'],
    ['ይህ ድፍረት ነው። ጥሩ አይደለም። *ድፍረት*።', 'ድፍረት ማለት የእናንተን ማሊያ ለብሶ መውጣት ነው።'],
    ['ኳሷ እንኳ ትታችሁ ሄደች።', 'ከእናንተ ዘንድ ግን… መጥታ አታውቅም።'],
    ['ይህ ማሟሟቂያ ነው?', 'እናንተ ታውቃላችሁ። ከማሟሟቂያ አልፋችሁ አታውቁም።'],
  ],
  om: TONGUES.om.roasts,
  ar: TONGUES.ar.roasts,
  fr: TONGUES.fr.roasts,
  es: TONGUES.es.roasts,
};
export const VERDICTS: Record<VideoLanguage, string[]> = {
  en: ['The court has decided… *both* of you, sit down.', 'The verdict… nobody deserves to win this.', 'The verdict… the fans suffered the most.'],
  am: ['ፍርድ ቤቱ ወስኗል… *ሁለታችሁም* ተቀመጡ።', 'ውሳኔው… ማንም ማሸነፍ አይገባውም።', 'ውሳኔው… ከሁሉም የተጎዳው ደጋፊው ነው።'],
  om: TONGUES.om.verdicts,
  ar: TONGUES.ar.verdicts,
  fr: TONGUES.fr.verdicts,
  es: TONGUES.es.verdicts,
};
