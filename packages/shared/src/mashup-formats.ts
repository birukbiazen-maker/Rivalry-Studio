import { z } from 'zod';
import { MUSIC_TRACK_KEYS } from './constants';
import type { VideoLanguage } from './languages';
import { CAPTION_LOOKS, COMMENTARY_STYLES, type MashupMode, MOMENT_CATEGORIES, VOICE_PLANS } from './mashup';
import { TONGUES } from './tongues';

/**
 * Comedy formats. Each is a recipe: which story it tells (its arc), who stands against
 * whom, which moments it looks for, how fast it cuts, what it does to the picture, and what
 * is written and said. Creators change a recipe and keep it as their own; the planner knows
 * recipes only, so an own format does everything a ready-made one does.
 */

/** How the story goes: the order of the video, and what each clip is for. */
export const STORY_ARCS = ['setup_punchline', 'expectation_reality', 'buildup_unexpected', 'comparison', 'escalation', 'roast_battle', 'countdown', 'meanwhile'] as const;
export type StoryArc = (typeof STORY_ARCS)[number];
/** What stands against what: whatever fits best, the first video against the others, or people against the pitch. */
export const FORMAT_SIDES = ['any', 'videos', 'people'] as const;
export type FormatSides = (typeof FORMAT_SIDES)[number];
export const FORMAT_PACES = ['calm', 'brisk', 'frantic'] as const;
export type FormatPace = (typeof FORMAT_PACES)[number];
/** How much is done to the pictures: nothing, only where it counts, or everywhere. */
export const FORMAT_EFFECTS = ['none', 'some', 'lots'] as const;
export type FormatEffects = (typeof FORMAT_EFFECTS)[number];

/** The arcs that write a word on each half of a pair, or a number on each clip. */
export const PAIR_ARCS: readonly StoryArc[] = ['expectation_reality', 'buildup_unexpected', 'comparison', 'roast_battle'];
export const usesFirst = (arc: StoryArc) => PAIR_ARCS.includes(arc) || arc === 'countdown' || arc === 'meanwhile';
export const usesSecond = (arc: StoryArc) => PAIR_ARCS.includes(arc);

const MAX_LABEL = 40;
const label = z.string().trim().max(MAX_LABEL).default('');
export const formatRecipeSchema = z
  .object({
    arc: z.enum(STORY_ARCS),
    sides: z.enum(FORMAT_SIDES),
    pace: z.enum(FORMAT_PACES),
    /** What it looks for first. Empty: whatever is funniest. */
    favours: z.array(z.enum(MOMENT_CATEGORIES)).max(8),
    effects: z.enum(FORMAT_EFFECTS),
    look: z.enum(CAPTION_LOOKS),
    voices: z.enum(VOICE_PLANS),
    style: z.enum(COMMENTARY_STYLES),
    music: z.enum(MUSIC_TRACK_KEYS as [string, ...string[]]),
    /** What is written on the first and second half of a pair (before a number in a countdown), and on the first and last clip. */
    first: label,
    second: label,
    opening: label,
    ending: label,
  })
  .strict();
export type FormatRecipe = z.infer<typeof formatRecipeSchema>;

export const FORMAT_KEYS = ['expectation', 'meanwhile', 'commentary', 'fan', 'battle', 'comparison', 'rivalry', 'worst', 'fails', 'unexpected'] as const;
export type FormatKey = (typeof FORMAT_KEYS)[number];
export const isFormatKey = (key: string | null): key is FormatKey => (FORMAT_KEYS as readonly string[]).includes(key ?? '');

