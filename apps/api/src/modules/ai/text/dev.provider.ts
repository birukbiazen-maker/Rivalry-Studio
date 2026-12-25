import { createHash } from 'node:crypto';
import { type AiIdea, type AiStoryboard, CHANT_SCENES, type ChantScene, chantText, containsEthiopic, type ContentType, type FanScene, type HumorStyle, isTalkScene, type Language, linesText, PITCH_MOMENTS, type PitchMoment, scoresIn, TALK_SCENES, talkMs, type TalkScene, TRANSITION_MS, type VideoFormat } from '@sceneai/shared';
import { chantFor } from '../../video/chants';
import { type Conversation, conversationFor, CONVERSATIONS_EACH } from '../../video/conversations';
import { FAN_SCENE_TEXT, MOMENT_BEATS, momentFromText } from '../../video/moments';
import type { AnsweredPost } from '../../community/post-refs';
import type { PlayedMatch } from '../../football/football.service';
import type { TeasedFriend } from '../../predictions/tease';
import type { StructuredRequest, StructuredResult, TextProvider } from '../types';

/**
 * DEVELOPMENT ONLY. An offline, deterministic comedy engine built from
 * hand-written bilingual templates so the full product can be exercised
 * without AI credentials. It is refused in production (see config/env.ts) and
 * every result it produces is labelled as development output in the UI.
 * Amharic templates were written natively for this project and should still be
 * reviewed by a native-speaking comedy editor before any real launch.
 */

export interface DevClub {
  name: string;
  nameAm: string | null;
  shortName: string;
  nickname: string | null;
  nicknameAm: string | null;
  stadium: string | null;
}

export interface IdeasInput {
  club: DevClub;
  rival: DevClub;
  contentType: ContentType;
  language: Language;
  humorStyle: HumorStyle;
  intensity: 1 | 2 | 3;
  facts: { id: string; text: string }[];
  customNote: string | null;
  count: number;
  variation: number;
}

export interface StoryboardInput {
  idea: string;
  format: VideoFormat;
  durationSec: number;
  language: Language;
  humorStyle: HumorStyle;
  club: DevClub | null;
  rival: DevClub | null;
  facts: { id: string; text: string }[];
  /** The match it is about, if that is over. */
  played: PlayedMatch | null;
  /** The post it answers, if it is a reply. */
  answering: AnsweredPost | null;
  /** The friend it is for, who came last in a prediction league. */
  teased: TeasedFriend | null;
  sceneCount: number;
  variation: number;
}

interface Bit {
  title: string;
  line: string;
  top: string;
  bottom: string;
  visual: string;
  heat: 1 | 2 | 3;
}

