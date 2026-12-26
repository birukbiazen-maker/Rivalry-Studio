import type { Language } from './constants';
import type { VideoLanguage } from './languages';
import type { ComedyLevel, MomentCategory, RecordingRole } from './mashup';
import { TONGUES, type Tongue } from './tongues';

/**
 * Ready-made captions for the plan the app makes by itself. They say nothing about what
 * happened beyond what is known: the plain ones fit any footage, the others are used only
 * for a moment somebody (an AI that watched it, or the creator) has labelled.
 * English and Amharic are written here; the other languages in `tongues/`, in the same order.
 */

/** [first clip, second clip], and from which comedy level. */
type Pair = [from: ComedyLevel, first: string, second: string];
type Line = [from: ComedyLevel, text: string];
type Both<T> = Record<Language, T[]>;
type All<T> = Record<VideoLanguage, T>;

/** The same for the other languages, as sharp as their counterparts in English. */
const others = <T>(of: (t: Tongue) => T) => Object.fromEntries(Object.entries(TONGUES).map(([l, t]) => [l, of(t)])) as Record<keyof typeof TONGUES, T>;
const likePairs = (en: Pair[], own: [string, string][]) => own.map(([a, b], i): Pair => [en[i]![0], a, b]);
const likeLines = (en: Line[], own: string[]) => own.map((t, i): Line => [en[i]![0], t]);

const similar: Both<Pair> = {
  en: [
    [1, 'Exhibit A', 'Exhibit B'],
    [1, 'Copy', 'Paste'],
    [1, 'Same energy', 'Told you'],
    [1, 'Once is an accident', 'Twice is a habit'],
    [2, 'Seen this before?', 'You have now'],
    [2, 'Different day', 'Same nonsense'],
    [2, 'The original', 'The remake nobody ordered'],
    [3, 'Homework', 'Copied homework'],
    [3, 'Group project', 'Same grade: zero'],
  ],
  am: [
    [1, 'ማስረጃ አንድ', 'ማስረጃ ሁለት'],
    [1, 'ኮፒ', 'ፔስት'],
    [1, 'አንድ ዓይነት ነገር', 'አላልኩም?'],
    [1, 'አንዴ ስህተት ነው', 'ሁለቴ ልማድ ነው'],
    [2, 'ይህን አይታችሁ ታውቃላችሁ?', 'አሁን አያችሁ'],
    [2, 'ሌላ ቀን', 'ያው ጉድ'],
    [2, 'ዋናው', 'ማንም ያላዘዘው ቅጂ'],
    [3, 'የቤት ሥራ', 'የተኮረጀ የቤት ሥራ'],
    [3, 'የቡድን ሥራ', 'ውጤት፦ ዜሮ'],
  ],
};

export const SIMILAR_PAIRS: All<Pair[]> = { ...similar, ...others((t) => likePairs(similar.en, t.similar)) };

const opposite: Both<Pair> = {
  en: [
    [1, 'Expectation', 'Reality'],
    [1, 'The plan', 'What happened'],
    [1, 'In training', 'On the day'],
    [1, 'How it started', 'How it’s going'],
    [2, 'In the group chat', 'On the pitch'],
    [2, 'What I ordered', 'What arrived'],
    [2, 'Confidence', 'Evidence'],
    [3, 'The trailer', 'The actual film'],
    [3, 'Talking to the mirror', 'Talking to the coach'],
  ],
  am: [
    [1, 'የተጠበቀው', 'የሆነው'],
    [1, 'ዕቅዱ', 'ውጤቱ'],
    [1, 'በልምምድ', 'በጨዋታው ቀን'],
    [1, 'ሲጀመር', 'አሁን ያለበት'],
    [2, 'በግሩፕ ቻት ላይ', 'በሜዳ ላይ'],
    [2, 'ያዘዝኩት', 'የመጣው'],
    [2, 'በራስ መተማመን', 'ማስረጃው'],
    [3, 'ማስታወቂያው', 'ፊልሙ'],
    [3, 'ከመስታወት ጋር ሲወራ', 'ከአሰልጣኙ ጋር ሲወራ'],
  ],
};

