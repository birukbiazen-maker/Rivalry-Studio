import { z } from 'zod';
import type { MediaRef } from './dto';
import type { Emotion, MomentCategory, MomentDto, SourceType } from './mashup';
import { fold, re, WANTS } from './said';

/**
 * Finding videos: what a search asks for, in English or Amharic; which of the creator's own
 * moments answer it; and the words YouTube is asked with. Finding is not having: a YouTube
 * result is a link, and its file comes from whoever may use it.
 */

export const MAX_SEARCH = 120;
export const VIDEO_LENGTHS = ['any', 'short', 'medium', 'long'] as const;
/** As YouTube sorts them: under 4 minutes, 4 to 20, over 20. */
export type VideoLength = (typeof VIDEO_LENGTHS)[number];
const words = z.string().trim().max(MAX_SEARCH);
/** The mashup the finds are for. */
const target = z.string().min(1).max(64).optional();
export const searchOwnSchema = z.object({ q: words.default(''), for: target }).strict();
export type SearchOwnInput = z.infer<typeof searchOwnSchema>;
export const searchYoutubeSchema = z
  .object({
    q: words.min(2, 'Say what you are looking for'),
    for: target,
    length: z.enum(VIDEO_LENGTHS).default('any'),
    /** Only videos whose channel lets others reuse them (Creative Commons). */
    reusable: z.boolean().default(false),
  })
  .strict();
export type SearchYoutubeInput = z.infer<typeof searchYoutubeSchema>;
export const copySourceSchema = z.object({ sourceId: z.string().min(1).max(64) }).strict();
export type CopySourceInput = z.infer<typeof copySourceSchema>;

/* ------------------------------------------------- understanding a search */

export interface ClubNames {
  name: string;
  nameAm: string | null;
  nickname: string | null;
  nicknameAm: string | null;
}
/** A club, and every way of writing it that means no other club. */
export interface KnownClub {
  name: string;
  ways: string[];
}

const NOT_A_NAME = new Set(['saint', 'ቅዱስ', 'red', 'real', 'sporting', 'dire'].map(fold));
export function knownClubs(clubs: ClubNames[]): KnownClub[] {
  /** "Tottenham" for Tottenham Hotspur, but not "Manchester" for either of the two. */
  const shorter = (pick: (c: ClubNames) => string | null) => (c: ClubNames) => {
    const full = fold(pick(c) ?? '');
    const short = full.split(' ').slice(0, -1).join(' ');
    return Array.from(short).length >= 3 && !NOT_A_NAME.has(short) && clubs.filter((o) => fold(pick(o) ?? '').startsWith(short)).length === 1 ? [short] : [];
  };
  return clubs.map((c) => {
    const nick = fold(c.nickname ?? '');
    const bare = nick.replace(/^the /, '');
    const ways = [
      fold(c.name),
      fold(c.nameAm ?? ''),
      nick,
      fold(c.nicknameAm ?? ''),
      // "Reds" and "blues" alone are colours.
      ...(bare.length > 5 ? [bare] : []),
      ...shorter((x) => x.name)(c),
      ...shorter((x) => x.nameAm)(c),
      ...(/^Manchester /.test(c.name) ? [fold(c.name.replace(/^Manchester/, 'Man'))] : []),
      ...(c.nameAm?.startsWith('ማንቸስተር ') ? [fold(c.nameAm.replace(/^ማንቸስተር/, 'ማን'))] : []),
    ];
    return { name: c.name, ways: [...new Set(ways)].filter(Boolean).sort((a, b) => b.length - a.length) };
  });
}

/** Text being read: what has been understood is blanked out, so that nothing is read twice. */
class Reader {
  text: string;
  constructor(raw: string) {
    this.text = fold(raw);
  }
  /** Where it is said, with the whole words around it taken out. */
  take(what: RegExp): number | null {
    const m = what.exec(this.text);
    if (!m || !m[0].trim()) return null;
    let from = m.index;
    let to = m.index + m[0].length;
    while (from > 0 && /\S/.test(this.text[from - 1]!)) from--;
    while (to < this.text.length && /\S/.test(this.text[to]!)) to++;
    this.text = this.text.slice(0, from) + ' '.repeat(to - from) + this.text.slice(to);
    return from;
  }
  /** Every time it is said ("open goal" and "misses" are one thing): where first. */
  takeAll(what: RegExp): number | null {
    const at = this.take(what);
    if (at !== null) while (this.take(what) !== null);
    return at;
  }
}
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name as a word of its own: Amharic puts "of", "in", "for" and "from" in front of it, and "and" behind. */
const asWord = (way: string) => new RegExp(`(?<![\\p{L}\\p{N}])[የበለከ]?${escaped(way)}(?:’s|'s|[ንናም])?(?![\\p{L}\\p{N}])`, 'u');