const EN: Bit[] = [
  { title: 'The echo chamber', line: "{rival}'s trophy cabinet is so empty, the echo has started its own fan club.", top: "{rival}'s trophy cabinet", bottom: 'Echo: present. Trophies: absent.', visual: 'An empty glass trophy cabinet with a single spider web glowing under a spotlight', heat: 2 },
  { title: 'Taxi defence', line: "{rival}'s defence works like an Addis minibus conductor — every striker hears 'Get in, there's space!'", top: '{rival} defenders when a striker arrives', bottom: '"Get in, plenty of space!"', visual: 'A cartoon minibus with football defenders waving a striker inside', heat: 2 },
  { title: 'Doctor’s orders', line: "Doctor: 'Avoid stress.' {rival} fan: 'So… stop watching {rival}?' Doctor: 'I said what I said.'", top: 'Doctor: avoid stress', bottom: '{rival} fans: every single weekend', visual: 'A doctor holding a clipboard while a nervous fan clutches a scarf', heat: 1 },
  { title: 'Floodlight fans', line: 'When {club} play, even the floodlights lean in for a better view.', top: 'Floodlights when {club} kick off', bottom: 'Leaning in like everybody else', visual: 'Stadium floodlights bending toward a glowing pitch', heat: 1 },
  { title: 'Recalculating', line: "{rival} pass sideways so often their GPS just says 'Recalculating…'", top: '{rival} attack plan', bottom: 'Recalculating… recalculating…', visual: 'A sat-nav screen showing a football going in endless circles', heat: 2 },
  { title: 'We’re back (where?)', line: "{rival} fans after one win: 'We're back!' Back where? Nobody has the address.", top: '{rival} fans after ONE win', bottom: '"WE\'RE BACK" — back where, exactly?', visual: 'Fans celebrating wildly in front of a tiny trophy', heat: 2 },
  { title: 'Wi-Fi versus back line', line: "My Wi-Fi drops less often than {rival}'s back line.", top: 'My Wi-Fi', bottom: "More reliable than {rival}'s back line", visual: 'A Wi-Fi router with full bars standing proudly on a podium', heat: 2 },
  { title: 'History vs excuses', line: '{club} fans write history. {rival} fans write excuses — in three languages, with footnotes.', top: '{club} fans: write history', bottom: '{rival} fans: write excuses (with footnotes)', visual: 'Two writers at desks — one with a golden book, one with a giant stack of excuses', heat: 3 },
  { title: 'Coffee ceremony', line: 'Q: What do {rival} and a coffee ceremony have in common? A: Both go cold by the third round.', top: '{rival} in the first half', bottom: 'Cold by the third round, like old buna', visual: 'A jebena coffee pot beside a cooling cup with a football-shaped steam cloud', heat: 2 },
  { title: 'Rain delay', line: 'Weather report: heavy rain expected, except over {club}’s stadium — even the clouds stop to watch.', top: 'Clouds over {club} matchday', bottom: 'Pausing the rain to watch', visual: 'Storm clouds parting above a sunny football stadium', heat: 1 },
  { title: 'Penalty plan', line: "{rival}'s penalty strategy: close eyes, think of home, hope the ball has a better plan.", top: '{rival} taking penalties', bottom: 'Close eyes. Pray. Hope.', visual: 'A nervous penalty taker with eyes shut while the ball sprouts tiny wings', heat: 2 },
  { title: 'Museum piece', line: "{rival}'s last title is now in a museum. Tour guides call it 'the ancient era'.", top: "{rival}'s last title", bottom: 'Now carbon-dated by historians', visual: 'A museum display case with an old trophy and an archaeologist brushing it', heat: 3 },
];

const AM: Bit[] = [
  { title: 'ባዶው ካቢኔ', line: 'የ{rival} የዋንጫ ካቢኔ ውስጥ ሸረሪት ቤት ሠርቶ ኪራይ መሰብሰብ ጀምሯል።', top: 'የ{rival} የዋንጫ ካቢኔ', bottom: 'ሸረሪቷ ብቻ ናት የምትኖርበት', visual: 'An empty glass trophy cabinet with a spider web under a spotlight', heat: 2 },
  { title: 'ወያላው መከላከያ', line: 'የ{rival} መከላከያ እንደ ሚኒባስ ወያላ ነው፤ ማንም አጥቂ ቢመጣ "ግባ ግባ፣ ቦታ አለ!" ይላል።', top: 'አጥቂ ሲመጣ የ{rival} ተከላካዮች', bottom: '"ግባ ግባ፣ ቦታ አለ!"', visual: 'A cartoon blue-and-white minibus with defenders waving a striker inside', heat: 2 },
  { title: 'ሦስተኛው ዙር', line: 'ጥያቄ፦ የ{rival} ጨዋታና የቡና ሥነ ሥርዓት ምን ያመሳስላቸዋል? መልስ፦ ሁለቱም በሦስተኛው ዙር ይቀዘቅዛሉ።', top: '{rival} በመጀመሪያው አጋማሽ', bottom: 'በሦስተኛው ዙር እንደ ቡና ይቀዘቅዛል', visual: 'A jebena coffee pot beside a cooling cup with football-shaped steam', heat: 2 },
  { title: 'ዝናቡም ቆመ', line: '{club} ሲጫወት ዝናቡ እንኳ ለአፍታ ቆሞ ጨዋታውን ያያል።', top: '{club} ሲጫወት ደመናው', bottom: 'ዝናቡን አቁሞ ጨዋታ ያያል', visual: 'Storm clouds parting above a sunny football stadium', heat: 1 },
  { title: 'የዶክተሩ ምክር', line: 'ዶክተሩ፦ "ጭንቀት ቀንስ።" የ{rival} ደጋፊ፦ "እሺ፣ ግን ቅዳሜ ጨዋታ አለን።" ዶክተሩ፦ "እንግዲያው ቀጠሮህን ወደ ሰኞ አዙር።"', top: 'ዶክተሩ፦ ጭንቀት ቀንስ', bottom: 'የ{rival} ደጋፊ፦ ቅዳሜ ጨዋታ አለን', visual: 'A doctor holding a clipboard while a nervous fan clutches a scarf', heat: 1 },
  { title: 'ታሪክና ሰበብ', line: 'እኛ የ{club} ደጋፊዎች ታሪክ እንጽፋለን፤ የ{rival} ደጋፊዎች ደግሞ ሰበብ ይጽፋሉ — በግርጌ ማስታወሻ ጭምር።', top: 'የ{club} ደጋፊዎች፦ ታሪክ ይጽፋሉ', bottom: 'የ{rival} ደጋፊዎች፦ ሰበብ ይጽፋሉ', visual: 'Two writers at desks — one with a golden book, one with a stack of excuses', heat: 3 },
  { title: 'ሰዓቱም አዛጋ', line: '{rival} ኳስ ሲይዝ የስታዲየሙ ሰዓት እንኳ ያዛጋል።', top: '{rival} ኳስ ሲይዝ', bottom: 'ሰዓቱ እንኳ ያዛጋል', visual: 'A stadium clock yawning dramatically above a slow football match', heat: 2 },
  { title: '"ተመልሰናል"', line: 'የ{rival} ደጋፊዎች አንድ ጨዋታ ሲያሸንፉ "ተመልሰናል!" ይላሉ። ወዴት? አድራሻውን ማንም አያውቅም።', top: '{rival} አንድ ጨዋታ ሲያሸንፍ', bottom: '"ተመልሰናል!" ወዴት? ማንም አያውቅም', visual: 'Fans celebrating wildly in front of a tiny trophy', heat: 2 },
  { title: 'ሙዚየም', line: 'የ{rival} የመጨረሻ ዋንጫ አሁን ሙዚየም ገብቷል፤ አስጎብኚዎቹ "የጥንቱ ዘመን" ይሉታል።', top: 'የ{rival} የመጨረሻ ዋንጫ', bottom: 'አሁን የሙዚየም ቅርስ ሆኗል', visual: 'A museum display case with an old trophy and an archaeologist brushing it', heat: 3 },
  { title: 'ዋይፋዩ ይሻላል', line: 'የቤቴ ዋይፋይ ከ{rival} የኋላ መስመር የበለጠ ይረጋጋል።', top: 'የቤቴ ዋይፋይ', bottom: 'ከ{rival} የኋላ መስመር ይሻላል', visual: 'A Wi-Fi router with full bars standing on a podium', heat: 2 },
];

