export type FixtureStatus = 'SCHEDULED' | 'LIVE' | 'HALFTIME' | 'FINISHED' | 'POSTPONED' | 'CANCELLED';

export interface LeagueRef {
  slug: string;
  externalIds: Record<string, string | number>;
  season: string;
}

export interface ProviderFixture {
  externalId: string;
  homeName: string;
  awayName: string;
  homeExternalId: string | null;
  awayExternalId: string | null;
  kickoffAt: Date;
  status: FixtureStatus;
  minute: number | null;
  homeScore: number | null;
  awayScore: number | null;
  /** Decided without being played out (a walkover, points awarded). */
  awarded?: boolean;
  venue: string | null;
}

export interface ProviderStanding {
  position: number;
  teamName: string;
  teamExternalId: string | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalDifference: number;
  points: number;
}

export interface ProviderEvent {
  externalId: string;
  minute: number;
  type: string;
  side: 'home' | 'away';
  player: string | null;
  detail: string | null;
}

export interface FootballProvider {
  /** Key used in externalIds maps and Fixture.provider. */
  readonly name: string;
  readonly label: string;
  readonly isSample: boolean;
  supports(league: LeagueRef): boolean;
  fixtures(league: LeagueRef, from: Date, to: Date): Promise<ProviderFixture[]>;
  standings(league: LeagueRef): Promise<ProviderStanding[]>;
  events(fixtureExternalId: string, homeExternalId: string | null): Promise<ProviderEvent[]>;
}

export class FootballProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export const ymd = (d: Date) => d.toISOString().slice(0, 10);
