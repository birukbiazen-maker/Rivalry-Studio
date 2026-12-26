import { z } from 'zod';
import type { AspectRatio, MusicTrack } from './constants';
import type { JobDto } from './dto';
import { VIDEO_LANGUAGES, type VideoLanguage } from './languages';
import { CLIP_SPEEDS, type CommentaryStyle, MAX_CLIP_CAPTION, MAX_SAY, type MashupChoices, type MashupMode, type VoicePlan } from './mashup';
import type { ClipChange, CopilotNote, Ending, MashupEdit } from './mashup-actions';
import type { FormatKey } from './mashup-formats';

/**
 * The copilot: what a creator asks for in their own words, as an order the editor can carry
 * out (`mashup-actions.ts`). An AI writes the order where there is one; `understand` does it
 * by rules, in English and Amharic, so that the copilot works without one, too.
 */

export const MAX_COPILOT_TEXT = 500;
/** The buttons: what is asked for most, in one tap. */
export const COPILOT_ACTIONS = ['funnier', 'ending', 'replace', 'react', 'sharper', 'shorten', 'restory', 'language'] as const;
export type CopilotAction = (typeof COPILOT_ACTIONS)[number];

export const askCopilotSchema = z
  .object({
    text: z.string().trim().min(2).max(MAX_COPILOT_TEXT).optional(),
    action: z.enum(COPILOT_ACTIONS).optional(),
    /** For `language`: the one the video is to be in. */
    language: z.enum(VIDEO_LANGUAGES).optional(),
    /** The clip that is open: "this one". */
    clipId: z.string().min(1).max(64).nullable().default(null),
  })
  .strict()
  .refine((v) => (v.text === undefined) !== (v.action === undefined), 'Say what you want, or pick one')
  .refine((v) => (v.action === 'language') === (v.language !== undefined), 'Pick a language');
export type AskCopilotInput = z.infer<typeof askCopilotSchema>;

/** One turn of the conversation. */
export interface CopilotMessageDto {
  id: string;
  from: 'creator' | 'copilot';
  /** What was typed, or what an AI answered. */
  text: string | null;
  action: CopilotAction | null;
  /** The clip an action was for, by its place then. */
  clip: number | null;
  /** What `language` asked for. */
  language: VideoLanguage | null;
  notes: CopilotNote[];
  /** Whether what it did can still be taken back. */
  canUndo: boolean;
  createdAt: string;
}
export interface CopilotDto {
  messages: CopilotMessageDto[];
  /** An answer on its way, or the last try if it failed. */
  job: JobDto | null;
  /** What a request in words costs; 0 where no AI answers. */
  cost: number;
}

/** What to do. */
export interface CopilotOrder {
  /** The direction, as far as something was said about it. */
  choices: Partial<Pick<MashupChoices, 'mode' | 'comedy' | 'targetSec' | 'voices' | 'style'> & { format: FormatKey | null }>;
  settings: { musicTrack?: MusicTrack; captionsEnabled?: boolean; aspectRatio?: AspectRatio };
  /** What the video is to be written and spoken in from now on. */
  language: VideoLanguage | null;
  /** Everything from the beginning: other clips in another order. */
  plan: boolean;
  edits: MashupEdit[];
  /** Take the last change back. */
  undo: boolean;
  /** They want the finished video: only they start (and pay for) that. */
  render: boolean;
  notes: CopilotNote[];
}
export const emptyOrder = (): CopilotOrder => ({ choices: {}, settings: {}, language: null, plan: false, edits: [], undo: false, render: false, notes: [] });

/** What the buttons ask for. */
export function orderOf(action: CopilotAction, clip: string | null, now: Pick<MashupChoices, 'comedy'>, language: VideoLanguage | null = null): CopilotOrder {
  const edits = (...e: MashupEdit[]) => ({ ...emptyOrder(), edits: e });
  switch (action) {
    case 'funnier': return edits({ do: 'funnier', clip });
    case 'ending': return edits({ do: 'ending', want: 'funny' });
    case 'replace': return edits({ do: 'replace', clip });
    case 'react': return edits({ do: 'react', after: clip });
    case 'sharper': return { ...emptyOrder(), choices: { comedy: Math.min(3, now.comedy + 1) as MashupChoices['comedy'] } };
    case 'shorten': return edits({ do: 'shorten', clip });
    case 'restory': return { ...emptyOrder(), plan: true };
    case 'language': return { ...emptyOrder(), language };
  }
}

/** The direction as changes to a timeline that is there already: language, tone and voices before anything else, the length after it. */
export function editsOf(o: CopilotOrder): MashupEdit[] {
  const { comedy, voices, style, targetSec } = o.choices;
  return [
    ...(o.language ? [{ do: 'language' as const, to: o.language }] : []),
    ...(voices ? [{ do: 'voices' as const, voices }] : []),
    ...(style ? [{ do: 'style' as const, style }] : []),
    ...(comedy ? [{ do: 'tone' as const, comedy }] : []),
    ...o.edits,
    ...(targetSec ? [{ do: 'length' as const, seconds: targetSec }] : []),
  ];
}