type Shape = Omit<FormatRecipe, 'first' | 'second' | 'opening' | 'ending'>;
export const FORMATS: Record<FormatKey, Shape> = {
  expectation: { arc: 'expectation_reality', sides: 'any', pace: 'brisk', favours: [], effects: 'some', look: 'plain', voices: 'none', style: 'sarcastic', music: 'comedy_bounce' },
  meanwhile: { arc: 'meanwhile', sides: 'any', pace: 'brisk', favours: ['coach_reaction', 'fan_reaction', 'referee', 'funny_movement', 'unexpected'], effects: 'some', look: 'plain', voices: 'one', style: 'deadpan', music: 'comedy_bounce' },
  commentary: { arc: 'setup_punchline', sides: 'any', pace: 'calm', favours: ['mistake', 'miss', 'funny_movement', 'foul', 'referee'], effects: 'some', look: 'plain', voices: 'one', style: 'sarcastic', music: 'comedy_bounce' },
  fan: { arc: 'expectation_reality', sides: 'people', pace: 'brisk', favours: [], effects: 'some', look: 'plain', voices: 'none', style: 'elder', music: 'comedy_bounce' },
  battle: { arc: 'roast_battle', sides: 'videos', pace: 'calm', favours: ['mistake', 'miss', 'funny_movement', 'foul'], effects: 'some', look: 'shout', voices: 'two', style: 'hype', music: 'terrace_drums' },
  comparison: { arc: 'comparison', sides: 'videos', pace: 'brisk', favours: ['skill', 'goal', 'miss', 'mistake'], effects: 'some', look: 'plain', voices: 'one', style: 'deadpan', music: 'matchday_pulse' },
  rivalry: { arc: 'expectation_reality', sides: 'videos', pace: 'brisk', favours: [], effects: 'lots', look: 'shout', voices: 'one', style: 'hype', music: 'terrace_drums' },
  worst: { arc: 'countdown', sides: 'any', pace: 'calm', favours: ['mistake', 'miss', 'foul', 'funny_movement', 'referee'], effects: 'lots', look: 'meme', voices: 'one', style: 'elder', music: 'tension' },
  fails: { arc: 'escalation', sides: 'any', pace: 'frantic', favours: ['mistake', 'miss', 'funny_movement', 'unexpected', 'foul'], effects: 'lots', look: 'meme', voices: 'none', style: 'hype', music: 'comedy_bounce' },
  unexpected: { arc: 'buildup_unexpected', sides: 'any', pace: 'brisk', favours: ['unexpected', 'funny_movement', 'mistake', 'referee'], effects: 'some', look: 'plain', voices: 'none', style: 'deadpan', music: 'tension' },
};