/** More words for what a moment shows than the copilot needs; these are read before its own. */
const MORE: typeof WANTS = [
  ['mistake', re('\\bown goals?\\b', '\\bhowlers?\\b', '\\bbloopers?\\b', '\\bfails?\\b', 'በራስ\\S* (?:ላይ|ጎል~|ግብ~)(?: የተቆጠ\\S+)?(?: (?:ጎል~|ግብ~)\\S*)?')],
  ['miss', re('\\b(?:open|empty) (?:goals?|nets?)\\b', '\\bmissed\\b', 'ባዶ (?:ጎል~|ግብ~|መረብ)', 'የተሳቱ?', 'ስቷል', 'ሲስት')],
  ['penalty', re('ፍጹም ቅጣት(?: ምት~)?')],
  ['referee', re('ዳኞች')],
  ['save', re('\\bgoal ?keepers?\\b', '\\bkeepers?\\b', '\\bgoalies?\\b', 'ግብ ጠባቂ')],
  ['foul', re('\\b(?:red|yellow) cards?\\b', '\\bdiv(?:es?|ing|ed)\\b', '\\bplay-?acting\\b', '(?:ቀይ|ቢጫ) ካርድ~', 'የውሸት መውደቅ')],
  ['skill', re('\\bnutmegs?\\b', '\\bpanna\\b', '\\btricks?\\b', 'በእግር መሃል(?: ማሳለፍ)?')],
  ['coach_reaction', re('\\b(?:coach(?:es)?|managers?|gaffers?)\\b')],
  ['fan_reaction', re('\\bfans?\\b', '\\bsupporters?\\b', '\\bcrowds?\\b', 'ደጋፊ~', 'ተመልካ[ችቾ]')],
  ['player_reaction', re('\\bplayers? (?:reactions?|cry|crying|laughing|angry|arguing)', 'ተጫዋች~\\S* ምላሽ~')],
  ['celebration', re('\\bcelebrat', 'ጭፈራ', 'የደስታ አገላለጽ')],
  ['unexpected', re('\\banimals?\\b', '\\bpitch invaders?\\b', '\\b(?:weird|bizarre|strange)\\b', '\\bplot twist', 'እንስሳ')],
  ['talking', re('\\binterviews?\\b', '\\bpress conference', 'ቃለ መጠይቅ', 'ቃለ ምልልስ')],
];
const FUNNY = re('\\bfunn', '\\bhilarious', '\\bcomed', '\\blaugh', '\\bjok', 'አስቂኝ', 'የሚያስቅ', 'ቀልድ~', 'ሳቅ~');
const FEELS: [Emotion, RegExp][] = [
  ['despair', re('\\b(?:sad|cry|crying|tears|heartbr\\w+|devastat\\w+|despair)\\b', 'ሲያለቅ', 'ማልቀስ', 'እንባ', 'ተስፋ መቁረጥ')],
  ['anger', re('\\b(?:angry|anger|furious|rage|fight|fighting)\\b', 'ንዴት', 'ቁጣ', 'ተናደ', 'የተናደ')],
  ['shock', re('\\b(?:shock\\w*|stunned|disbelief)\\b', 'ድንጋጤ', 'የደነገጠ', 'ደነገጠ')],
  ['tension', re('\\b(?:tense|tension|nervous|dramatic|drama)\\b', 'ውጥረት', 'ድራማ')],
  ['joy', re('\\b(?:happy|joy|joyful)\\b', 'ደስታ', 'ደስተኛ')],
];
const REACTIONS: MomentCategory[] = ['player_reaction', 'coach_reaction', 'fan_reaction'];
/** Words that say nothing about what is looked for. */
const EMPTY = new Set(
  'the a an of in on at pitch to and or vs v versus with for by from is are was that this it my our when who where what how best top most ever great good video videos clip clips moment moments compilation highlights football soccer match matches game games during after before እና ላይ ጋር ውስጥ ከ በ የ ለ ወይም ምርጥ ቪዲዮ ቪዲዮዎች ቅጽበት ቅጽበቶች ቁራጭ ቁራጮች እግር ኳስ ጨዋታ ጨዋታዎች ድምቀቶች ሜዳ'
    .split(' ')
    .map(fold),
);
const tokens = (folded: string) => folded.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => Array.from(w).length >= 2);