/* ------------------------------------------------- understanding by rules */

/** Letters that sound alike are written one for the other: ሀ ሐ ኀ, ሰ ሠ, አ ዐ, ጸ ፀ. */
const ROWS: [from: number, to: number][] = [[0x1210, 0x1200], [0x1280, 0x1200], [0x1220, 0x1230], [0x12d0, 0x12a0], [0x1340, 0x1338]];
const fold = (text: string) =>
  [...text.normalize('NFC').toLowerCase()]
    .map((ch) => {
      const at = ch.codePointAt(0)!;
      const row = ROWS.find(([from]) => at >= from && at <= from + 6);
      const out = row ? at - row[0] + row[1] : at;
      // ሃ and ኣ are said like ሀ and አ.
      return String.fromCodePoint(out === 0x1203 ? 0x1200 : out === 0x12a3 ? 0x12a0 : out);
    })
    .join('');
/** `~` after an Amharic letter: with any vowel, for endings change it (አሳጥር, አሳጥረው, አሳጥሪ). */
const bend = (source: string) =>
  source.replace(/([\u1200-\u1357])~/gu, (_, ch: string) => {
    const at = ch.codePointAt(0)!;
    const row = at - ((at - 0x1200) % 8);
    return `[${String.fromCodePoint(row)}-${String.fromCodePoint(row + 6)}]`;
  });
/** Folded like what it is held against, but for the regex's own signs: `\\S` is not `\\s`. */
const re = (...sources: string[]) => new RegExp(sources.map((s) => bend(s.split(/(\\.)/).map((x, i) => (i % 2 ? x : fold(x))).join(''))).join('|'), 'u');

const FORMAT_NAMES: [FormatKey, RegExp][] = [
  ['battle', re('roast(?:ing)? battle', 'rap battle', 'battle of roasts', 'የቀልድ ፍልሚያ')],
  ['commentary', re('comment(?:ary|ator)(?:’s|\'s)? roast', 'roast commentary', 'የተንታኝ ቀልድ')],
  ['fan', re('fans?(?:’s|\'s)? (?:expectations? )?(?:vs\\.?|versus|and|against) realit(?:y|ies)', 'ደጋፊው? እና እውነታ')],
  ['expectation', re('expectations?[ ,]*(?:vs\\.?|versus|and|against|or|then|to|/)? *(?:the )?realit(?:y|ies)', 'የተጠበቀው.{0,6}(?:የሆነው|እውነታ)')],
  ['meanwhile', re('\\bmeanwhile\\b', 'በዚህ መሃል')],
  ['comparison', re('this one or that one', '\\bcompar(?:e|ison|ing)\\b', 'ይህኛው ወይስ ያኛው', 'አወዳድር~', 'ንጽጽር')],
  ['rivalry', re('\\bus (?:and|vs\\.?|versus) them\\b', 'እኛ እና እነሱ')],
  ['worst', re('worst of the \\w+', '\\bcount ?down\\b', '\\btop (?:\\d+|three|five|ten)\\b', 'የሳምንቱ መጥፎ', 'ወደ ታች ቆጠራ')],
  ['fails', re('\\bfails? (?:compilation|video|montage)\\b', 'compilation of fails', 'faster and faster', 'ውድቀቶች')],
  ['unexpected', re('see (?:that|it) coming', 'plot twist', 'ያልጠበቅነው')],
];
const MODES: [MashupMode, RegExp][] = [
  ['similar', re('\\bsimilar\\b', '\\balike\\b', 'same thing twice', 'ተመሳሳይ')],
  ['opposite', re('\\bopposites?\\b', '\\bcontrasts?\\b', 'ተቃራኒ')],
  ['chaotic', re('\\bchao(?:s|tic)\\b', '\\brandom\\b', '\\bcrazy\\b', 'ትርምስ', 'የማይገመት')],
];
const LIGHT = re('(?:less|not (?:so|too|that)) (?:savage|aggressive|harsh|mean|brutal)', '\\b(?:lighter|gentler?|softer|kinder|nicer|milder|friendl(?:y|ier)|family[- ]friendly)\\b', '\\b(?:light|mild|kind|soft) (?:roast|jokes?|humou?r|video|one|tone|captions)\\b', 'ቀለል ያለ', 'ለስላሳ', 'ለዘብ');
const SAVAGE = re('\\b(?:savage|brutal|merciless|ruthless|harsh(?:er)?|meane(?:r|st)|mean|cruel|spic(?:y|ier)|nast(?:y|ier))\\b', 'no mercy', '\\baggressive(?:ly)?\\b', '(?:roast|hit|go) (?:\\w+ )?harder', 'destroy (?:them|him|it)', 'ያለ ምሕረት', 'ሳትምር', 'ሳይምር', 'ጨካኝ', 'በጭካኔ', 'ኃይለኛ', 'ጠንከር', 'ጠንካራ');
const ROAST = re('\\broast', 'ሮስት', 'ቀልድባቸው', 'ሙልጭ');
const FUNNIER = re('\\bfunn(?:y|ier)\\b', '\\bhilarious\\b', 'more (?:fun|jokes|comedy|humou?r|laughs)', 'make (?:me|people|them|us) laugh', 'አስቂኝ', 'የሚያስቅ', 'ይበልጥ አስቅ', 'ሳቅ ጨምር~');
const CREATE = re(
  '\\b(?:create|make|build|cut|put together|give me|produce|generate|edit|start|do)\\b(?: \\w+){0,2}? (?:a|an|another|new)\\b.*\\b(?:videos?|mash-?up|roast|edit|cut|compilation|shorts?|reels?|tiktok|story|montage|clip|battle)\\b',
  '\\b(?:new|another|different|other|fresh) (?:story ?line|story|version|cut|order|take|mash-?up|video)\\b',
  '\\bstart (?:over|again|from scratch)\\b', 'from scratch', '\\bre-?(?:generate|cut|mix|build|plan|shuffle)\\b', '\\bredo (?:it|everything|the (?:whole|story|video))', '\\bshuffle\\b', '\\bsurprise me\\b',
  'change the (?:story ?line|story)', 'turn (?:it|this) into',
  '(?:ቪዲዮ|ቅንብር|ቀልድ|ሮስት)(?:\\s+\\S+){0,2}\\s+(?:ሥራ|ፍጠር~|አዘጋጅ~|አቀናብር~)', '(?:አዲስ|ሌላ) (?:ታሪክ|ቅንብር|ቪዲዮ|ቅደም)', 'እንደገና (?:ሥራ|ጀምር~|አቀናብር~)', 'ከመጀመሪያው? (?:ጀምር~|ሥራ)', 'ከአዲስ', 'ታሪኩን',
);
const RENDER = re('\\b(?:render|export)\\b', '\\b(?:make|finish|produce) (?:the|my) (?:final |finished )?video(?: now| please)?$', 'i(?:’|\')?m (?:done|happy with it)', 'ቪዲዮውን ሥራ(?:ው)?$', 'ጨርሻለሁ');
const UNDO = re('\\bundo\\b', 'take (?:it|that) back', '\\bgo back\\b', '\\brevert\\b', 'as it was', 'put it back', 'ቀልብስ~', 'ወደ ነበረበት', 'እንደነበረው?', 'መልሰው');