const STYLE_TAG: Record<HumorStyle, { en: string; am: string }> = {
  funny: { en: '', am: '' },
  sarcastic: { en: 'Oh sure, ', am: 'አዎ፣ በጣም ' },
  savage_friendly: { en: '', am: '' },
  dramatic: { en: 'BREAKING NEWS: ', am: 'ሰበር ዜና፦ ' },
  absurd: { en: 'In a parallel universe, ', am: 'በሌላ ዓለም ' },
  clever: { en: '', am: '' },
  meme: { en: 'Nobody: … ', am: 'ማንም፦ … ' },
};

function seeded(seed: string) {
  let h = createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 4294967296;
  };
}

function pick<T>(rand: () => number, items: T[], n: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]!);
  return out;
}

function nameOf(c: DevClub, lang: Language) {
  return lang === 'am' ? (c.nameAm ?? c.name) : c.name;
}

function fill(t: string, club: DevClub, rival: DevClub, lang: Language) {
  return t.replaceAll('{club}', nameOf(club, lang)).replaceAll('{rival}', nameOf(rival, lang));
}

function shape(contentType: ContentType, bit: Bit, line: string, top: string, bottom: string, club: DevClub, rival: DevClub, lang: Language): string {
  const c = nameOf(club, lang);
  const r = nameOf(rival, lang);
  const am = lang === 'am';
  switch (contentType) {
    case 'club_comparison':
      return am ? `${c}፦ ${top.replace(r, c)} ✓\n${r}፦ ${bottom}` : `${c}: built different.\n${r}: ${bottom}`;
    case 'matchday_poster':
      return am ? `የደርቢ ቀን። ${c} ከ${r}። አንድ ከተማ፣ አንድ አሸናፊ።` : `DERBY DAY. ${c} vs ${r}. One city. One winner. ${bottom}`;
    case 'social_post':
      return `${line}\n\n#${club.shortName}${rival.shortName} #DerbyDay #SceneAi`;
    case 'comedy_concept':
      return am
        ? `ትዕይንት፦ የ${r} ደጋፊ ${bit.title}ን ለማስረዳት ይሞክራል። ${line} መጨረሻ ላይ የ${c} ደጋፊ ዝም ብሎ ፈገግ ይላል።`
        : `Sketch: a ${r} fan tries to explain "${bit.title}" to a neutral. ${line} Final beat: a ${c} fan just smiles and sips buna.`;
    case 'quote':
      return am ? `"${line}" — ሁሉንም ያየ የ${c} ደጋፊ` : `"${line}" — a ${c} fan who has seen it all`;
    case 'caption':
    case 'banter':
    case 'rivalry_joke':
    case 'reaction':
    case 'meme':
    default:
      return line;
  }
}