export interface Understood {
  /** Any of these will do. */
  categories: MomentCategory[];
  emotions: Emotion[];
  clubs: KnownClub[];
  funny: boolean;
  /** Everything else: names, mostly. */
  words: string[];
}

/** What somebody is looking for, from their own words. */
export function understandSearch(text: string, clubs: KnownClub[] = []): Understood {
  const r = new Reader(text);
  const named = clubs.filter((c) => c.ways.some((w) => r.take(asWord(w)) !== null));
  const categories = new Set<MomentCategory>();
  for (const [want, words] of [...MORE, ...WANTS]) {
    // "The coach's reaction" is his, not everybody's.
    if (want === 'reaction' && REACTIONS.some((c) => categories.has(c))) r.takeAll(words);
    else if (r.takeAll(words) !== null) for (const c of want === 'reaction' ? REACTIONS : [want]) categories.add(c as MomentCategory);
  }
  const emotions = FEELS.filter(([, words]) => r.takeAll(words) !== null).map(([e]) => e);
  const funny = r.takeAll(FUNNY) !== null;
  return { categories: [...categories], emotions, clubs: named, funny, words: [...new Set(tokens(r.text))].filter((w) => !EMPTY.has(w)) };
}

/* -------------------------------------------------- the creator's own moments */

/** What can be said about a moment, for a search. */
export interface SearchableMoment {
  category: MomentCategory;
  emotion: Emotion;
  comedy: number;
  /** Everything written about it: its description, what is said in it, and the names of its video and mashup. */
  text: string;
}
const stem = (w: string) => (/^\p{Script=Ethiopic}/u.test(w) ? (Array.from(w).length > 3 ? w.replace(/^[የበለከ]/u, '') : w) : w.length > 4 ? w.replace(/(?:es|s)$/, '') : w);
const says = (word: string, folded: string) => {
  const s = stem(word);
  return /^\p{Script=Ethiopic}/u.test(s) ? folded.includes(s) : new RegExp(`(?<![\\p{L}\\p{N}])${escaped(s)}`, 'u').test(folded);
};

/** How well a moment answers a search, 0 to 100, or null when it doesn't. Nothing asked: how funny it could be. */
export function scoreMoment(u: Understood, m: SearchableMoment): number | null {
  const text = fold(m.text);
  const needs: number[] = [];
  if (u.categories.length) needs.push(u.categories.includes(m.category) ? 1 : understandSearch(m.text).categories.some((c) => u.categories.includes(c)) ? 0.7 : 0);
  if (u.emotions.length) needs.push(u.emotions.includes(m.emotion) ? 1 : 0);
  for (const c of u.clubs) needs.push(c.ways.some((w) => asWord(w).test(text)) ? 1 : 0);
  for (const w of u.words) needs.push(says(w, text) ? 1 : 0);
  const met = needs.length ? needs.reduce((a, b) => a + b, 0) / needs.length : 1;
  if (met < 0.5) return null;
  const joke = u.funny || !needs.length ? 50 : 20;
  return Math.round(met * (100 - joke) + (m.comedy / 100) * joke);
}

/* --------------------------------------------------------------- YouTube */

