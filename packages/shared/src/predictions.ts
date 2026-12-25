/**
 * Prediction leagues: friends guess the scores, and a table shows who knows their football.
 * One guess per match counts in every league its fan is in. For fun only: no stakes, no prizes,
 * and these points are not SceneAi points.
 */

/** The exact score, or only who won (or that nobody did). */
export const PREDICTION_POINTS = { exact: 3, result: 1 } as const;
export const MAX_PREDICTED_GOALS = 15;
export const MAX_LEAGUE_NAME = 40;
export const MAX_LEAGUE_MEMBERS = 50;
/** Prediction leagues one fan can be in. */
export const MAX_PREDICTION_LEAGUES = 20;
/** How long after a week's end a video can still be made about who came last in it. */
export const TEASE_DAYS = 14;

export interface ScoreGuess {
  homeScore: number;
  awayScore: number;
}

/** What a guess is worth once the match has been played. */
export function guessPoints(guess: ScoreGuess, result: ScoreGuess): number {
  if (guess.homeScore === result.homeScore && guess.awayScore === result.awayScore) return PREDICTION_POINTS.exact;
  return Math.sign(guess.homeScore - guess.awayScore) === Math.sign(result.homeScore - result.awayScore) ? PREDICTION_POINTS.result : 0;
}

/* The week runs from Tuesday to Monday in Addis Ababa (UTC+3 all year), so a round and its Monday-night match stay together. */
const ADDIS_MS = 3 * 3600_000;
const DAY_MS = 86_400_000;

/** The week a moment falls in, named by its Tuesday: "2026-12-22". */
export function weekOf(at: Date | string): string {
  const local = new Date(new Date(at).getTime() + ADDIS_MS);
  return new Date(local.getTime() - ((local.getUTCDay() + 5) % 7) * DAY_MS).toISOString().slice(0, 10);
}

/** From the first moment of the week up to, not including, the first of the next one. */
export function weekRange(week: string): { from: Date; to: Date } {
  const from = new Date(Date.parse(`${week}T00:00:00Z`) - ADDIS_MS);
  return { from, to: new Date(from.getTime() + 7 * DAY_MS) };
}

export const shiftWeek = (week: string, weeks: number) => new Date(Date.parse(`${week}T00:00:00Z`) + weeks * 7 * DAY_MS).toISOString().slice(0, 10);

/** A real week's name, not just any date. */
export function isWeek(week: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || Number.isNaN(Date.parse(`${week}T00:00:00Z`))) return false;
  return weekOf(weekRange(week).from) === week;
}

export interface Tally {
  /** Matches guessed in time that have been played. */
  guesses: number;
  exact: number;
  /** Exact scores included. */
  right: number;
}

export const tallyPoints = (t: Tally) => t.exact * PREDICTION_POINTS.exact + (t.right - t.exact) * PREDICTION_POINTS.result;

/** The table: most points first, then most exact scores. Whoever is level on both shares the place. */
export function rankTallies<T extends Tally>(rows: T[]): (T & { rank: number; points: number })[] {
  const sorted = rows.map((r) => ({ ...r, points: tallyPoints(r), rank: 0 })).sort((a, b) => b.points - a.points || b.exact - a.exact);
  sorted.forEach((r, i) => {
    const above = sorted[i - 1];
    r.rank = above && above.points === r.points && above.exact === r.exact ? above.rank : i + 1;
  });
  return sorted;
}

/**
 * Who won a week and who came last, among those who guessed. Null when there is no such thing:
 * fewer than two played, or all of them finished level.
 */
export function weekEnds<T extends Tally>(rows: T[]): { first: (T & { rank: number; points: number })[]; last: (T & { rank: number; points: number })[] } | null {
  const table = rankTallies(rows.filter((r) => r.guesses > 0));
  const bottom = table[table.length - 1];
  if (!bottom || bottom.rank === 1) return null;
  return { first: table.filter((r) => r.rank === 1), last: table.filter((r) => r.rank === bottom.rank) };
}
