import { describe, expect, it } from 'vitest';
import { guessPoints, isWeek, rankTallies, shiftWeek, weekEnds, weekOf, weekRange } from './predictions';

const s = (homeScore: number, awayScore: number) => ({ homeScore, awayScore });
const t = (name: string, guesses: number, exact: number, right: number) => ({ name, guesses, exact, right });

describe('points for a guess', () => {
  it('gives 3 for the score, 1 for the right result, nothing otherwise', () => {
    expect(guessPoints(s(2, 1), s(2, 1))).toBe(3);
    expect(guessPoints(s(1, 0), s(3, 1))).toBe(1);
    expect(guessPoints(s(1, 1), s(0, 0))).toBe(1);
    expect(guessPoints(s(0, 0), s(0, 0))).toBe(3);
    expect(guessPoints(s(1, 2), s(2, 1))).toBe(0);
    expect(guessPoints(s(1, 1), s(2, 1))).toBe(0);
  });
});

describe('the week', () => {
  it('runs from Tuesday to Monday in Addis Ababa', () => {
    // 2026-12-22 is a Tuesday; it begins there at 21:00 UTC on Monday.
    expect(weekOf('2026-12-21T20:59:59Z')).toBe('2026-12-15');
    expect(weekOf('2026-12-21T21:00:00Z')).toBe('2026-12-22');
    expect(weekOf('2026-12-26T15:00:00Z')).toBe('2026-12-22');
    expect(weekOf('2026-12-28T20:00:00Z')).toBe('2026-12-22');
    expect(weekOf('2026-12-28T21:00:00Z')).toBe('2026-12-29');
    const { from, to } = weekRange('2026-12-22');
    expect([from.toISOString(), to.toISOString()]).toEqual(['2026-12-21T21:00:00.000Z', '2026-12-28T21:00:00.000Z']);
    expect([shiftWeek('2026-12-29', 1), shiftWeek('2026-03-03', -1)]).toEqual(['2027-01-05', '2026-02-24']);
  });

  it('knows a week from any other date', () => {
    expect(isWeek('2026-12-22')).toBe(true);
    for (const bad of ['2026-12-23', '2026-13-01', '2026-12-22T00:00', '', 'week', '2026-02-31']) expect(isWeek(bad)).toBe(false);
  });
});

describe('the table', () => {
  it('puts points first, then exact scores, and shares a place only when both are level', () => {
    const rows = rankTallies([t('three results', 5, 0, 3), t('one exact', 5, 1, 1), t('nothing', 5, 0, 0), t('another exact', 2, 1, 1), t('best', 5, 2, 3)]);
    expect(rows.map((r) => [r.name, r.rank, r.points])).toEqual([
      ['best', 1, 7],
      ['one exact', 2, 3],
      ['another exact', 2, 3],
      ['three results', 4, 3],
      ['nothing', 5, 0],
    ]);
  });

  it('names the first and the last of those who guessed', () => {
    const ends = weekEnds([t('a', 3, 1, 2), t('b', 3, 0, 1), t('c', 3, 0, 1), t('stayed away', 0, 0, 0)])!;
    expect(ends.first.map((r) => r.name)).toEqual(['a']);
    expect(ends.last.map((r) => r.name)).toEqual(['b', 'c']);
  });

  it('has no winner when nobody can be last', () => {
    expect(weekEnds([])).toBeNull();
    expect(weekEnds([t('alone', 3, 1, 1), t('stayed away', 0, 0, 0)])).toBeNull();
    expect(weekEnds([t('a', 3, 0, 0), t('b', 3, 0, 0)])).toBeNull();
  });
});
