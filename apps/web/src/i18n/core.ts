/**
 * Interface languages. Messages live side by side as [English, Amharic] so a
 * missing or mismatched translation is a type error, and reviewers see both.
 */
export const LOCALES = ['en', 'am'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = 'rv_lang';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fn = (...args: any[]) => string;
export type Entry = readonly [string, string] | readonly [Fn, Fn];
export interface Dict {
  readonly [key: string]: Entry | Dict;
}

/** The runtime message tree for one locale: each [en, am] pair resolved to one side. */
export type Messages<T> = {
  [K in keyof T]: T[K] extends readonly [infer A, unknown] ? (A extends Fn ? A : string) : Messages<T[K]>;
};

export function pick<T extends Dict>(dict: T, locale: Locale): Messages<T> {
  const i = locale === 'am' ? 1 : 0;
  const walk = (node: Dict): Record<string, unknown> =>
    Object.fromEntries(Object.entries(node).map(([k, v]) => [k, Array.isArray(v) ? (v as Entry)[i] : walk(v as Dict)]));
  return walk(dict) as Messages<T>;
}

export const isLocale = (v: unknown): v is Locale => v === 'en' || v === 'am';

/** First supported language in an Accept-Language header; English otherwise. */
export function fromAcceptLanguage(header: string | null | undefined): Locale {
  for (const part of (header ?? '').split(',')) {
    const tag = part.split(';')[0]!.trim().toLowerCase();
    if (tag.startsWith('am')) return 'am';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}