const ENDS = re('\\b(?:end|ends|finish|finishes|close|closes|conclude)\\b (?:\\w+ ){0,3}?(?:with|on|in)\\b', '\\bending\\b', '\\bfinale\\b', '\\bpunch ?line\\b', 'better end\\b', 'አጨራረስ', 'መጨረሻ', 'መዝጊያ', 'ማጠቃለያ', 'ጨርስ~', 'ይጨርስ~', 'አብቃ');
const OPENS = re('\\b(?:start|open|begin)s?\\b (?:\\w+ ){0,2}?(?:with|on)\\b', 'ጀምር~', 'ይጀምር~');
const ADDS = re('\\b(?:add|insert|include|show|use|put|bring|want|need|give me)\\b', '\\bmore\\b', 'አክል~', 'አስገባ', 'ጨምር~', 'አሳይ');
const REMOVES = re('\\b(?:remove|delete|drop|cut out|take out|get rid of|throw out|lose|without|no)\\b', 'አስወግድ~', 'አውጣ', 'ሰርዝ~', 'አጥፋ', 'ጣለው', 'ያለ ', 'አይኑር', 'ደብቅ~');
const REPLACES = re('\\b(?:replace|swap|exchange|substitute)\\b', '\\b(?:change|switch)\\b(?! (?:to|the (?:music|voice|caption|shape|length|style)))', '\\b(?:another|different|other|better) (?:clips?|scenes?|shots?|moments?)\\b', 'something else', 'ተካ', 'ቀይር~', 'ለውጥ~', 'ሌላ (?:ቁራጭ~|ክሊፕ~|ቅጽበት|ትዕይንት~)');
const MOVES = re('\\b(?:move|put|place|bring|shift)\\b', 'አንቀሳቅስ~', 'ውሰድ~', 'አምጣ', 'አድርግ~', 'አስቀምጥ~');
const REPLAYS = re('\\breplay\\b', '(?:show|play) (?:it|that|this|clip \\d+)? ?(?:once more|again)', 'ዳግም እይታ', 'እንደገና አሳይ', 'ድጋሚ አሳይ');
const SHORTER = re('\\bshorte(?:r|n)\\b', '\\btrim\\b', '\\btight(?:er|en)\\b', 'too long', 'cut (?:it|this|clip \\d+) down', 'አሳጥር~', 'አጠር (?:ያለ|አድርግ~|ይበል)', 'ረዝሟል', 'ረዘመ', 'አጭር (?:አድርግ~|ይሁን)');
const LONGER = re('\\blonger\\b', '\\bextend\\b', '\\bstretch\\b', 'too short', 'አስረዝም~', 'ረዘም', 'አጥሯል', 'አጠረ');
const MY_REACTION = re('\\bmy (?:own )?(?:reactions?|recordings?|face|webcam|video|roast|commentary)\\b', '\\bme (?:reacting|laughing|talking)\\b', 'ምላሼ', 'የ(?:እ)?ኔን? (?:ምላሽ~|ቅጂ|ፊት)', 'ቅጂዬ');
const HERE = re('\\bthis (?:clip|scene|shot|one|moment|part)\\b', '\\bhere\\b', 'እዚህ', 'ይህን? (?:ቁራጭ~|ክሊፕ~|ትዕይንት~|ቅጽበት)');
/** What is not wanted is not done: the rules don't guess what is wanted instead. */
const NEVER = re('\\b(?:don(?:’|\')?t|do not|never)\\b', '(?:^|\\s)አ[ትታ]\\S{2,}');