function buildIdeas(input: IdeasInput): { ideas: AiIdea[] } {
  const rand = seeded(JSON.stringify([input.club.name, input.rival.name, input.contentType, input.language, input.humorStyle, input.intensity, input.variation, input.customNote]));
  const bank = (input.language === 'am' ? AM : EN).filter((b) => b.heat <= input.intensity + 1);
  const bits = pick(rand, bank.length >= input.count ? bank : input.language === 'am' ? AM : EN, input.count);
  const tag = STYLE_TAG[input.humorStyle][input.language];
  const fact = input.facts[0];
  return {
    ideas: bits.map((bit, i) => {
      const line = fill(bit.line, input.club, input.rival, input.language);
      const top = fill(bit.top, input.club, input.rival, input.language);
      const bottom = fill(bit.bottom, input.club, input.rival, input.language);
      let text = shape(input.contentType, bit, `${i === 0 && tag ? tag : ''}${line}`, top, bottom, input.club, input.rival, input.language);
      const factRefs: string[] = [];
      if (fact && i === 0) {
        text = `${input.language === 'am' ? 'ከጨዋታው በፊት' : 'Ahead of'} ${fact.text}: ${text}`;
        factRefs.push(fact.id);
      }
      return { title: bit.title, text: text.slice(0, 600), memeTop: top.slice(0, 90), memeBottom: bottom.slice(0, 90), visualConcept: bit.visual, factRefs };
    }),
  };
}