/** What Amharic searches say, as most football videos are titled. The longer ones first. */
const IN_ENGLISH: [RegExp, string][] = [
  [re('የ?ዓለም ዋንጫ'), 'World Cup'],
  [re('አፍሪካ ዋንጫ'), 'Africa Cup of Nations'],
  [re('ፕሪሚ[የዬ]ር ሊግ'), 'Premier League'],
  [re('ብሔራዊ ቡድን'), 'national team'],
  [re('በራስ\\S* (?:ላይ|ጎል~|ግብ~)(?: የተቆጠ\\S+)?(?: (?:ጎል~|ግብ~)\\S*)?'), 'own goal'],
  [re('ባዶ (?:ጎል~|ግብ~|መረብ)'), 'open goal'],
  [re('ፍጹም ቅጣት(?: ምት~)?'), 'penalty'],
  [re('ግብ ጠባቂ', 'በረኛ', 'በረኞች'), 'goalkeeper'],
  [re('ቀይ ካርድ~'), 'red card'],
  [re('ቢጫ ካርድ~'), 'yellow card'],
  [re('በእግር መሃል(?: ማሳለፍ)?'), 'nutmeg'],
  [re('የውሸት መውደቅ'), 'dive'],
  [re('የደስታ አገላለጽ', 'ጭፈራ', 'ደስታ'), 'celebration'],
  [re('ቃለ (?:መጠይቅ|ምልልስ)'), 'interview'],
  [re('እግር ኳስ'), 'football'],
  [re('የተሳቱ?', 'መሳት', 'ስቷል', 'ሲስት', 'ሳተ'), 'miss'],
  [re('ስህተት~'), 'mistake'],
  [re('አሰልጣኝ~'), 'coach'],
  [re('ደጋፊ~', 'ተመልካ[ችቾ]'), 'fans'],
  [re('ተጫዋች~', 'ተጨዋች~'), 'player'],
  [re('ምላሽ~'), 'reaction'],
  [re('ዳኛ', 'ዳኞች'), 'referee'],
  [re('አስቂኝ', 'የሚያስቅ'), 'funny'],
  [re('ጎል~', 'ግብ~'), 'goal'],
  [re('ታክል~'), 'tackle'],
  [re('ጥፋት~'), 'foul'],
  [re('ችሎታ~'), 'skills'],
  [re('እንስሳ'), 'animals'],
  [re('ሜዳ(?: ላይ)?'), 'on the pitch'],
  [re('ደርቢ'), 'derby'],
  [re('ዋንጫ'), 'cup'],
  [re('ድምቀት~'), 'highlights'],
  [re('ያልተጠበቀ'), 'unexpected'],
  [re('መውደቅ', 'ሲወድቅ'), 'falls'],
  [re('ውድቀት~', 'የከሸፈ'), 'fails'],
  [re('ሲያለቅ', 'ማልቀስ', 'እንባ'), 'crying'],
  [re('ንዴት', 'ቁጣ', 'ተናደ'), 'angry'],
  [re('ድንጋጤ', 'ደነገጠ'), 'shocked'],
  [re('ቫር'), 'VAR'],
  [re('ኢትዮጵያ'), 'Ethiopia'],
];
const ETHIOPIC = /\p{Script=Ethiopic}/u;
/** Said already that it is about football. */
const FOOTBALL = /\b(?:football|soccer|futbol|penalt\w+|goal ?keeper\w*|premier league|world cup|cup of nations|champions league|la liga|serie a|bundesliga|offside|own goals?|open goals?)\b/i;