const WANTS: [Ending, RegExp][] = [
  ['fan_reaction', re('fans?(?:’s|\'s|’|\')? (?:reaction|face|crying|celebrat)', 'crowd', '[የበ]ደጋፊ', '[የበ]ተመልካ[ችቾ]')],
  ['coach_reaction', re('\\b(?:coach|manager|gaffer)', 'አሰልጣኝ~')],
  ['player_reaction', re('players?(?:’s|\'s|’|\')? (?:reaction|face)', 'የተጫዋች~')],
  ['reaction', re('\\breact', '\\bfaces?\\b', 'ምላሽ~', 'ፊት')],
  ['miss', re('\\bmiss(?:es|ed)?\\b', '\\bsitter\\b', 'የተሳተ', 'መሳት', 'ሳተ')],
  ['penalty', re('\\bpenalt', 'ፍጹም ቅጣት')],
  ['save', re('\\bsaves?\\b', '\\bgoal ?keeper\\b', '\\bkeeper\\b', 'በረኛ', 'ግብ ጠባቂ')],
  ['mistake', re('\\bmistakes?\\b', '\\berrors?\\b', '\\bblunders?\\b', '\\bfails?\\b', '\\bown goal\\b', 'ስህተት~')],
  ['goal', re('\\bgoals?\\b', 'ጎል~', 'ግብ')],
  ['foul', re('\\bfouls?\\b', '\\bdives?\\b', 'ጥፋት~')],
  ['tackle', re('\\btackles?\\b', 'ታክል~')],
  ['skill', re('\\bskills?\\b', '\\bdribbl', '\\bnutmeg', 'ችሎታ~')],
  ['celebration', re('\\bcelebrat', 'ጭፈራ', 'ደስታ')],
  ['referee', re('\\bref(?:eree)?s?\\b', '\\bvar\\b', 'ዳኛ')],
  ['funny_movement', re('\\bdanc(?:e|ing)\\b', '\\bfalls?\\b', '\\bslips?\\b', 'አስቂኝ እንቅስቃሴ')],
  ['unexpected', re('\\bunexpected\\b', '\\bsurpris', '\\btwist\\b', 'ያልተጠበቀ', 'ድንገት')],
];
const wanted = (t: string): Ending | null => WANTS.find(([, r]) => r.test(t))?.[0] ?? null;

const EFFECTS: [ClipChange, RegExp][] = [
  [{ effect: 'slowmo' }, re('slow[- ]?mo(?:tion)?', 'in slow', 'ዝግ ያለ', 'በዝግታ')],
  [{ effect: 'punch' }, re('(?:sudden|crash|quick|fast) zoom', 'ድንገተኛ ማጉላት~')],
  [{ effect: 'zoom' }, re('\\bzoom\\b', 'አጉላ', 'ማጉላት~')],
  [{ effect: 'freeze' }, re('\\bfreeze\\b', 'ፍሪዝ')],
  [{ effect: 'shake' }, re('\\bshak(?:e|y)\\b', 'አንቀጥቅጥ~', 'ማንቀጥቀጥ')],
  [{ mark: 'circle' }, re('\\bcircle\\b', 'ክብ')],
  [{ mark: 'arrow' }, re('\\barrow\\b', 'ቀስት')],
  [{ speed: 1.5 }, re('\\bfaster\\b', 'speed (?:it )?up', 'አፍጥን~')],
  [{ speed: 0.75 }, re('\\bslower\\b', 'slow (?:it )?down', 'አዝግም~')],
];
const NO_EFFECT = re('(?:no|without|remove(?: the| all)?) effects?', 'ያለ ውጤት', 'ውጤቱን (?:አጥፋ|አስወግድ~)');

