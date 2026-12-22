import type { ClubDto, FixtureDto } from '@rivalry/shared';
import type { Locale } from './core';

/** Club names as fans say them: the stored Amharic name in Amharic, else the English name. */
export function clubName(club: Pick<ClubDto, 'name' | 'nameAm'> | null | undefined, fallback: string, locale: Locale) {
  if (!club) return fallback;
  return locale === 'am' && club.nameAm ? club.nameAm : club.name;
}

export function fixtureSides(f: Pick<FixtureDto, 'homeClub' | 'awayClub' | 'homeName' | 'awayName'>, locale: Locale) {
  return { home: clubName(f.homeClub, f.homeName, locale), away: clubName(f.awayClub, f.awayName, locale) };
}

const LEAGUES_AM: Record<string, string> = {
  'Ethiopian Premier League': 'የኢትዮጵያ ፕሪሚየር ሊግ',
  'Premier League': 'ፕሪሚየር ሊግ',
  'Ethiopian PL': 'የኢትዮጵያ ፕሪሚየር ሊግ',
};
export const leagueName = (name: string, locale: Locale) => (locale === 'am' ? (LEAGUES_AM[name] ?? name) : name);

/** Fixed informational texts the API sends with football data. */
const SERVER_TEXT_AM: Record<string, string> = {
  'Match data is temporarily unavailable from our provider.': 'የጨዋታ መረጃ ከአቅራቢያችን ለጊዜው አይገኝም።',
  'Match data has not been loaded yet.': 'የጨዋታ መረጃ ገና አልተጫነም።',
  'Some match data could not be refreshed; showing the last known information.': 'አንዳንድ የጨዋታ መረጃዎች ሊታደሱ አልቻሉም፤ የመጨረሻው የሚታወቀው መረጃ እየታየ ነው።',
};
export const serverText = (text: string | null | undefined, locale: Locale) => (text && locale === 'am' ? (SERVER_TEXT_AM[text] ?? text) : text);

/** The feed's "why you're seeing this" labels (fixed English from the API's ranking). */
export function feedReason(reason: string, t: import('./dict').AppMessages) {
  const r = t.post.reason;
  const fixed: Record<string, string> = {
    Trending: r.trending,
    'From fans of your club': r.fansOfClub,
    'About your club': r.aboutClub,
    'Rivalry banter': r.rivalry,
    'Your matchday': r.matchday,
    'Derby day': r.derbyDay,
  };
  if (fixed[reason]) return fixed[reason];
  if (reason.startsWith('You follow ')) return r.youFollow(reason.slice('You follow '.length));
  if (reason.startsWith('From ')) return r.from(reason.slice('From '.length));
  return reason;
}