const SCENE_BEATS: Record<'en' | 'am', { narration: string; caption: string; visual: string }[]> = {
  en: [
    { narration: 'It is derby week, and the whole city is holding its breath.', caption: 'DERBY WEEK', visual: 'Wide shot of a city skyline at dusk with stadium floodlights glowing' },
    { narration: '{rival} fans arrive with a plan. A very, very confident plan.', caption: 'THE PLAN™', visual: 'Cartoon fans in {rivalColors} scarves unrolling an enormous plan on a café table' },
    { narration: 'Meanwhile, {club} fans are calm. Suspiciously calm. Sipping buna.', caption: 'SUSPICIOUSLY CALM', visual: 'Relaxed fans in {clubColors} shirts sipping coffee from small cups, smiling' },
    { narration: 'Kick-off. {rival} pass sideways. Then sideways again. The GPS says recalculating.', caption: 'RECALCULATING…', visual: 'Football players passing sideways while a giant GPS screen hovers above the pitch' },
    { narration: 'Their defence opens like a minibus door: get in, there is space!', caption: '"GET IN, THERE\'S SPACE!"', visual: 'A cartoon minibus on a football pitch with defenders waving attackers inside' },
    { narration: 'The floodlights lean in. Even the rain stops to watch.', caption: 'EVEN THE RAIN STOPPED', visual: 'Storm clouds parting above a glowing stadium, floodlights bending toward the pitch' },
    { narration: 'Final whistle. {rival} fans immediately begin writing excuses. With footnotes.', caption: 'EXCUSES, VOL. 7', visual: 'A fan at a desk buried under paper scrolls labelled excuses' },
    { narration: 'And somewhere, a spider moves back into the {rival} trophy cabinet.', caption: 'HOME SWEET HOME', visual: 'A tiny spider carrying a suitcase into an empty glass trophy cabinet' },
    { narration: 'Moral of the story: bragging rights last forever. Or at least until Sunday.', caption: 'UNTIL SUNDAY', visual: 'Two rival fans laughing together under a sunset, scarves swapped' },
    { narration: 'Tag a {rival} fan. Gently. They have had a long week.', caption: 'TAG A RIVAL', visual: 'Bold poster composition with a giant phone and a tag icon over a football' },
  ],
  am: [
    { narration: 'የደርቢ ሳምንት ደረሰ፤ ከተማው በሙሉ ትንፋሹን ይዟል።', caption: 'የደርቢ ሳምንት', visual: 'Wide shot of a city skyline at dusk with stadium floodlights glowing' },
    { narration: 'የ{rival} ደጋፊዎች ዕቅድ ይዘው መጡ። በጣም በጣም እርግጠኛ የሆነ ዕቅድ።', caption: 'ታላቁ ዕቅድ', visual: 'Cartoon fans in {rivalColors} scarves unrolling an enormous plan on a café table' },
    { narration: 'የ{club} ደጋፊዎች ግን ተረጋግተዋል። ቡናቸውን እየጠጡ ፈገግ ይላሉ።', caption: 'ተረጋግተናል', visual: 'Relaxed fans in {clubColors} shirts sipping coffee from small cups, smiling' },
    { narration: 'ጨዋታው ተጀመረ። {rival} ኳሷን ወደ ጎን፣ እንደገና ወደ ጎን… ጂፒኤሱ እንኳ ግራ ገባው።', caption: 'መንገድ እየፈለገ ነው…', visual: 'Football players passing sideways while a giant GPS screen hovers above the pitch' },
    { narration: 'መከላከያቸው እንደ ሚኒባስ በር ተከፈተ፦ ግባ ግባ፣ ቦታ አለ!', caption: '"ግባ ግባ፣ ቦታ አለ!"', visual: 'A cartoon minibus on a football pitch with defenders waving attackers inside' },
    { narration: 'የስታዲየሙ መብራቶች ጎንበስ አሉ፤ ዝናቡ እንኳ ቆሞ ያያል።', caption: 'ዝናቡም ቆመ', visual: 'Storm clouds parting above a glowing stadium, floodlights bending toward the pitch' },
    { narration: 'የመጨረሻው ፊሽካ። የ{rival} ደጋፊዎች ወዲያው ሰበብ መጻፍ ጀመሩ።', caption: 'የሰበብ መጽሐፍ', visual: 'A fan at a desk buried under paper scrolls labelled excuses' },
    { narration: 'ሸረሪቷም ወደ {rival} የዋንጫ ካቢኔ ተመለሰች።', caption: 'ቤቴ ቤቴ', visual: 'A tiny spider carrying a suitcase into an empty glass trophy cabinet' },
    { narration: 'የታሪኩ ትምህርት፦ የጉራ መብት ለዘላለም ነው። ቢያንስ እስከ እሁድ።', caption: 'እስከ እሁድ', visual: 'Two rival fans laughing together under a sunset, scarves swapped' },
    { narration: 'አንድ የ{rival} ደጋፊ ጓደኛህን ታግ አድርግ። በቀስታ።', caption: 'ታግ አድርግ', visual: 'Bold poster composition with a giant phone and a tag icon over a football' },
  ],
};

const EXCUSES = /^(EXCUSES, VOL|የሰበብ)/;

/** How a video about a finished match opens: the real score, then how our fans take it. */
const AFTER_THE_MATCH: Record<NonNullable<PlayedMatch['outcome']> | 'watched', { en: string; am: string; visual: string }> = {
  won: { en: 'Nobody here is sleeping tonight.', am: 'ዛሬ ማታ እንቅልፍ የለም!', visual: 'Fans in {clubColors} shirts celebrating under stadium floodlights, scarves in the air' },
  lost: { en: 'Calm down. We have an explanation.', am: 'ተረጋጉ፣ ምክንያት አለን።', visual: 'Fans in {clubColors} shirts staring at an empty pitch, one already unrolling a long list of excuses' },
  drawn: { en: 'And both sides are sure they won.', am: 'ሁለቱም ወገኖች ግን አሸናፊው እኛ ነን ይላሉ።', visual: 'Fans of both clubs pointing at the same empty trophy stand under floodlights' },
  watched: { en: 'And the whole café has an opinion.', am: 'ካፌው በሙሉ አስተያየት አለው።', visual: 'A café crowd in front of a television, everybody talking at once' },
};