const VOICES: [VoicePlan, RegExp][] = [
  ['none', re('(?:no|without|remove(?: the)?|mute(?: the)?|turn off(?: the)?|stop the|drop the) (?:\\w+ )?(?:voices?|voice-?overs?|commentar(?:y|ies)|commentators?|narrat(?:ion|ors?)|talking|speaking)\\b', 'ያለ (?:ድምፅ|ተንታኝ~|ትንታኔ)', '(?:ተንታኙን|ትንታኔውን) (?:አጥፋ|አስወግድ~|አውጣ)')],
  ['two', re('\\btwo (?:voices|commentators|people|narrators)\\b', '\\bargu(?:e|ing)\\b', 'ሁለት (?:ድምፆች|ተንታኞች|ተንታኝ~)', 'ሲከራከሩ~')],
  ['one', re('\\bcommentators?\\b', '\\bcommentary\\b', '\\bnarrat', 'voice-? ?over', '\\ba voice\\b', '(?:ተንታኝ~|ትንታኔ)')],
];
const STYLES: [CommentaryStyle, RegExp][] = [
  ['deadpan', re('\\bdead ?pan\\b', '\\b(?:bone )?dry\\b', '\\bserious\\b', 'ደረቅ')],
  ['hype', re('\\bhyped?\\b', '\\bover the top\\b', '\\bexcited\\b', '\\bscreaming\\b', '\\bshouting\\b', 'ከልክ ያለፈ')],
  ['sarcastic', re('\\bsarcas', '\\bironic', 'አሽሙር', 'አሽሙረኛ')],
  ['elder', re('\\b(?:wise |old )+(?:fan|man|guy)\\b', '\\belder\\b', '\\bgrand(?:pa|father|dad)\\b', 'አዛውንት', 'ሽማግሌ')],
];
const MUSIC: [MusicTrack, RegExp][] = [
  ['none', re('(?:no|without|remove(?: the)?|mute(?: the)?|turn off(?: the)?|stop the|drop the) (?:\\w+ )?music', 'music off', 'ያለ ሙዚቃ', 'ሙዚቃውን? (?:አጥፋ|አስወግድ~|አውጣ)', 'ሙዚቃ አይኑር')],
  ['terrace_drums', re('terrace drums', '\\bdrums?\\b(?=.*music)', 'music.*\\bdrums?\\b', 'የስታንድ ከበሮ', 'ከበሮ')],
  ['tension', re('penalty tension', '(?:tense|suspense(?:ful)?|dramatic|scary) music', 'music.*(?:tension|suspense|drama)', 'ውጥረት')],
  ['matchday_pulse', re('matchday pulse', '(?:upbeat|energetic|fast|driving|hype) music', 'music.*(?:upbeat|energetic|energy|fast)', 'የጨዋታ ቀን ምት')],
  ['comedy_bounce', re('comedy bounce', '(?:funny|playful|silly|bouncy|comedy|some) music', '(?:add|with|turn on)(?: the)? music', 'የቀልድ ዝላይ', 'ሙዚቃ (?:አክል~|ጨምር~|ይኑር)')],
];
/** A language is asked for by its name: "in French", "French captions", or just "French"; "the French fans" is not a request. */
const inTongue = (...names: string[]) => {
  const name = `(?:${names.join('|')})`;
  const about = '(?:captions?|subtitles?|text|words|version|voices?|language|commentators?|commentary)';
  return `(?:\\b(?:in|into|to|speaks?|use) (?:the )?${name}(?=$| (?:please|now|instead|too|only|this time|for|with|not|${about})\\b)|\\b${name} ${about}\\b|^${name}(?: please| now)?$)`;
};
const TONGUES: [VideoLanguage, RegExp][] = [
  ['en', re(inTongue('english'), '(?:በ|ወደ )እንግሊዝኛ', '^እንግሊዝኛ$')],
  ['am', re(inTongue('amharic'), '(?:በ|ወደ )አማርኛ', '^አማርኛ$')],
  ['om', re(inTongue('(?:afaan )?oromoo?', 'oromiffa', 'oromigna'), 'afaan oromoo?(?:tiin)?', '(?:በ|ወደ )(?:ኦሮምኛ|አፋን ኦሮሞ|ኦሮሚኛ)', '^(?:ኦሮምኛ|አፋን ኦሮሞ)$')],
  ['ar', re(inTongue('arabic'), '(?:በ|ወደ )(?:አረብኛ|ዐረብኛ|ዓረብኛ)', '^(?:አረብኛ|ዐረብኛ)$', 'بالعربية?', 'عربي')],
  ['fr', re(inTongue('french'), 'en fran[cç]ais', '(?:በ|ወደ )(?:ፈረንሳይኛ|ፈረንሳዊኛ)', '^ፈረንሳይኛ$')],
  ['es', re(inTongue('spanish'), 'en espa[nñ]ol', '(?:በ|ወደ )(?:ስፓኒሽ|ስፓንኛ|ስፔንኛ|ስፓኝኛ)', '^(?:ስፓኒሽ|ስፓንኛ)$')],
];
const TRANSLATES = re('\\b(?:change|switch|convert|translate|turn|make|put)\\b(?: (?:it|this|the (?:video|captions|language|text|words)|everything))?', '\\blanguage\\b', 'ቋንቋ\\S*', 'ቀይር~\\S*', 'ለውጥ~\\S*', 'ተርጉም~\\S*');
const CAPTION_WORD = '(?:captions?|subtitles?|text|words)';
const CAPTIONS_OFF = re(`(?:no|without|remove(?: the| all)*|turn off(?: the)?|hide(?: the)?|delete(?: the| all)*) ${CAPTION_WORD}`, `${CAPTION_WORD} off`, 'ያለ ጽሑፍ', 'ጽሑፎ?ቹን (?:አጥፋ|አስወግድ~|ደብቅ~|አውጣ)', 'ጽሑፉን (?:አጥፋ|አስወግድ~|ደብቅ~|አውጣ)');
const CAPTIONS_ON = re(`(?:add|turn on|show|with|bring back)(?: the| some)? ${CAPTION_WORD}`, 'ጽሑፍ (?:አክል~|ጨምር~|ይኑር)', 'ጽሑፎቹን አሳይ');
const SHAPES: [AspectRatio, RegExp][] = [
  ['9:16', re('\\b(?:vertical|portrait|tall)\\b', '9 ?[:x] ?16', '\\b(?:for|on|to) (?:tiktok|(?:instagram )?reels?|instagram|(?:youtube )?shorts)\\b', 'ቁመታም', 'ለቲክቶክ', 'ለሪልስ', 'ለሾርትስ')],
  ['1:1', re('\\bsquare\\b', '1 ?[:x] ?1\\b', 'ካሬ')],
  ['16:9', re('\\b(?:landscape|wide(?:screen)?|horizontal)\\b', '16 ?[:x] ?9', '\\bfor (?:youtube|a tv|tv)\\b', 'ሰፊ', 'አግድም', 'ለዩቲዩብ')],
];

