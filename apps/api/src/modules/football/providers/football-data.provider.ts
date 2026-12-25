import { env } from '../../../config/env';
import { type FixtureStatus, type FootballProvider, FootballProviderError, type LeagueRef, type ProviderEvent, type ProviderFixture, type ProviderStanding, ymd } from './types';

const BASE = 'https://api.football-data.org/v4';
const STATUS: Record<string, FixtureStatus> = {
  SCHEDULED: 'SCHEDULED', TIMED: 'SCHEDULED', IN_PLAY: 'LIVE', PAUSED: 'HALFTIME', FINISHED: 'FINISHED', AWARDED: 'FINISHED',
  POSTPONED: 'POSTPONED', SUSPENDED: 'POSTPONED', CANCELLED: 'CANCELLED',
};

/**
 * football-data.org v4. Free tier covers the Premier League (not Ethiopia).
 * Status: implemented; requires FOOTBALL_DATA_KEY — not exercised against the live API here.
 */
export class FootballDataProvider implements FootballProvider {
  readonly name = 'football-data';
  readonly label = 'football-data.org';
  readonly isSample = false;

  supports(league: LeagueRef) {
    return league.externalIds[this.name] != null;
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE}${path}`, { headers: { 'X-Auth-Token': env.FOOTBALL_DATA_KEY ?? '' }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 429 || res.status >= 500) throw new FootballProviderError(`football-data ${res.status}`, true);
    if (!res.ok) throw new FootballProviderError(`football-data ${res.status}`, false);
    return (await res.json()) as T;
  }

  async fixtures(league: LeagueRef, from: Date, to: Date): Promise<ProviderFixture[]> {
    type M = {
      id: number;
      utcDate: string;
      status: string;
      minute?: number | null;
      venue?: string | null;
      homeTeam: { id: number; name: string };
      awayTeam: { id: number; name: string };
      score: { fullTime: { home: number | null; away: number | null } };
    };
    const json = await this.get<{ matches: M[] }>(`/competitions/${league.externalIds[this.name]}/matches?dateFrom=${ymd(from)}&dateTo=${ymd(to)}`);
    return json.matches.map((m) => ({
      externalId: String(m.id),
      homeName: m.homeTeam.name,
      awayName: m.awayTeam.name,
      homeExternalId: String(m.homeTeam.id),
      awayExternalId: String(m.awayTeam.id),
      kickoffAt: new Date(m.utcDate),
      status: STATUS[m.status] ?? 'SCHEDULED',
      minute: m.minute ?? null,
      homeScore: m.score.fullTime.home,
      awayScore: m.score.fullTime.away,
      awarded: m.status === 'AWARDED',
      venue: m.venue ?? null,
    }));
  }

  async standings(league: LeagueRef): Promise<ProviderStanding[]> {
    type T = { position: number; team: { id: number; name: string }; playedGames: number; won: number; draw: number; lost: number; points: number; goalDifference: number };
    const json = await this.get<{ standings: { type: string; table: T[] }[] }>(`/competitions/${league.externalIds[this.name]}/standings`);
    const total = json.standings.find((s) => s.type === 'TOTAL') ?? json.standings[0];
    return (total?.table ?? []).map((t) => ({
      position: t.position,
      teamName: t.team.name,
      teamExternalId: String(t.team.id),
      played: t.playedGames,
      won: t.won,
      drawn: t.draw,
      lost: t.lost,
      goalDifference: t.goalDifference,
      points: t.points,
    }));
  }

  async events(): Promise<ProviderEvent[]> {
    // Match events need a paid football-data.org tier; report none rather than invent.
    return [];
  }
}