/** The words YouTube is asked with: as typed, in English where they were Amharic, and about football. */
export function youtubeWords(text: string, clubs: KnownClub[] = []): string {
  const raw = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  let out = raw;
  if (ETHIOPIC.test(raw)) {
    const r = new Reader(raw);
    const said: [at: number, words: string][] = [];
    const take = (what: RegExp, words: string) => {
      const at = r.takeAll(what);
      if (at !== null) said.push([at, words]);
    };
    for (const c of clubs) for (const w of c.ways) if (!said.some(([, s]) => s === c.name)) take(asWord(w), c.name);
    for (const [what, words] of IN_ENGLISH) take(what, words);
    // What isn't known stays as it was typed: a name, most likely.
    const same = fold(raw).length === raw.length;
    for (const m of r.text.matchAll(/\S+/g)) if (!EMPTY.has(m[0])) said.push([m.index, same ? raw.slice(m.index, m.index + m[0].length) : m[0]]);
    out = said.sort((a, b) => a[0] - b[0]).map(([, words]) => words).join(' ');
  }
  return (FOOTBALL.test(out) ? out : `${out} football`).trim();
}
/** The same search on YouTube's own page. */
export const youtubeSearchUrl = (words: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`;

export interface Chapter {
  atMs: number;
  label: string;
}
const STAMP = '(?:(\\d{1,2}):)?([0-5]?\\d):([0-5]\\d)';
const FRONT = new RegExp(`^[^\\p{L}\\p{N}]{0,4}${STAMP}(?:\\s*[-–—]\\s*(?:\\d{1,2}:)?[0-5]?\\d:[0-5]\\d)?[^\\p{L}\\p{N}"'“‘(]{1,6}(.+)$`, 'u');
const BACK = new RegExp(`^(.+?)[^\\p{L}\\p{N}"'”’)]{1,6}${STAMP}[^\\p{L}\\p{N}]*$`, 'u');
const MAX_LABEL = 80;

/** The moments a video's own description lists, one a line with its time ("2:31 Penalty miss"). */
export function chaptersOf(description: string, durationMs: number | null): Chapter[] {
  const found = description.slice(0, 10_000).split(/\r?\n/).filter((line) => line.length <= 300).flatMap((line): Chapter[] => {
    const front = FRONT.exec(line.trim());
    const back = front ? null : BACK.exec(line.trim());
    const [h, m, s, words] = front ? front.slice(1) : back ? [back[2], back[3], back[4], back[1]] : [];
    if (!words || /https?:\/\/|www\./i.test(words)) return [];
    const label = Array.from(words.trim()).slice(0, MAX_LABEL).join('');
    return /\p{L}{2}/u.test(label) ? [{ atMs: ((Number(h ?? 0) * 60 + Number(m)) * 60 + Number(s)) * 1000, label }] : [];
  });
  // A real list runs forward and ends before the video does; anything else is a kick-off time, a score, a date.
  const forward = found.every((c, i) => (i === 0 || c.atMs > found[i - 1]!.atMs) && (durationMs === null || c.atMs < durationMs));
  return found.length >= 2 && forward ? found : [];
}

/** The ones worth a look: what was asked for, or else whatever is a moment of football at all. In the video's order. */
export function pickChapters(chapters: Chapter[], u: Understood, max = 4): Chapter[] {
  const rated = chapters.map((c) => {
    const about = understandSearch(c.label, u.clubs);
    const asked = about.categories.some((x) => u.categories.includes(x)) || about.emotions.some((x) => u.emotions.includes(x)) || u.words.some((w) => says(w, fold(c.label)));
    return { c, worth: asked ? 2 : about.categories.length || about.funny ? 1 : 0 };
  });
  return rated
    .filter((r) => r.worth)
    .sort((a, b) => b.worth - a.worth || a.c.atMs - b.c.atMs)
    .slice(0, max)
    .map((r) => r.c)
    .sort((a, b) => a.atMs - b.atMs);
}

/* ------------------------------------------------------------------ DTOs */

/** One of the creator's own moments that answers the search. */
export interface FoundMomentDto {
  moment: MomentDto;
  source: { id: string; title: string; type: SourceType; durationMs: number; video: MediaRef | null };
  project: { id: string; title: string };
  /** Its video is in the mashup the search is for. */
  here: boolean;
}
export interface OwnFindsDto {
  moments: FoundMomentDto[];
  /** How many answer, shown or not. */
  total: number;
  /** The videos there are to search. */
  videos: number;
  youtube: {
    /** Results can be shown here (the site has a key for that). */
    here: boolean;
    /** Searches today, and how many the plan has. One already answered lately costs nothing. */
    used: number;
    limit: number;
    /** What YouTube would be asked, and the same search on its own page. */
    words: string;
    url: string;
  };
}

export const FIND_PROBLEMS = ['live', 'age', 'too_long'] as const;
export interface FoundVideoDto {
  id: string;
  url: string;
  title: string;
  channel: string | null;
  thumbnail: string | null;
  durationMs: number | null;
  publishedAt: string | null;
  /** Its channel lets others reuse it, with credit. */
  reusable: boolean;
  /** Moments its own description lists. */
  chapters: { atMs: number; label: string; url: string }[];
  /** Why it can't be used here. */
  problem: (typeof FIND_PROBLEMS)[number] | null;
  /** The creator has given this video's file before, in this source. */
  mine: string | null;
  /** It is in the mashup the search is for. */
  here: boolean;
}
export interface YoutubeFindsDto {
  words: string;
  url: string;
  videos: FoundVideoDto[];
  used: number;
  limit: number;
}