const CLIP = '(?:clips?|scenes?|shots?|parts?|ቁራጭ~|ቁራጮች|ክሊፕ~|ክሊፖች|ትዕይንት~)';
const NUMBERED = new RegExp(bend(fold(`${CLIP} *(?:number |no\\.? ?|#)?(\\d{1,2}(?: *(?:&|-) *\\d{1,2})*)(?!\\d| *(?:s\\b|sec|ሰከንድ))|#(\\d{1,2})|(\\d{1,2})(?:st|nd|rd|th|ኛውን?) ${CLIP}?|(\\d{1,2})ኛውን?`)), 'gu');
const ORDINALS: [RegExp, number][] = ([
  ['first', 'የመጀመሪያው'], ['second', 'ሁለተኛው'], ['third', 'ሦስተኛው'], ['fourth', 'አራተኛው'], ['fifth', 'አምስተኛው'], ['sixth', 'ስድስተኛው'],
] as const).map(([en, am], i) => [re(`\\b${en} ${CLIP}\\b`, `\\b${en} one\\b`, `${am}ን? *${CLIP}`), i + 1]);
const LAST = re(`\\blast ${CLIP}\\b`, '\\blast one\\b', `የመጨረሻው?ን? *${CLIP}`);
const ALL = re('\\b(?:all|every|each)\\b (?:the |of the )?(?:clips?|scenes?)', 'ሁሉንም');

const LENGTH_WORDS: [RegExp, number][] = [[re('half a minute', 'ግማሽ ደቂቃ'), 30], [re('(?:a|one|1) minute', '(?:አንድ|1) ደቂቃ'), 60]];
const SECONDS = re('(\\d{1,3}) *-? *(?:seconds?|secs?|s\\b|ሰከንድ|ሴኮንድ)');

/** The clips of a mashup as the rules need them: only their order counts. */
export interface CopilotScene {
  clips: { id: string }[];
  /** The clip that is open. */
  selected: string | null;
}