export const OPPOSITE_PAIRS: All<Pair[]> = { ...opposite, ...others((t) => likePairs(opposite.en, t.opposite)) };

const chaos: Both<Line> = {
  en: [
    [1, 'Meanwhile…'],
    [1, 'And then…'],
    [1, 'Wait for it'],
    [1, 'Anyway'],
    [1, 'Moving on'],
    [2, 'Nobody asked for this'],
    [2, 'Excuse me?'],
    [2, 'We are not finished'],
    [2, 'Who approved this?'],
    [2, 'Please stay calm'],
    [3, 'Call someone'],
    [3, 'My phone is judging me'],
    [3, 'This is a family show'],
    [3, 'I want a refund'],
  ],
  am: [
    [1, 'በዚህ መሃል…'],
    [1, 'ከዚያማ…'],
    [1, 'ቆይ ይመጣል'],
    [1, 'ለማንኛውም'],
    [1, 'እንቀጥል'],
    [2, 'ማንም አልጠየቀም'],
    [2, 'ይቅርታ፣ ምን?'],
    [2, 'ገና አልጨረስንም'],
    [2, 'ይህን ማን ፈቀደ?'],
    [2, 'እባካችሁ ተረጋጉ'],
    [3, 'ሰው ይጠራ'],
    [3, 'ስልኬም ታዘበኝ'],
    [3, 'ቤተሰብ ያያል እኮ'],
    [3, 'ገንዘቤን መልሱልኝ'],
  ],
};

export const CHAOS_LINES: All<Line[]> = { ...chaos, ...others((t) => likeLines(chaos.en, t.chaos)) };

/** For the last clip of a chaotic video. */
const endings: Both<Line> = {
  en: [
    [1, 'The end'],
    [1, 'No further questions'],
    [2, 'And that was the good part'],
    [3, 'Delete my number'],
  ],
  am: [
    [1, 'ተፈጸመ'],
    [1, 'ሌላ ጥያቄ የለም'],
    [2, 'ጥሩው ክፍል ይሄ ነበር'],
    [3, 'ቁጥሬን አጥፉልኝ'],
  ],
};

export const CHAOS_ENDINGS: All<Line[]> = { ...endings, ...others((t) => likeLines(endings.en, t.endings)) };

/** One moment seen twice, the second time slowly. */
export const AGAIN_LINES: All<[string, string]> = { ...others((t) => t.again), en: ['Watch closely', 'Again, slower'], am: ['በደንብ ተመልከቱ', 'እንደገና፣ በዝግታ'] };

