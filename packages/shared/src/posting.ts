import { z } from 'zod';
import type { ISODate, MediaRef } from './dto';
import type { VideoLanguage } from './languages';
import { VIDEO_LANGUAGES } from './languages';
import { type MashupMode, MASHUP_MODES, youtubeId, youtubeUrl } from './mashup';
import { ARC_MODE, FORMATS, type FormatKey } from './mashup-formats';
import { POST_WORDS } from './posting-words';

/**
 * Getting a finished video ready for other platforms, and what became of it there. This app
 * posts nothing by itself: each platform allows that only to apps it has approved. It hands
 * over the file, the words and the picture, and remembers what went where.
 */

export const PLATFORMS = ['youtube', 'tiktok', 'instagram'] as const;
export type Platform = (typeof PLATFORMS)[number];
export const EXPORT_TARGETS = ['file', ...PLATFORMS] as const;
export type ExportTarget = (typeof EXPORT_TARGETS)[number];

export const MAX_POST_TITLE = 100;
export const MAX_POST_DESCRIPTION = 1000;
export const MAX_HASHTAGS = 5;
export const MAX_HEADLINE = 40;

export interface PlatformRules {
  name: string;
  /** The place itself, without the kind of video. */
  site: string;
  /** Where one posts from a browser. */
  upload: string;
  /** Null: there is one text for everything, the caption. */
  title: number | null;
  text: number;
  /** The longest video it shows to people who don't follow you. */
  maxSec: number;
}
/**
 * From the platforms' own pages (December 2026): YouTube Help "Understand three-minute
 * Shorts" and "Edit video settings"; TikTok's Direct Post reference and media guide;
 * Instagram's media reference and its advice on what gets recommended.
 */
export const PLATFORM_RULES: Record<Platform, PlatformRules> = {
  youtube: { name: 'YouTube Shorts', site: 'YouTube', upload: 'https://www.youtube.com/upload', title: MAX_POST_TITLE, text: 5000, maxSec: 180 },
  tiktok: { name: 'TikTok', site: 'TikTok', upload: 'https://www.tiktok.com/upload', title: null, text: 2200, maxSec: 180 },
  instagram: { name: 'Instagram Reels', site: 'Instagram', upload: 'https://www.instagram.com/', title: null, text: 2200, maxSec: 180 },
};

export type FitProblem =
  /** Wide: YouTube shows it as an ordinary video, not a Short. */
  | 'not_a_short'
  /** Shown with empty bars above and below. */
  | 'bars'
  | 'too_long';
/** What keeps a finished video from filling a platform's screen. */
export function fitProblems(video: { width: number; height: number; durationMs: number }, platform: Platform): FitProblem[] {
  const tall = video.height / video.width;
  const shape: FitProblem | null = tall >= 1.7 ? null : platform === 'youtube' && tall < 1 ? 'not_a_short' : 'bars';
  return [...(shape ? [shape] : []), ...(video.durationMs > PLATFORM_RULES[platform].maxSec * 1000 ? (['too_long'] as const) : [])];
}

/* --------------------------------------------------------------- words */

/** A hashtag as platforms take it: letters, numbers and underscores of any script, without the sign. */
export const hashtagOf = (text: string) =>
  Array.from(text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_]+/gu, ''))
    .slice(0, 30)
    .join('');
const usable = (tag: string) => tag.length >= 2 && /\p{L}/u.test(tag);
/** Cleaned, each once whatever its capitals, and no more than are any use. */
export function hashtagsOf(texts: string[]): string[] {
  const seen = new Set<string>();
  return texts.flatMap((t) => {
    const tag = hashtagOf(t);
    if (!usable(tag) || seen.has(tag.toLowerCase())) return [];
    seen.add(tag.toLowerCase());
    return [tag];
  }).slice(0, MAX_HASHTAGS);
}

/** YouTube takes no angle brackets in titles and descriptions. */
const plain = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform((s) => s.replace(/[<>]/g, '').trim())
    .pipe(z.string().max(max));

export const savePostSchema = z
  .object({
    title: plain(MAX_POST_TITLE).pipe(z.string().min(1)),
    description: plain(MAX_POST_DESCRIPTION),
    hashtags: z.array(z.string().max(60)).max(20).transform(hashtagsOf),
  })
  .strict();
export type SavePostInput = z.infer<typeof savePostSchema>;

export const POST_AUTHORS = ['rules', 'ai', 'you'] as const;
/** The words a video is posted with. */
export const postPackSchema = z.object({
  title: z.string(),
  description: z.string(),
  hashtags: z.array(z.string()),
  /** Titles to choose from, and big words for the thumbnail. */
  titles: z.array(z.string()),
  headlines: z.array(z.string()),
  language: z.enum(VIDEO_LANGUAGES),
  /** Who wrote them: the app's own rules, an AI, or the creator, whose words are never replaced unasked. */
  by: z.enum(POST_AUTHORS),
});
export type PostPack = z.infer<typeof postPackSchema>;