/** What was asked for, or null when none of it was understood. */
export function understand(raw: string, scene: CopilotScene): CopilotOrder | null {
  const order = emptyOrder();
  const ids = scene.clips.map((c) => c.id);
  // Words to be written or said as they are.
  const quotes: string[] = [];
  let text = fold(raw.replace(/["“”«»„]([^"“”«»„]{1,200})["“”«»„]/gu, (_, q: string) => ` ⟦${quotes.push(q.trim()) - 1}⟧ `))
    .replace(/(\d)\s*(?:,|and|እና|፣)\s*(?=\d)/gu, '$1 & ');
  const took = (r: RegExp) => {
    if (!r.test(text)) return false;
    text = text.replace(r, ' ');
    return true;
  };

  // Names that hold an "and" are read before the sentence is taken apart.
  const format = FORMAT_NAMES.find(([, r]) => r.test(text));
  if (format) {
    took(format[1]);
    order.choices.format = format[0];
    order.plan = true;
  }
  let found = !!format;
  const hit = () => (found = true);

  const parts = text.split(/(?<!\d)\.|\.(?!\d)|[!?።;፤\n,፣]+|\b(?:and then|then|and|also|but|plus)\b|(?<=\s)(?:እና|ከዚያም?|ደግሞ|ግን)(?=\s)/u).map((p) => p.trim().replace(/\s+/g, ' ')).filter(Boolean);
  for (const part of parts) {
    let p = part;
    const is = (r: RegExp) => r.test(p);
    const pick = <T>(list: [T, RegExp][]) => list.find(([, r]) => r.test(p));
    const without = (r: RegExp) => (p = p.replace(r, ' ').replace(/\s+/g, ' ').trim());
    const quote = /⟦(\d+)⟧/u.exec(p)?.[1];

    // Which clips are meant.
    const places = [...p.matchAll(NUMBERED)].flatMap((m) => (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').split(/\D+/).filter(Boolean).map(Number));
    for (const [r, n] of ORDINALS) if (is(r)) places.push(n);
    if (is(LAST)) places.push(ids.length);
    const named = places.map((n) => ids[n - 1] ?? 'none');
    const pointed = named.length ? named : scene.selected && is(HERE) ? [scene.selected] : [];
    /** The clips something is done to; one that has to be known is asked for. */
    const each = (what: (clip: string) => MashupEdit) => {
      const on = pointed.length ? pointed : is(ALL) ? ids : scene.selected ? [scene.selected] : [];
      if (on.length) order.edits.push(...on.map(what));
      else order.notes.push({ what: 'which_clip' });
      hit();
    };
    const orWhole = (what: (clip: string | null) => MashupEdit) => {
      order.edits.push(...(pointed.length ? pointed : [null]).map(what));
      hit();
    };

    if (is(NEVER)) continue;
    if (is(UNDO)) {
      order.undo = true;
      hit();
      continue;
    }
    if (quote !== undefined) {
      const words = quotes[Number(quote)]!;
      const says = is(re('\\b(?:say|says|saying|shout|voice|line|comment)', 'በል', 'ይበል', 'ይናገር'));
      each((clip) => ({ do: 'change', clip, set: says ? { say: words.slice(0, MAX_SAY) } : { caption: words.slice(0, MAX_CLIP_CAPTION) } }));
      continue;
    }
    if (is(CREATE)) {
      order.plan = true;
      hit();
    } else if (is(RENDER)) {
      order.render = true;
      hit();
      continue;
    }

    const tongue = pick(TONGUES);
    if (tongue) {
      order.language = tongue[0];
      without(tongue[1]);
      // "Change the language", "translate it": that is all that is to be changed.
      without(TRANSLATES);
      hit();
    }

    const length = SECONDS.exec(p);
    const seconds = length ? Number(length[1]) : LENGTH_WORDS.find(([r]) => r.test(p))?.[1];
    if (seconds) {
      if (pointed.length && !order.plan) each((clip) => ({ do: 'change', clip, set: { seconds } }));
      else order.choices.targetSec = Math.min(60, Math.max(6, seconds));
      hit();
      if (length) without(SECONDS);
    }
    const music = pick(MUSIC);
    if (music) {
      order.settings.musicTrack = music[0];
      hit();
      continue;
    }
    if (is(CAPTIONS_OFF)) {
      if (named.length || (pointed.length && scene.selected)) each((clip) => ({ do: 'change', clip, set: { caption: '' } }));
      else order.settings.captionsEnabled = false;
      hit();
      continue;
    }
    if (is(CAPTIONS_ON)) {
      order.settings.captionsEnabled = true;
      hit();
      continue;
    }
    const shape = pick(SHAPES);
    if (shape) {
      order.settings.aspectRatio = shape[0];
      without(shape[1]);
      hit();
    }

    // Where a clip goes.
    const to = /(after|before|በኋላ|በፊት)/u.exec(p);
    const edge = is(re('\\bto (?:the )?(?:start|beginning|front|top)\\b', '\\bfirst$', '\\bat the (?:start|beginning|front)\\b', 'ወደ መጀመሪያ', 'መጀመሪያ ላይ')) ? 0 : is(re('\\bto (?:the )?(?:end|back|last)\\b', '\\blast$', '\\bat the end\\b', 'ወደ መጨረሻ', 'መጨረሻ ላይ')) ? ids.length - 1 : null;
    const spot = /(?:to|position|place|ወደ) (?:position |place |number |ቦታ )?(\d{1,2})\b/u.exec(p)?.[1];
    if (is(MOVES) && !is(MY_REACTION) && named.length && (edge !== null || spot || (to && named.length > 1))) {
      const from = ids.indexOf(named[0]!);
      const next = ids.indexOf(named[1] ?? '');
      const at = edge ?? (spot ? Number(spot) - 1 : /after|በኋላ/u.test(to![1]!) ? next + (from < next ? 0 : 1) : next - (from < next ? 1 : 0));
      order.edits.push({ do: 'move', clip: named[0]!, to: at });
      hit();
      continue;
    }

    if (is(MY_REACTION) && !is(REMOVES)) {
      if (is(ENDS)) order.edits.push({ do: 'ending', want: 'reaction' });
      else order.edits.push({ do: 'react', after: pointed[0] ?? null });
      hit();
      continue;
    }
    if (is(ENDS) && !named.length) {
      order.edits.push({ do: 'ending', want: wanted(p.replace(re('punch ?line'), '')) ?? 'funny' });
      hit();
      continue;
    }
    if (is(REPLAYS)) {
      orWhole((clip) => ({ do: 'replay', clip }));
      continue;
    }

    // Who talks, and how: "a sarcastic commentator".
    const voices = pick(VOICES);
    if (voices && !(is(REMOVES) && voices[0] !== 'none')) {
      order.choices.voices = voices[0];
      hit();
    }
    const style = pick(STYLES);
    if (style) {
      order.choices.style = style[0];
      if (order.choices.voices === undefined && order.plan) order.choices.voices = 'one';
      hit();
    }

    // How sharp.
    if (is(LIGHT)) {
      order.choices.comedy = 1;
      hit();
      continue;
    }
    if (is(SAVAGE)) {
      order.choices.comedy = 3;
      hit();
      if (!order.plan) continue;
    } else if (is(ROAST) && !format) {
      order.choices.comedy = 3;
      hit();
    }
    // A roast is something that is said.
    if (order.plan && is(ROAST) && order.choices.voices === undefined) order.choices.voices = 'one';
    if (is(FUNNIER) && !order.plan) {
      orWhole((clip) => ({ do: 'funnier', clip }));
      if (is(SHORTER)) order.edits.push({ do: 'shorten', clip: null });
      continue;
    }

    if (is(REPLACES) && !order.plan) {
      orWhole((clip) => ({ do: 'replace', clip }));
      continue;
    }
    if (is(NO_EFFECT)) {
      each((clip) => ({ do: 'change', clip, set: { effect: 'none', mark: 'none' } }));
      continue;
    }
    const effects = EFFECTS.filter(([, r]) => r.test(p));
    if (effects.length && !order.plan) {
      const set = Object.assign({}, ...effects.map(([c]) => c)) as ClipChange;
      each((clip) => ({ do: 'change', clip, set }));
      continue;
    }
    if (is(SHORTER)) {
      if (order.plan) continue;
      if (!seconds) orWhole((clip) => ({ do: 'shorten', clip }));
      continue;
    }
    if (is(LONGER)) {
      if (!seconds && !order.plan) orWhole((clip) => ({ do: 'lengthen', clip }));
      continue;
    }
    if (is(REMOVES) && pointed.length && !voices) {
      each((clip) => ({ do: 'remove', clip }));
      continue;
    }

    const mode = pick(MODES);
    if (mode && !format) {
      order.choices.mode = mode[0];
      order.choices.format = null;
      order.plan = true;
      hit();
    }
    const want = wanted(p);
    if (want && !order.plan && (is(OPENS) || is(ADDS)) && !is(REMOVES)) {
      const after = pointed[0] ? ids.indexOf(pointed[0]) + 1 : null;
      order.edits.push({ do: 'add', moment: null, want, to: is(OPENS) ? 0 : after });
      hit();
    }
  }

  // Everything new: what was said about clips that go away has no meaning any more.
  if (order.plan) order.edits = order.edits.flatMap((e): MashupEdit[] => (e.do === 'ending' ? [e] : e.do === 'react' ? [{ ...e, after: null }] : []));
  if (found && order.plan && order.choices.comedy === undefined && FUNNIER.test(text) && !format) order.choices.comedy = 2;
  return found ? order : null;
}

/** A speed a clip can have, closest to what was asked for. */
export const nearestSpeed = (v: number) => CLIP_SPEEDS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