/** For a moment whose label is known. */
type About = Partial<Record<MomentCategory, Line[]>>;
const about: Record<Language, About> = {
  en: {
    goal: [[1, 'Okay, that one was clean'], [2, 'Save this one for the grandchildren']],
    miss: [[1, 'The goal is the big one with the net'], [2, 'The goalkeeper wasn’t even needed'], [3, 'The ball has asked for a transfer']],
    penalty: [[1, 'Twelve yards. No pressure.'], [2, 'My heart is not built for this']],
    save: [[1, 'Not today'], [2, 'The door is closed']],
    mistake: [[1, 'We don’t talk about this'], [2, 'Assist of the season, for them'], [3, 'Even the family looked away']],
    foul: [[1, 'That’s a hug, ref'], [2, 'Just saying hello']],
    tackle: [[1, 'Ball first. Probably.'], [2, 'Excuse me, that’s mine']],
    skill: [[1, 'Do that again'], [2, 'Someone lost their shoes']],
    celebration: [[1, 'Celebrate first, check later'], [2, 'All this for the group chat']],
    player_reaction: [[1, 'That face says everything'], [2, 'Loading a response…']],
    coach_reaction: [[1, 'The coach has seen enough'], [2, 'Someone hide the water bottles']],
    fan_reaction: [[1, 'All of us, really'], [2, 'Paid for the ticket too']],
    referee: [[1, 'The ref saw something. We didn’t.'], [2, 'Different match, apparently']],
    funny_movement: [[1, 'New dance just dropped'], [2, 'No notes. Perfect.']],
    unexpected: [[1, 'Nobody had this on their card'], [2, 'Excuse me, what?']],
  },
  am: {
    goal: [[1, 'እሺ፣ ይሄኛው ንጹህ ነው'], [2, 'ይህን ለልጅ ልጅ እናስቀምጥ']],
    miss: [[1, 'ጎሉ መረብ ያለው ትልቁ ነው'], [2, 'በረኛውም አላስፈለገም'], [3, 'ኳሷ ዝውውር ጠየቀች']],
    penalty: [[1, 'አሥራ አንድ ሜትር። ጫና የለም።'], [2, 'ልቤ ለዚህ አልተሠራም']],
    save: [[1, 'ዛሬ አይሆንም'], [2, 'በሩ ተዘግቷል']],
    mistake: [[1, 'ስለዚህ አናወራም'], [2, 'የዓመቱ ምርጥ ማቀበል፣ ለእነሱ'], [3, 'ቤተሰብም ፊቱን አዞረ']],
    foul: [[1, 'እቅፍ ነው እንጂ ዳኛ'], [2, 'ሰላምታ ነው እኮ']],
    tackle: [[1, 'ኳሱን ነው። ምናልባት።'], [2, 'ይቅርታ፣ የእኔ ነው']],
    skill: [[1, 'እስኪ ይደገም'], [2, 'ጫማ የጠፋበት ሰው አለ']],
    celebration: [[1, 'መጀመሪያ ደስታ፣ ማጣራት በኋላ'], [2, 'ይህ ሁሉ ለግሩፕ ቻቱ ነው']],
    player_reaction: [[1, 'ፊቱ ሁሉንም ይናገራል'], [2, 'መልስ በመፈለግ ላይ…']],
    coach_reaction: [[1, 'አሰልጣኙ በቃኝ ብለዋል'], [2, 'የውኃ ጠርሙሶቹን ደብቁ']],
    fan_reaction: [[1, 'ሁላችንም እንዲሁ ነን'], [2, 'ለዚህ ቲኬት ተከፍሏል']],
    referee: [[1, 'ዳኛው ያዩትን እኛ አላየንም'], [2, 'ሌላ ጨዋታ ላይ ናቸው መሰል']],
    funny_movement: [[1, 'አዲስ ጭፈራ ወጣ'], [2, 'እንከን የለውም']],
    unexpected: [[1, 'ይህን ማንም አልጠበቀም'], [2, 'ይቅርታ፣ ምን?']],
  },
};

export const CATEGORY_LINES: All<About> = {
  ...about,
  ...others((t) => Object.fromEntries(Object.entries(t.about).map(([c, own]) => [c, likeLines(about.en[c as MomentCategory]!, own)])) as About),
};

/** For the creator's own recordings, when nothing they say was written down. */
const recordings: Record<Language, { reaction: Line[] }> = {
  en: { reaction: [[1, 'Me, watching that'], [1, 'My honest reaction'], [2, 'I have seen enough'], [3, 'Therapy starts Monday']] },
  am: { reaction: [[1, 'እኔ ይህን ሳይ'], [1, 'እውነተኛ ስሜቴ'], [2, 'በቃኝ፣ አየሁ'], [3, 'ከሰኞ ጀምሮ ሕክምና']] },
};
export const RECORDING_LINES: All<Partial<Record<RecordingRole, Line[]>>> = { ...recordings, ...others((t) => ({ reaction: likeLines(recordings.en.reaction, t.reaction) })) };
