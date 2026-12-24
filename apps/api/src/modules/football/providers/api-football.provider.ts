import { env } from '../../../config/env';
import { type FixtureStatus, type FootballProvider, FootballProviderError, type LeagueRef, type ProviderEvent, type ProviderFixture, type ProviderStanding, ymd } from './types';

const BASE = 'https://v3.football.api-sports.io';

const STATUS: Record<string, FixtureStatus> = {
  TBD: 'SCHEDULED', NS: 'SCHEDULED', '1H': 'LIVE', '2H': 'LIVE', ET: 'LIVE', BT: 'LIVE', P: 'LIVE', LIVE: 'LIVE', INT: 'LIVE', SUSP: 'LIVE',
  HT: 'HALFTIME', FT: 'FINISHED', AET: 'FINISHED', PEN: 'FINISHED', PST: 'POSTPONED', CANC: 'CANCELLED', ABD: 'CANCELLED', AWD: 'FINISHED', WO: 'FINISHED',
};

/**
 * API-Football (api-sports.io). Covers the Premier League and the Ethiopian
 * Premier League. Status: implemented; requires API_FOOTBALL_KEY — not
 * exercised against the live API here.
 */
export class ApiFootballProvider implements FootballProvider {
  readonly name = 'api-football';
  readonly label = 'API-Football';
  readonly isSample = false;

  supports(league: LeagueRef) {
    return league.externalIds[this.name] != null;
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE}${path}`, { headers: { 'x-apisports-key': env.API_FOOTBALL_KEY ?? '' }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 429 || res.status >= 500) throw new FootballProviderError(`api-football ${res.status}`, true);
    if (!res.ok) throw new FootballProviderError(`api-football ${res.status}`, false);
    const json = (await res.json()) as { errors?: unknown; response: T };
    const errors = json.errors && typeof json.errors === 'object' ? Object.values(json.errors as object) : [];
    if (errors.length) throw new FootballProviderError(`api-football error: ${JSON.stringify(json.errors)}`, false);
    return json.response;
  }

  async fixtures(league: LeagueRef, from: Date, to: Date): Promise<ProviderFixture[]> {
    type Row = {
      fixture: { id: number; date: string; status: { short: string; elapsed: number | null }; venue: { name: string | null } };
      teams: { home: { id: number; name: string }; away: { id: number; name: string } };
      goals: { home: number | null; away: number | null };
    };
    const rows = await this.get<Row[]>(`/fixtures?league=${league.externalIds[this.name]}&season=${league.season}&from=${ymd(from)}&to=${ymd(to)}`);
    return rows.map((r) => ({
      externalId: String(r.fixture.id),
      homeName: r.teams.home.name,
      awayName: r.teams.away.name,
      homeExternalId: String(r.teams.home.id),
      awayExternalId: String(r.teams.away.id),
      kickoffAt: new Date(r.fixture.date),
      status: STATUS[r.fixture.status.short] ?? 'SCHEDULED',
      minute: r.fixture.status.elapsed,
      homeScore: r.goals.home,
      awayScore: r.goals.away,
      awarded: ['AWD', 'WO'].includes(r.fixture.status.short),
      venue: r.fixture.venue?.name ?? null,
    }));
  }

  async standings(league: LeagueRef): Promise<ProviderStanding[]> {
    type Row = { league: { standings: { rank: number; team: { id: number; name: string }; points: number; goalsDiff: number; all: { played: number; win: number; draw: number; lose: number } }[][] } };
    const rows = await this.get<Row[]>(`/standings?league=${league.externalIds[this.name]}&season=${league.season}`);
    const table = rows[0]?.league.standings[0] ?? [];
    return table.map((t) => ({
      position: t.rank,
      teamName: t.team.name,
      teamExternalId: String(t.team.id),
      played: t.all.played,
      won: t.all.win,
      drawn: t.all.draw,
      lost: t.all.lose,
      goalDifference: t.goalsDiff,
      points: t.points,
    }));
  }

  async events(fixtureExternalId: string, homeExternalId: string | null): Promise<ProviderEvent[]> {
    type Row = { time: { elapsed: number }; team: { id: number }; player: { name: string | null }; type: string; detail: string | null };
    const rows = await this.get<Row[]>(`/fixtures/events?fixture=${fixtureExternalId}`);
    return rows.map((r, i) => ({
      externalId: `${fixtureExternalId}-${i}`,
      minute: r.time.elapsed,
      type: r.type.toLowerCase(),
      side: String(r.team.id) === homeExternalId ? 'home' : 'away',
      player: r.player?.name ?? null,
      detail: r.detail,
    }));
  }
}
