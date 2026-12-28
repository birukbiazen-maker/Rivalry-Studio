import { type FixtureDto, isPlayed, matchResult, type TeaseDto, type VideoFormat } from '@sceneai/shared';
import type { Locale } from '@/i18n/core';
import { pick } from '@/i18n/core';
import { dict } from '@/i18n/dict';
import { fixtureSides } from '@/i18n/data';

const HOUR = 3600_000;

/** Which side of a match this club is on; null when it isn't playing. */
export const sideOf = (f: Pick<FixtureDto, 'homeClub' | 'awayClub'>, clubId: string | null | undefined) => (clubId && f.homeClub?.id === clubId ? 'home' : clubId && f.awayClub?.id === clubId ? 'away' : null);

/**
 * The match the home page is about: for a day after the final whistle the one just played, unless
 * the next one is on or close; otherwise the next one.
 */
export function heroMatch(next: FixtureDto | undefined, last: FixtureDto | undefined, now = Date.now()): FixtureDto | undefined {
  if (!last || !isPlayed(last) || now - new Date(last.kickoffAt).getTime() > 26 * HOUR) return next;
  return next && (next.status !== 'SCHEDULED' || new Date(next.kickoffAt).getTime() - now < 3 * HOUR) ? next : last;
}

/** "Arsenal 2–1 Tottenham Hotspur" */
export function scoreLine(f: FixtureDto, locale: Locale) {
  const { home, away } = fixtureSides(f, locale);
  return `${home} ${f.homeScore}–${f.awayScore} ${away}`;
}

export interface MatchIdea {
  text: string;
  format: VideoFormat;
}

const FORMATS: Record<'won' | 'lost' | 'drawn' | 'before', [VideoFormat, VideoFormat, VideoFormat]> = {
  won: ['derby_roast', 'fan_chant', 'funny_story'],
  lost: ['football_comedy', 'fan_chant', 'reaction_video'],
  drawn: ['character_episode', 'fan_chant', 'cartoon_skit'],
  before: ['matchday_promo', 'fan_chant', 'derby_roast'],
};

/**
 * Three ideas for a video about this match, by how it went for the fan's club, in the video's
 * language. Null when there is nothing to go by: it is still on, it was called off, or the fan's
 * club isn't in it.
 */
export function matchIdeas(f: FixtureDto, clubId: string, language: Locale): MatchIdea[] | null {
  const side = sideOf(f, clubId);
  const mood = side && (f.status === 'SCHEDULED' ? 'before' : matchResult(f, side)?.outcome);
  if (!side || !mood) return null;
  const { home, away } = fixtureSides(f, language);
  const [club, rival] = side === 'home' ? [home, away] : [away, home];
  const what = mood === 'before' ? pick(dict, language).common.versus(home, away) : scoreLine(f, language);
  const words = pick(dict, language).videoNew.match[mood];
  return [words.first, words.chant, words.third].map((say, i) => ({ text: say(what, rival, club), format: FORMATS[mood][i]! }));
}

/** A guess and how the match ended: "Arsenal 3–0 Chelsea", "0–2". */
export function guessLines({ fixture: f, guess }: NonNullable<TeaseDto['worst']>, locale: Locale): [string, string] {
  const { home, away } = fixtureSides(f, locale);
  return [`${home} ${guess.homeScore}–${guess.awayScore} ${away}`, `${f.homeScore}–${f.awayScore}`];
}

/** Three ideas for a video for the friend who came last in a prediction league, in the video's language. */
export function teaseIdeas(t: TeaseDto, language: Locale): MatchIdea[] {
  const words = pick(dict, language).predictions.ideas;
  const name = t.friend.displayName;
  return [
    { text: t.worst ? words.guess(name, ...guessLines(t.worst, language)) : words.noGuess(name), format: 'derby_roast' },
    { text: words.news(name), format: 'character_episode' },
    { text: words.chant(name), format: 'fan_chant' },
  ];
}
