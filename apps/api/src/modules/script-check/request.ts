import { matchResult, sceneCountFor } from '@sceneai/shared';
import { ETHIOPIAN_CLUBS, PREMIER_LEAGUE_CLUBS } from '../../seed/reference';
import type { DevClub } from '../ai/text/dev.provider';
import { type ContextFact, fixtureFact, type PlayedMatch, resultFact } from '../football/football.service';
import { pointsFact, type TeasedFriend, worstGuessFact } from '../predictions/tease';
import type { ScriptRequest } from '../studio/script-writer';
import type { ScriptCase } from './cases';

const CLUBS = new Map([...ETHIOPIAN_CLUBS.map((c) => ({ ...c, league: 'Ethiopian Premier League' })), ...PREMIER_LEAGUE_CLUBS.map((c) => ({ ...c, league: 'Premier League' }))].map((c) => [c.slug, c]));

function club(slug: string) {
  const c = CLUBS.get(slug);
  if (!c) throw new Error(`unknown club ${slug}`);
  return c;
}

const forWriter = (c: ReturnType<typeof club>): DevClub => ({ name: c.name, nameAm: c.nameAm, shortName: c.shortName, nickname: c.nickname ?? null, nicknameAm: c.nicknameAm ?? null, stadium: c.stadium ?? null });

const SOURCE = 'Made up for the script check';

/** What the writer is told for a case: the same a fan's request becomes (VideoService.create). */
export function scriptRequest(c: ScriptCase): ScriptRequest {
  const [ours, theirs] = [club(c.club), club(c.rival)];
  const facts: ContextFact[] = [];
  const fact = (id: string, text: string) => facts.push({ id, text, source: SOURCE, retrievedAt: null });

  let played: PlayedMatch | null = null;
  if (c.result) {
    const [home, away] = c.result.home === 'club' ? [ours, theirs] : [theirs, ours];
    const [homeScore, awayScore] = c.result.score;
    fact('F1', fixtureFact(home.name, away.name, home.league, 'Sat 5 Sept, 16:00', null));
    fact('F2', resultFact(home.name, homeScore, awayScore, away.name));
    const how = matchResult({ status: 'FINISHED', awarded: false, homeScore, awayScore }, c.result.home === 'club' ? 'home' : 'away')!;
    played = { home: { name: home.name, nameAm: home.nameAm }, away: { name: away.name, nameAm: away.nameAm }, homeScore, awayScore, outcome: how.outcome, factId: 'F2' };
  }

  let teased: TeasedFriend | null = null;
  if (c.friend) {
    const { league, me, friend, points, guess, ended } = c.friend;
    fact('L1', pointsFact({ league, days: '8 September to 14 September', me, myPoints: points[0], friend, theirPoints: points[1] }));
    fact('L2', worstGuessFact({ friend, home: ours.name, away: theirs.name, guess, result: ended }));
    teased = { league, me, friend, myPoints: points[0], theirPoints: points[1], worst: { home: { name: ours.name, nameAm: ours.nameAm }, away: { name: theirs.name, nameAm: theirs.nameAm }, guess, result: ended }, factIds: ['L1', 'L2'] };
  }

  return {
    idea: c.idea,
    format: c.format,
    durationSec: c.durationSec,
    language: c.language,
    humorStyle: c.humorStyle,
    club: forWriter(ours),
    rival: forWriter(theirs),
    facts,
    played,
    answering: c.answering ?? null,
    teased,
    sceneCount: sceneCountFor(c.durationSec, c.format),
  };
}