function finalScore(m: PlayedMatch, lang: Language) {
  const [home, away] = lang === 'am' ? [m.home.nameAm ?? m.home.name, m.away.nameAm ?? m.away.name] : [m.home.name, m.away.name];
  const after = AFTER_THE_MATCH[m.outcome ?? 'watched'];
  return {
    narration: lang === 'am' ? `ጨዋታው አልቋል! ${home} ከ${away}፣ ${m.homeScore} ለ ${m.awayScore}። ${after.am}` : `Full time! ${home} ${m.homeScore}, ${away} ${m.awayScore}. ${after.en}`,
    caption: `${home} ${m.homeScore}–${m.awayScore} ${away}`,
    visual: after.visual,
  };
}

/** How an answer to another fan's post opens: with its title, when that is in the same script and claims no score. */
function comeback(a: AnsweredPost, lang: Language) {
  const title = a.title && containsEthiopic(a.title) === (lang === 'am') && !scoresIn(a.title).length ? a.title : null;
  return {
    narration: lang === 'am' ? (title ? `“${title}” ብለውናል። እሺ፣ መልሳችን ይኸውና!` : 'ስለ እኛ ተናግረዋል። እሺ፣ መልሳችን ይኸውና!') : title ? `They said “${title}”. Cute. Here is our answer.` : 'They had something to say about us. Cute. Here is our answer.',
    caption: lang === 'am' ? 'መልሳችን' : 'OUR ANSWER',
    visual: 'A fan in {clubColors} colours holding up a phone with a giant reply arrow behind them',
  };
}

/** How a video for the friend who came last goes: their points, their worst guess, and a dare. */
function lastPlace(t: TeasedFriend, lang: Language) {
  const am = lang === 'am';
  const pts = (n: number) => (am ? `${n} ነጥብ` : `${n} ${n === 1 ? 'point' : 'points'}`);
  const w = t.worst;
  const [home, away] = w ? (am ? [w.home.nameAm ?? w.home.name, w.away.nameAm ?? w.away.name] : [w.home.name, w.away.name]) : ['', ''];
  return {
    opening: {
      narration: am ? `${t.friend}፣ የግምት ውጤቱ ወጥቷል! በዚህ ሳምንት በ${pts(t.theirPoints)} መጨረሻ ወጥተዋል። ${t.me} ${pts(t.myPoints)} አግኝተዋል።` : `${t.friend}, the results are in. You came last this week, with ${pts(t.theirPoints)}. ${t.me} got ${pts(t.myPoints)}. We need to talk.`,
      caption: am ? `መጨረሻ፦ ${t.friend}` : `LAST PLACE: ${t.friend}`,
      visual: 'A cartoon league table on a café wall, the bottom row glowing red, everybody in the room pointing at it',
    },
    guess: w && {
      narration: am ? `${home} ከ${away} ${w.guess[0]} ለ ${w.guess[1]} ይሆናል ብለው ነበር። ያለቀው ግን ${w.result[0]} ለ ${w.result[1]} ነው። ይህን የነገርዎት የቡና ሲኒ ነው?` : `You said ${home} ${w.guess[0]}, ${away} ${w.guess[1]}. It ended ${w.result[0]}, ${w.result[1]}. Who told you that, the coffee cup?`,
      caption: am ? `ግምት ${w.guess[0]}–${w.guess[1]}፣ ውጤት ${w.result[0]}–${w.result[1]}` : `GUESS ${w.guess[0]}–${w.guess[1]}, REAL ${w.result[0]}–${w.result[1]}`,
      visual: 'A cartoon fan staring deep into a coffee cup like a fortune teller, a football spinning in the steam',
    },
    ending: {
      narration: am ? `${t.friend}፣ በሚቀጥለው ሳምንት አዲስ ዕድል አለ። ይገምቱ፣ ሲኒውን ግን ይተዉት!` : `New week, new matches, ${t.friend}. Guess again. Just leave the coffee cup out of it.`,
      caption: am ? 'እንደገና ይገምቱ!' : 'GUESS AGAIN!',
      visual: 'Two rival fans laughing together in front of an empty scoreboard with two question marks',
    },
  };
}

/** The fans' reaction that suits each moment: a goal sends the street out, a rival blunder sets the room off. */
const REACTION: Record<PitchMoment, FanScene[]> = {
  penalty_miss: ['sofa_scream', 'pundit_desk'],
  screamer: ['buna_watch', 'street_party'],
  tackle: ['terrace_drums', 'pundit_desk'],
  keeper_save: ['terrace_drums', 'sofa_scream'],
  open_goal_miss: ['sofa_scream', 'pundit_desk'],
  var_offside: ['pundit_desk', 'buna_watch'],
  corner_header: ['street_party', 'terrace_drums'],
  own_goal: ['pundit_desk', 'buna_watch'],
  nutmeg: ['terrace_drums', 'minibus_ride'],
  red_card: ['pundit_desk', 'sofa_scream'],
  late_winner: ['street_party', 'minibus_ride'],
};