/** What a format writes: words for each half of a pair, used in turn, and for the first and last clip. */
export interface FormatWords {
  first: string[];
  second: string[];
  opening: string;
  ending: string;
}
export const FORMAT_WORDS: Record<VideoLanguage, Record<FormatKey, FormatWords>> = {
  en: {
    expectation: { first: ['Expectation', 'The plan', 'What was promised'], second: ['Reality', 'What happened', 'What was delivered'], opening: '', ending: '' },
    meanwhile: { first: ['Meanwhile…', 'Meanwhile, somewhere else', 'At that very moment…', 'Far away from all this…'], second: [], opening: 'Everything was going well', ending: 'Nobody told them' },
    commentary: { first: [], second: [], opening: 'Our expert explains', ending: 'No further questions' },
    fan: { first: ['What the fan said', 'The fan, still confident', 'The fan, checking the calendar'], second: ['What the team did', 'The team, again', 'The team, sorry'], opening: '', ending: '' },
    battle: { first: ['Round'], second: ['The answer'], opening: '', ending: 'The verdict' },
    comparison: { first: ['This one'], second: ['That one'], opening: '', ending: 'Choose wisely' },
    rivalry: { first: ['Us'], second: ['Them'], opening: '', ending: 'Any questions?' },
    worst: { first: ['Number'], second: [], opening: 'From bad to worse', ending: '' },
    fails: { first: [], second: ['That’s one', 'That’s two', 'That’s three', 'We stopped counting'], opening: 'Please remain seated', ending: 'Same time next week' },
    unexpected: { first: ['A normal day', 'Nothing to see here', 'All under control'], second: ['Never mind', 'Or not', 'Well…'], opening: '', ending: 'Nobody saw that coming' },
  },
  am: {
    expectation: { first: ['የተጠበቀው', 'ዕቅዱ', 'ቃል የተገባው'], second: ['የሆነው', 'ውጤቱ', 'የመጣው'], opening: '', ending: '' },
    meanwhile: { first: ['በዚህ መሃል…', 'በዚህ መሃል፣ ሌላ ቦታ', 'ልክ በዚያች ቅጽበት…', 'ከዚህ ሁሉ ርቆ…'], second: [], opening: 'ሁሉም ነገር ደህና ነበር', ending: 'ማንም አልነገራቸውም' },
    commentary: { first: [], second: [], opening: 'ባለሙያችን ያብራራሉ', ending: 'ሌላ ጥያቄ የለም' },
    fan: { first: ['ደጋፊው ያለው', 'ደጋፊው፣ አሁንም በልበ ሙሉነት', 'ደጋፊው፣ ቀን ሲቆጥር'], second: ['ቡድኑ ያደረገው', 'ቡድኑ፣ እንደገና', 'ቡድኑ፣ ይቅርታ'], opening: '', ending: '' },
    battle: { first: ['ዙር'], second: ['መልሱ'], opening: '', ending: 'ፍርዱ' },
    comparison: { first: ['ይህኛው'], second: ['ያኛው'], opening: '', ending: 'በጥንቃቄ ይምረጡ' },
    rivalry: { first: ['እኛ'], second: ['እነሱ'], opening: '', ending: 'ጥያቄ አለ?' },
    worst: { first: ['ቁጥር'], second: [], opening: 'ከመጥፎ ወደ ባሰው', ending: '' },
    fails: { first: [], second: ['አንድ', 'ሁለት', 'ሦስት', 'መቁጠር አቆምን'], opening: 'እባካችሁ ተቀመጡ', ending: 'በሚቀጥለው ሳምንት እንገናኝ' },
    unexpected: { first: ['የተለመደ ቀን', 'ምንም የሚታይ ነገር የለም', 'ሁሉም ቁጥጥር ሥር ነው'], second: ['ይቅር', 'ወይም አይደለም', 'እንግዲህ…'], opening: '', ending: 'ይህን ማንም አልጠበቀም' },
  },
  om: TONGUES.om.formats,
  ar: TONGUES.ar.formats,
  fr: TONGUES.fr.formats,
  es: TONGUES.es.formats,
};

/** A format as the planner takes it: its recipe, with what it writes in the video's language. */
export type PlanFormat = Shape & { key: FormatKey | null; words: FormatWords };
export const readyFormat = (key: FormatKey, language: VideoLanguage): PlanFormat => ({ ...FORMATS[key], key, words: FORMAT_WORDS[language][key] });
export function ownFormat({ first, second, opening, ending, ...shape }: FormatRecipe): PlanFormat {
  return { ...shape, key: null, words: { first: first ? [first] : [], second: second ? [second] : [], opening, ending } };
}
/** A ready-made format as a recipe to start one's own from. */
export function recipeOf(key: FormatKey, language: VideoLanguage): FormatRecipe {
  const w = FORMAT_WORDS[language][key];
  // A row of counters ("That's one") only makes sense as a row.
  return { ...FORMATS[key], first: w.first[0] ?? '', second: usesSecond(FORMATS[key].arc) ? (w.second[0] ?? '') : '', opening: w.opening, ending: w.ending };
}

/** Which of the three directions a story leans on: how other moments for a place are judged. */
export const ARC_MODE: Record<StoryArc, MashupMode> = {
  setup_punchline: 'chaotic', expectation_reality: 'opposite', buildup_unexpected: 'opposite', comparison: 'similar', escalation: 'similar', roast_battle: 'opposite', countdown: 'similar', meanwhile: 'chaotic',
};

/** A creator's own format, saved to be used again. */
export const MAX_OWN_FORMATS = 20;
export const saveFormatSchema = z.object({ name: z.string().trim().min(2).max(40), recipe: formatRecipeSchema });
export type SaveFormatInput = z.infer<typeof saveFormatSchema>;
export interface OwnFormatDto {
  id: string;
  name: string;
  recipe: FormatRecipe;
}
export const ownFormatKey = (id: string) => `own:${id}`;
export const ownFormatId = (key: string | null) => (key?.startsWith('own:') ? key.slice(4) : null);
