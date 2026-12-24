import { describe, expect, it } from 'vitest';
import { isPlayed, matchResult, scoresIn } from './match';

const f = (status: 'FINISHED' | 'LIVE' | 'POSTPONED', homeScore: number | null, awayScore: number | null, awarded = false) => ({ status, homeScore, awayScore, awarded });

describe('how a match went', () => {
  it('is told from each side', () => {
    expect(matchResult(f('FINISHED', 2, 1), 'home')).toEqual({ outcome: 'won', ours: 2, theirs: 1 });
    expect(matchResult(f('FINISHED', 2, 1), 'away')).toEqual({ outcome: 'lost', ours: 1, theirs: 2 });
    expect(matchResult(f('FINISHED', 0, 0), 'away')).toEqual({ outcome: 'drawn', ours: 0, theirs: 0 });
  });

  it('is unknown until the match has been played to the end', () => {
    for (const m of [f('LIVE', 2, 1), f('POSTPONED', null, null), f('FINISHED', null, null), f('FINISHED', 3, 0, true)]) {
      expect(isPlayed(m)).toBe(false);
      expect(matchResult(m, 'home')).toBeNull();
    }
  });
});

describe('scores in a text', () => {
  it('finds them in both languages, whichever side is named first', () => {
    expect(scoresIn('Full time: Arsenal 2–1 Spurs')).toEqual(['2–1']);
    expect(scoresIn('We lost 1-2. 1 - 2! And in Amharic: 2 ለ 1።')).toEqual(['2–1']);
    expect(scoresIn('አርሰናል 3 ለ 0 አሸነፈ፤ ያለፈው 1–1 ነበር')).toEqual(['1–1', '3–0']);
  });

  it('leaves other numbers alone', () => {
    for (const t of ['a 4-4-2 with no midfield', 'on 2026-12-26', 'a 50-50 challenge', '90 minutes, 2 goals', '20–30 excuses', 'በ18:00 ይጀምራል', '10ለምን']) expect(scoresIn(t), t).toEqual([]);
  });
});