/** The places a conversation can happen in after each moment: the reaction above, where two people talk; else the studio. */
const TALK_REACTION = (moment: PitchMoment): TalkScene[] => {
  const places = REACTION[moment].filter(isTalkScene);
  return places.length ? places : ['pundit_desk'];
};

function buildStoryboard(input: StoryboardInput): AiStoryboard {
  const lang = input.language;
  const club = input.club ?? { name: lang === 'am' ? 'የኛ ቡድን' : 'Our club', nameAm: 'የኛ ቡድን', shortName: 'US', nickname: null, nicknameAm: null, stadium: null };
  const rival = input.rival ?? { name: lang === 'am' ? 'ተቀናቃኙ' : 'The Rivals', nameAm: 'ተቀናቃኙ', shortName: 'THEM', nickname: null, nicknameAm: null, stadium: null };
  // After the match the first scene is its score, and only a winner may laugh at the rival's excuses.
  const tease = input.teased && lastPlace(input.teased, lang);
  const beats = tease ? [tease.opening, ...SCENE_BEATS[lang].slice(1, -1), tease.ending] : input.played ? [finalScore(input.played, lang), ...SCENE_BEATS[lang].slice(1).filter((b) => !b.caption.match(EXCUSES) || input.played!.outcome === 'won')] : input.answering ? [comeback(input.answering, lang), ...SCENE_BEATS[lang].slice(1)] : SCENE_BEATS[lang];
  const rand = seeded(`${input.idea}|${input.variation}|${input.format}`);
  const middle = pick(rand, beats.slice(1, -1), Math.max(0, input.sceneCount - 2)).sort((a, b) => beats.indexOf(a) - beats.indexOf(b));
  const chosen = [beats[0]!, ...middle, beats[beats.length - 1]!].slice(0, input.sceneCount);
  const per = Math.round((input.durationSec / chosen.length) * 10) / 10;
  const motions = ['zoom_in', 'pan_left', 'zoom_out', 'pan_right'] as const;
  const transitions = ['fade', 'slide', 'zoom', 'wipe'] as const;
  const sub = (t: string) =>
    fill(t, club, rival, lang).replaceAll('{clubColors}', 'home-colour').replaceAll('{rivalColors}', 'away-colour');
  // Movement first: the middle scene is the pitch moment the idea is about (or one picked for it).
  const moment = momentFromText(input.idea) ?? PITCH_MOMENTS[Math.floor(rand() * PITCH_MOMENTS.length)]!;
  const action = Math.floor(chosen.length / 2);
  const strike = MOMENT_BEATS[moment][1];
  // And the fans' reaction off the pitch in the last scene (4+ scenes; the first stays a picture).
  const fans = chosen.length >= 4 ? REACTION[moment][Math.floor(rand() * 2)]! : null;
  const reactionAt = fans ? chosen.length - 1 : -1;
  const reaction = fans ? FAN_SCENE_TEXT[fans] : null;
  // Two fans talk: the reaction at the end, one more before the action from 45; in a character episode, every scene but the action.
  const last = chosen.length - 1;
  const at = input.format === 'character_episode' ? chosen.map((_, i) => i).filter((i) => i !== action) : input.durationSec >= 45 ? [1, last] : last > action ? [last] : [];
  const ending = pick(rand, TALK_REACTION(moment), 1)[0]!;
  const places = pick(rand, TALK_SCENES.filter((p) => p !== ending), TALK_SCENES.length - 1);
  const start = Math.floor(rand() * CONVERSATIONS_EACH);
  const names = { club: input.club ? nameOf(input.club, lang) : null, rival: input.rival ? nameOf(input.rival, lang) : null };
  // A fan chant video ends in the stand or the street, with a chant (from 45 seconds, another before the action).
  const sung = new Map<number, ReturnType<typeof chantFor> & { place: ChantScene }>();
  if (input.format === 'fan_chant') {
    const most = input.durationSec > 15 ? Infinity : input.durationSec * 1000 - 5300 - TRANSITION_MS;
    const spots = input.durationSec >= 45 ? [last, 1] : [last];
    spots.forEach((i, k) => sung.set(i, { place: CHANT_SCENES[(start + k) % CHANT_SCENES.length]!, ...chantFor(lang, names, start + k, most) }));
    // The other scenes are narrated: a chant and a conversation would crowd each other out of a short video.
    at.length = 0;
  }
  // The friend's worst guess has a scene of its own: the first one free after the opening. Their scenes are told, not talked over.
  const guessAt = tease?.guess ? chosen.findIndex((_, i) => i > 0 && i !== action && !sung.has(i)) : -1;
  if (tease) {
    if (guessAt > 0) chosen[guessAt] = tease.guess!;
    at.splice(0, at.length, ...at.filter((i) => ![0, guessAt, last].includes(i)));
  }
  // The score is the news, and an answer is what it is about: neither may be talked away, whatever the format.
  if ((input.played || input.answering) && at[0] === 0) at.shift();
  const chats = new Map<number, { place: TalkScene } & Conversation>();
  // What each may take: the video, less the action and a few seconds for every narrated scene.
  const room = (input.durationSec * 1000 - 5300 - (chosen.length - 1 - at.length) * 3500) / Math.max(1, at.length);
  at.forEach((i, k) => {
    const place = i === last ? ending : places[k % places.length]!;
    const nth = start + Math.floor(k / places.length);
    const fits = Array.from({ length: CONVERSATIONS_EACH }, (_, n) => conversationFor(place, lang, names, nth + n)).find((c) => talkMs(c.lines) <= room);
    chats.set(i, { place, ...(input.durationSec > 15 && fits ? fits : conversationFor(place, lang, names, nth, true)) });
  });
  return {
    title: tease ? (lang === 'am' ? `${input.teased!.friend}፣ ማውራት አለብን` : `${input.teased!.friend}, we need to talk`) : lang === 'am' ? `${nameOf(club, lang)} ከ${nameOf(rival, lang)}፦ የደርቢ ታሪክ` : `${club.name} vs ${rival.name}: A Derby Tale`,
    logline: input.idea.slice(0, 240),
    scenes: chosen.map((b, i) => {
      const chat = chats.get(i);
      const song = sung.get(i);
      const authored = i === action ? strike : i === reactionAt && !tease ? reaction! : null;
      return {
        narration: song ? chantText(song.chant) : chat ? linesText(chat.lines) : authored ? authored.narration[lang] : sub(b.narration),
        caption: (song ? song.caption : chat ? chat.caption : authored ? authored.caption[lang] : sub(b.caption)).slice(0, 160),
        visualPrompt: song ? FAN_SCENE_TEXT[song.place].visualPrompt : chat ? FAN_SCENE_TEXT[chat.place].visualPrompt : authored ? authored.visualPrompt : `${sub(b.visual)}. Original flat illustration, bold shapes, no real logos or real people.`,
        durationSec: Math.min(15, Math.max(2, per)),
        motion: motions[i % motions.length]!,
        transition: i === 0 ? ('fade' as const) : transitions[i % transitions.length]!,
        pitchMoment: i === action ? moment : null,
        fanScene: song ? song.place : chat ? chat.place : i === reactionAt ? fans : null,
        lines: chat ? chat.lines : null,
        chant: song ? { lines: song.chant.lines, pace: song.chant.pace } : null,
      };
    }),
    factRefs: input.teased ? input.teased.factIds.slice(0, guessAt > 0 ? 2 : 1) : input.played ? [input.played.factId] : [],
  };
}

export class DevTextProvider implements TextProvider {
  readonly info = { name: 'dev-templates', model: 'offline-v1', isDevelopment: true };

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    let data: unknown;
    if (req.task === 'ideas') data = buildIdeas(req.input as IdeasInput);
    else if (req.task === 'storyboard') data = buildStoryboard(req.input as StoryboardInput);
    // Nobody reads anything here: the middle for every script, so no comparison can come out of it.
    else if (req.task === 'judge') data = { why: 'Stand-in judge for development: no AI read this script.', bestLine: '', problems: [], funny: 3, natural: 3, onBrief: 3, story: 3, respectful: true, madeUpFacts: false };
    else data = { verdict: 'allow', categories: [], rationale: 'development moderation: rules layer only' };
    // Same validation path as real providers.
    const parsed = req.schema.parse(data);
    return { data: parsed, info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 } };
  }
}
