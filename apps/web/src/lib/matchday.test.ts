import { scoresIn, type ClubDto, type FixtureDto, type TeaseDto } from '@sceneai/shared';
import { describe, expect, it } from 'vitest';
import { dayRange } from '@/i18n/format';
import { heroMatch, matchIdeas, teaseIdeas } from './matchday';

const club = (id: string, name: string, nameAm: string) => ({ id, name, nameAm }) as ClubDto;
const now = Date.parse('2026-12-26T20:00:00Z');
const fixture = (over: Partial<FixtureDto> = {}) =>
  ({ id: 'f', status: 'FINISHED', awarded: false, homeScore: 2, awayScore: 1, homeClub: club('a', 'Arsenal', 'አርሰናል'), awayClub: club('t', 'Spurs', 'ስፐርስ'), homeName: 'Arsenal', awayName: 'Spurs', kickoffAt: '2026-12-26T15:00:00Z', ...over }) as FixtureDto;

describe('the match on the home page', () => {
  const last = fixture();
  const next = (hours: number, status: FixtureDto['status'] = 'SCHEDULED') => fixture({ id: 'n', status, homeScore: null, awayScore: null, kickoffAt: new Date(now + hours * 3600_000).toISOString() });

  it('is the one just played, for a day', () => {
    expect(heroMatch(next(72), last, now)).toBe(last);
    expect(heroMatch(undefined, last, now)).toBe(last);
    const later = next(72);
    expect(heroMatch(later, last, now + 24 * 3600_000)).toBe(later);
  });

  it('is the next one when that is on or close, or nothing was played', () => {
    for (const n of [next(2), next(-1, 'LIVE'), next(-1, 'HALFTIME')]) expect(heroMatch(n, last, now)).toBe(n);
    const n = next(72);
    expect(heroMatch(n, fixture({ awarded: true }), now)).toBe(n);
    expect(heroMatch(n, undefined, now)).toBe(n);
    expect(heroMatch(undefined, undefined, now)).toBeUndefined();
  });
});

describe('ideas for a video about a match', () => {
  it('fit how it went for the fan’s club, with the real score, in the language of the video', () => {
    const won = matchIdeas(fixture(), 'a', 'en')!;
    expect(won[0]).toEqual({ text: expect.stringMatching(/^Full time: Arsenal 2–1 Spurs! .+ Spurs fans/), format: 'derby_roast' });
    const lost = matchIdeas(fixture(), 't', 'en')!;
    expect(lost[0]!.text).toMatch(/^Arsenal 2–1 Spurs\. We lost, .+ excuses/);
    expect(lost[2]!.text).toMatch(/^Our Spurs fan/);
    const drawn = matchIdeas(fixture({ homeScore: 0, awayScore: 0 }), 't', 'en')!;
    expect(drawn[0]).toEqual({ text: 'Arsenal 0–0 Spurs: fans of Spurs and Arsenal argue over coffee about who really won.', format: 'character_episode' });
    for (const lang of ['en', 'am'] as const) {
      for (const id of ['a', 't']) {
        const three = matchIdeas(fixture(), id, lang)!;
        expect(three.map((i) => scoresIn(i.text))).toEqual([['2–1'], ['2–1'], ['2–1']]);
        expect(three.filter((i) => i.format === 'fan_chant')).toHaveLength(1);
        for (const i of three) expect(i.text.length).toBeLessThan(400);
      }
    }
    expect(matchIdeas(fixture(), 'a', 'am')![0]!.text).toContain('አርሰናል 2–1 ስፐርስ');
  });

  it('look forward before kick-off, without any score', () => {
    const three = matchIdeas(fixture({ status: 'SCHEDULED', homeScore: null, awayScore: null }), 't', 'en')!;
    expect(three[0]).toEqual({ text: expect.stringMatching(/^Arsenal v Spurs: the whole city/), format: 'matchday_promo' });
    expect(three.flatMap((i) => scoresIn(i.text))).toEqual([]);
  });

  it('are the usual ones when there is no result to go by', () => {
    for (const f of [fixture({ status: 'LIVE' }), fixture({ status: 'POSTPONED' }), fixture({ status: 'CANCELLED' }), fixture({ awarded: true }), fixture({ homeScore: null })]) expect(matchIdeas(f, 'a', 'en')).toBeNull();
    expect(matchIdeas(fixture(), 'somebody-else', 'en')).toBeNull();
    expect(matchIdeas(fixture(), '', 'en')).toBeNull();
  });
});

describe('ideas for whoever came last in a prediction league', () => {
  const tease = (worst: TeaseDto['worst']) => ({ league: 'Office', friend: { displayName: 'Sara' }, myPoints: 5, theirPoints: 0, worst }) as TeaseDto;

  it('state the guess they made and how the match ended, and no other score', () => {
    const [guess, ...others] = teaseIdeas(tease({ fixture: fixture(), guess: { homeScore: 0, awayScore: 3 } }), 'en');
    expect(guess).toEqual({ text: 'Sara guessed Arsenal 0–3 Spurs. It ended 2–1. Even the coffee cup is laughing.', format: 'derby_roast' });
    expect(teaseIdeas(tease({ fixture: fixture(), guess: { homeScore: 0, awayScore: 3 } }), 'am')[0]!.text).toContain('አርሰናል 0–3 ስፐርስ');
    for (const i of [...others, ...teaseIdeas(tease(null), 'en'), ...teaseIdeas(tease(null), 'am')]) {
      expect(i.text).toContain('Sara');
      expect(scoresIn(i.text)).toEqual([]);
    }
  });
});

it('a week is named by its days in Addis Ababa', () => {
  // Tuesday 00:00 to Monday 23:59 there, which is still the day before in London.
  expect(dayRange('2026-12-21T21:00:00.000Z', '2026-12-28T20:59:59.999Z', 'en')).toBe('22 Dec – 28 Dec');
});