export interface PostFacts {
  language: VideoLanguage;
  /** A mashup's comedy format or direction; null for every other video. */
  joke: FormatKey | MashupMode | null;
  /** The joke in one sentence, and the title its creator gave it (null while it is the app's own). */
  storyline: string | null;
  title: string | null;
  clubs: string[];
  seed: number;
}

const from = <T>(list: readonly T[], i: number) => list[i % list.length]!;
export const modeOf = (joke: FormatKey | MashupMode | null): MashupMode => (joke === null ? 'opposite' : (MASHUP_MODES as readonly string[]).includes(joke) ? (joke as MashupMode) : ARC_MODE[FORMATS[joke as FormatKey].arc]);

/** The words when no AI writes them. Another `seed` gives others; none of them claims anything about a match. */
export function writePost(f: PostFacts): PostPack {
  const w = POST_WORDS[f.language];
  const mode = modeOf(f.joke);
  const own = [f.storyline, f.title].map((t) => t?.replace(/[<>]/g, '').trim() ?? '').filter((t) => t && Array.from(t).length <= MAX_POST_TITLE);
  const jokes = f.joke ? [...w.titles[f.joke], ...(f.joke === mode ? [] : w.titles[mode])] : [];
  // What is about this very video comes first; then the joke it tells; then what always fits.
  const ready = [from(jokes.length ? jokes : w.any, f.seed), from(w.any, f.seed + 1), from(w.any, f.seed + 2), from(w.any, f.seed + 3)];
  const titles = [...new Set([...(f.seed % 2 === 0 ? own : own.slice(0, 1)), ...ready])].slice(0, 3);
  return {
    title: from(titles, f.seed),
    titles,
    description: [from(w.lines, f.seed), from(w.asks, f.seed + Math.floor(f.seed / w.lines.length))].join('\n'),
    hashtags: hashtagsOf([...f.clubs, ...w.tags]),
    headlines: [from(w.headlines[mode], f.seed), from(w.headlines[mode], f.seed + 1)],
    language: f.language,
    by: 'rules',
  };
}

const tagLine = (hashtags: string[]) => hashtags.map((h) => `#${h}`).join(' ');
/** A video whose channel lets others reuse it if they name it. */
export interface VideoCredit {
  title: string;
  channel: string;
  youtubeId: string;
}
/** Above this the titles are left out of the credits: a caption holds 2,200 characters in all. */
const MAX_CREDIT = 900;
/** Names the reused videos in a finished one, as Creative Commons BY asks: who made them, where they are, and that they were changed. */
export function creditText(language: VideoLanguage, videos: VideoCredit[]): string | null {
  if (!videos.length) return null;
  const plain = (s: string) => s.replace(/[<>]/g, '').trim();
  const lines = (titles: boolean) => [POST_WORDS[language].credit, ...videos.map((v) => `${titles ? `“${plain(v.title)}”, ` : ''}${plain(v.channel)}: https://youtu.be/${v.youtubeId}`)].join('\n');
  return lines(true).length <= MAX_CREDIT ? lines(true) : lines(false);
}

/** The same words as each platform takes them: a title with a description, or one caption. */
export function postTexts(pack: Pick<PostPack, 'title' | 'description' | 'hashtags'>, platform: Platform, credit: string | null = null): { title: string | null; text: string } {
  const rules = PLATFORM_RULES[platform];
  const parts = [...(rules.title === null ? [pack.title] : []), pack.description, credit ?? '', tagLine(pack.hashtags)].map((p) => p.trim()).filter(Boolean);
  return { title: rules.title === null ? null : pack.title, text: parts.join('\n\n') };
}

/* ----------------------------------------------------------- thumbnail */

export const COVER_LOOKS = ['shout', 'label'] as const;
export type CoverLook = (typeof COVER_LOOKS)[number];
export const COVER_PLACES = ['top', 'bottom'] as const;
export const makeCoverSchema = z
  .object({
    renderId: z.string().max(64),
    /** Which picture of the video. */
    atMs: z.number().int().min(0).max(10 * 60_000),
    headline: plain(MAX_HEADLINE),
    look: z.enum(COVER_LOOKS),
    place: z.enum(COVER_PLACES),
  })
  .strict();
export type MakeCoverInput = z.infer<typeof makeCoverSchema>;

/* ------------------------------------------------------------- exports */

export const recordExportSchema = z.object({ renderId: z.string().max(64), to: z.enum(EXPORT_TARGETS) }).strict();
export type RecordExportInput = z.infer<typeof recordExportSchema>;
export const linkPostSchema = z.object({ renderId: z.string().max(64), url: z.string().trim().min(1).max(500) }).strict();
export type LinkPostInput = z.infer<typeof linkPostSchema>;

