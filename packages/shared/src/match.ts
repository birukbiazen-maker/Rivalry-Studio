import type { FixtureDto } from './dto';

export type MatchOutcome = 'won' | 'lost' | 'drawn';

export interface MatchResult {
  outcome: MatchOutcome;
  /** The club's own goals first. */
  ours: number;
  theirs: number;
}

type Played = Pick<FixtureDto, 'status' | 'homeScore' | 'awayScore' | 'awarded'>;

/** Played to the final whistle, with a score: not a result decided at a desk, nor one still missing its goals. */
export const isPlayed = (f: Played): f is Played & { homeScore: number; awayScore: number } => f.status === 'FINISHED' && !f.awarded && f.homeScore !== null && f.awayScore !== null;

/** How a match went for one side; null until it has been played. */
export function matchResult(f: Played, side: 'home' | 'away'): MatchResult | null {
  if (!isPlayed(f)) return null;
  const [ours, theirs] = side === 'home' ? [f.homeScore, f.awayScore] : [f.awayScore, f.homeScore];
  return { outcome: ours > theirs ? 'won' : ours < theirs ? 'lost' : 'drawn', ours, theirs };
}

const MOST_GOALS = 15;
const FROM_AMHARIC = /(\d{1,2})\s*ለ\s*(\d{1,2})(?!\d)/g;
/** Not part of a longer row of numbers: a 4-4-2 or a date is no score. */
const FROM_DASH = /(?<![\d–—-])(\d{1,2})\s?[–—-]\s?(\d{1,2})(?![\d–—-])/g;

/** Scores named in a text, as "2–1" with the higher number first ("1-2" and "2 ለ 1" are the same result). */
export function scoresIn(text: string): string[] {
  const pairs = [...text.matchAll(FROM_DASH), ...text.matchAll(FROM_AMHARIC)].map((m) => [Number(m[1]), Number(m[2])]);
  // "50-50" and "20-30 minutes" are no football scores.
  return [...new Set(pairs.filter((p) => p.every((n) => n <= MOST_GOALS)).map((p) => p.sort((a, b) => b - a).join('–')))];
}
