import type { Language } from './constants';

/**
 * The languages a video can be in: what is written on it and said over it. The app itself
 * speaks English and Amharic (`LANGUAGES`); a mashup can be made in any of these.
 */
export const VIDEO_LANGUAGES = ['en', 'am', 'om', 'ar', 'fr', 'es'] as const;
export type VideoLanguage = (typeof VIDEO_LANGUAGES)[number];
export type Script = 'latin' | 'ethiopic' | 'arabic';

export interface VideoLanguageMeta {
  /** Its name in English, for instructions to an AI and for the team. */
  label: string;
  /** Its own name, for the people who speak it. */
  native: string;
  script: Script;
  rtl: boolean;
}
export const VIDEO_LANGUAGE_META: Record<VideoLanguage, VideoLanguageMeta> = {
  en: { label: 'English', native: 'English', script: 'latin', rtl: false },
  am: { label: 'Amharic', native: 'አማርኛ', script: 'ethiopic', rtl: false },
  om: { label: 'Afaan Oromo', native: 'Afaan Oromoo', script: 'latin', rtl: false },
  ar: { label: 'Arabic', native: 'العربية', script: 'arabic', rtl: true },
  fr: { label: 'French', native: 'Français', script: 'latin', rtl: false },
  es: { label: 'Spanish', native: 'Español', script: 'latin', rtl: false },
};
export const isVideoLanguage = (v: unknown): v is VideoLanguage => (VIDEO_LANGUAGES as readonly unknown[]).includes(v);

/** Whether the app itself speaks it. */
export const isLanguage = (v: unknown): v is Language => v === 'en' || v === 'am';
/** The app's own language nearest to a video's: for what only exists in those two. */
export const appLanguage = (language: string): Language => (language === 'am' ? 'am' : 'en');

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;
const ETHIOPIC = /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]/u;
export const containsArabic = (text: string) => ARABIC.test(text);
/** The script a text is drawn in: it decides the font. Arabic or Ethiopic letters anywhere win, because Latin fonts have none. */
export const scriptOf = (text: string): Script => (ETHIOPIC.test(text) ? 'ethiopic' : ARABIC.test(text) ? 'arabic' : 'latin');

/** Small words nearly every sentence of a language has, and the others don't. */
const COMMON: Record<Exclude<VideoLanguage, 'am' | 'ar'>, string> = {
  en: 'the and is are was were this that you they we of to it his her not what with for from have has will your our their been just who',
  fr: 'le les des une est sont était dans pas que qui vous nous ils elle ce cette ces et du au aux avec pour sur mais il je mon ton son leur plus très où déjà même c’est c\'est n’est n\'est',
  es: 'el los las una es son era del que y en con por para pero esto esta este ese eso muy más ya su sus nos lo al hay está están también nadie cuando',
  om: 'kun kana sun san akka fi hin miti jira dha garuu keenya isaa isaan nuti isin maal eenyu irra irraa keessa yoo ni ta’e ta\'e tokko hunda amma waan kan warri jedhe',
};
const COMMON_SETS = Object.fromEntries(Object.entries(COMMON).map(([l, words]) => [l, new Set(words.split(' '))])) as Record<keyof typeof COMMON, Set<string>>;

/**
 * Why a text isn't in the language asked for, or null. The script tells most of them apart;
 * among those in Latin letters it takes a few of another language's commonest words, so a
 * short caption, a name or a borrowed word never fails.
 */
export function languageProblem(text: string, language: VideoLanguage): string | null {
  const letters = Array.from(text).filter((c) => /\p{L}/u.test(c));
  if (!letters.length) return null;
  const { script, label } = VIDEO_LANGUAGE_META[language];
  const share = (r: RegExp) => letters.filter((c) => r.test(c)).length / letters.length;
  if (script === 'ethiopic') return share(ETHIOPIC) < 0.55 ? 'not written in Amharic script' : null;
  if (script === 'arabic') return share(ARABIC) < 0.55 ? 'not written in Arabic script' : null;
  if (share(/\p{Script=Latin}/u) < 0.7) return `not written in ${label}`;
  const words = text.toLowerCase().split(/[^\p{L}’']+/u).filter(Boolean);
  const hits = (l: keyof typeof COMMON) => words.filter((w) => COMMON_SETS[l].has(w)).length;
  const own = hits(language as keyof typeof COMMON);
  const other = Math.max(...(Object.keys(COMMON) as (keyof typeof COMMON)[]).filter((l) => l !== language).map(hits));
  return other >= 4 && other > own * 2 ? `not written in ${label}` : null;
}