/** Which platform a pasted link is a post on, and the link without anything that follows people around. */
export function postLink(raw: string): { platform: Platform; url: string; youtubeId: string | null } | null {
  const id = youtubeId(raw);
  if (id) return { platform: 'youtube', url: youtubeUrl(id), youtubeId: id };
  const link = raw.trim().replace(/[?#].*$/, '');
  const tiktok = /^(?:https?:\/\/)?(?:www\.|m\.)?(tiktok\.com\/(?:@[\w.-]{1,40}\/video\/\d{5,25}|t\/[A-Za-z0-9]{5,20})|(?:vm|vt)\.tiktok\.com\/[A-Za-z0-9]{5,20})\/?$/i.exec(link);
  if (tiktok) return { platform: 'tiktok', url: `https://${/^v[mt]\./i.test(tiktok[1]!) ? '' : 'www.'}${tiktok[1]}`, youtubeId: null };
  const instagram = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:[\w.]{1,40}\/)?(reels?|p)\/([\w-]{5,40})\/?$/i.exec(link);
  if (instagram) return { platform: 'instagram', url: `https://www.instagram.com/${instagram[1]!.toLowerCase() === 'p' ? 'p' : 'reel'}/${instagram[2]}/`, youtubeId: null };
  return null;
}

export interface ExportDto {
  id: string;
  to: ExportTarget;
  /** How often the file was taken for it; 0: only the link was added. */
  times: number;
  lastAt: ISODate;
  /** The post it became, as its creator told us. */
  url: string | null;
  /** YouTube's own public counts, as last read. */
  counts: { views: number; likes: number | null; comments: number | null; at: ISODate } | null;
}

/** A finished video as the export history shows it. */
export interface FinishedVideoDto {
  renderId: string;
  project: { id: string; title: string; language: VideoLanguage; mashup: boolean };
  file: MediaRef | null;
  thumbnail: MediaRef | null;
  bytes: number;
  resolution: number;
  finishedAt: ISODate;
  exports: ExportDto[];
}

export interface PostingDto {
  projectId: string;
  /** The finished video all this is about. */
  video: FinishedVideoDto;
  pack: PostPack;
  /** An AI writes when asked for other words, and each time counts as one of the day's texts. */
  ai: { writes: boolean; used: number; limit: number };
  cover: { file: MediaRef; headline: string; look: CoverLook; place: (typeof COVER_PLACES)[number]; atMs: number; renderId: string } | null;
  /** The reused videos to name wherever this one is posted; null when there are none. */
  credit: string | null;
  /** Good moments for a thumbnail, best first. */
  pictures: number[];
  /** What the same video costs in upright shape; null when it already is. */
  uprightCredits: number | null;
  /** The views of a linked YouTube post can be read (the site has a key for that). */
  readsViews: boolean;
}

/* ----------------------------------------------------------- dashboard */

export const CREDIT_USES = ['render', 'analysis', 'plan', 'copilot', 'voice', 'script', 'pictures', 'clips', 'other'] as const;
export type CreditUse = (typeof CREDIT_USES)[number];

/** What a video was made with: a comedy format, a direction, a kind of cartoon video, or a meme template. */
export interface TemplateUseDto {
  kind: 'format' | 'mode' | 'video' | 'meme';
  key: string;
  /** Of a format the creator saved themselves. */
  name: string | null;
  count: number;
}
export interface MonthDto {
  /** "2026-12" */
  month: string;
  videos: number;
  /** How long those videos are together, and how long making them took. */
  videoMs: number;
  renderMs: number;
  credits: number;
  exports: number;
}
export interface FormatResultDto extends Omit<TemplateUseDto, 'count'> {
  posts: number;
  reactions: number;
  comments: number;
  shares: number;
  /** The one YouTube counted most views for: its number as YouTube gives it, never added up or averaged. */
  topOnYoutube: { title: string; views: number; url: string } | null;
}
export interface DashboardDto {
  /** The last six, oldest first; the last one is this month. Months are UTC, like the daily limits. */
  months: MonthDto[];
  all: { videos: number; videoMs: number; renderMs: number; exports: number };
  usage: {
    credits: number;
    projects: { used: number; limit: number | null };
    texts: { used: number; limit: number };
    /** Searches on YouTube today; null where the site has no key for them. */
    searches: { used: number; limit: number } | null;
    storage: { usedMb: number; limitMb: number };
    /** The creator's own videos, watched and listened to this month. */
    analysed: { videos: number; ms: number };
    /** This month, most first. */
    byUse: { use: CreditUse; credits: number }[];
  };
  templates: TemplateUseDto[];
  /** Null: not part of the plan. */
  results: { formats: FormatResultDto[]; youtube: boolean } | null;
}
