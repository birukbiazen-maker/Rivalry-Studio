import { Injectable } from '@nestjs/common';
import { type DataSource, type FixtureDto, type FixturesResponse, isPlayed, type LeagueDto, type MatchOutcome, matchResult, type StandingRowDto } from '@sceneai/shared';
import { env, isProd } from '../../config/env';
import { notFound } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { addDays } from '../../common/time';
import type { Club, Fixture, League, Prisma } from '../../generated/prisma/client';
import { clubDto, clubInclude, type ClubWithLeague } from './club.mapper';
import { ApiFootballProvider } from './providers/api-football.provider';
import { FootballDataProvider } from './providers/football-data.provider';
import { SampleFootballProvider } from './providers/sample.provider';
import type { FootballProvider, LeagueRef } from './providers/types';

const STALE_AFTER_MS = 30 * 60 * 1000;
/** From kick-off to the end of the longest match: extra time, stoppages and a late start included. */
export const LONGEST_MATCH_MS = 3.5 * 3600_000;
const fixtureInclude = { league: true, homeClub: { include: clubInclude }, awayClub: { include: clubInclude } } satisfies Prisma.FixtureInclude;
type FixtureRow = Fixture & { league: League; homeClub: ClubWithLeague | null; awayClub: ClubWithLeague | null };

export interface ContextFact {
  id: string;
  text: string;
  source: string;
  retrievedAt: string | null;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|afc|sc|cf|city|united|utd)\b/g, (m) => (m === 'utd' ? 'united' : m))
    .replace(/[^a-z0-9]/g, '');

@Injectable()
export class FootballService {
  readonly provider: FootballProvider;

  constructor(private readonly prisma: PrismaService) {
    this.provider =
      env.FOOTBALL_PROVIDER === 'api-football'
        ? new ApiFootballProvider()
        : env.FOOTBALL_PROVIDER === 'football-data'
          ? new FootballDataProvider()
          : new SampleFootballProvider(async () => {
              const clubs = await this.prisma.club.findMany({ where: { active: true }, include: { league: true } });
              return clubs.map((c) => ({ externalId: c.slug, name: c.name, leagueSlug: c.league.slug, stadium: c.stadium }));
            });
    if (this.provider.isSample && isProd) throw new Error('Sample football data cannot run in production');
  }

  private leagueRef(l: League): LeagueRef {
    return { slug: l.slug, externalIds: l.externalIds as Record<string, string | number>, season: l.season ?? env.FOOTBALL_SEASON };
  }

  private async clubMatcher() {
    const clubs = await this.prisma.club.findMany();
    const byExt = new Map<string, Club>();
    const byName = new Map<string, Club>();
    for (const c of clubs) {
      const ext = (c.externalIds as Record<string, string | number>)[this.provider.name];
      if (ext != null) byExt.set(String(ext), c);
      if (this.provider.isSample) byExt.set(c.slug, c);
      byName.set(norm(c.name), c);
    }
    return (extId: string | null, name: string) => (extId ? byExt.get(extId) : undefined) ?? byName.get(norm(name)) ?? null;
  }

  private async recordSync(resource: string, ok: boolean, message: string | null) {
    const key = `${this.provider.name}:${resource}`;
    const now = new Date();
    await this.prisma.providerSync.upsert({
      where: { key },
      create: { key, provider: this.provider.name, resource, status: ok ? 'ok' : 'error', message, lastAttemptAt: now, lastSuccessAt: ok ? now : null },
      update: { status: ok ? 'ok' : 'error', message, lastAttemptAt: now, ...(ok ? { lastSuccessAt: now } : {}) },
    });
  }

  /** One league's matches in a period, from the provider into the cache table; the error's text when that failed. */
  private async syncFixtures(league: League, match: Awaited<ReturnType<FootballService['clubMatcher']>>, from: Date, to: Date): Promise<{ count: number; error: string | null }> {
    const now = new Date();
    let count = 0;
    try {
      for (const f of await this.provider.fixtures(this.leagueRef(league), from, to)) {
        const home = match(f.homeExternalId, f.homeName);
        const away = match(f.awayExternalId, f.awayName);
        const data = {
          leagueId: league.id,
          homeClubId: home?.id ?? null,
          awayClubId: away?.id ?? null,
          homeName: home?.name ?? f.homeName,
          awayName: away?.name ?? f.awayName,
          kickoffAt: f.kickoffAt,
          status: f.status,
          minute: f.minute,
          homeScore: f.homeScore,
          awayScore: f.awayScore,
          awarded: f.awarded ?? false,
          venue: f.venue,
          isSample: this.provider.isSample,
          retrievedAt: now,
        };
        await this.prisma.fixture.upsert({
          where: { provider_externalId: { provider: this.provider.name, externalId: f.externalId } },
          create: { provider: this.provider.name, externalId: f.externalId, ...data },
          update: data,
        });
        count++;
      }
      await this.recordSync(`fixtures:${league.slug}`, true, null);
      return { count, error: null };
    } catch (err) {
      const error = (err as Error).message;
      await this.recordSync(`fixtures:${league.slug}`, false, error.slice(0, 300));
      logger.warn({ err, league: league.slug }, 'fixture sync failed');
      return { count, error };
    }
  }

  /**
   * Between the full syncs: only the leagues with a match under way, and only today's matches (one
   * request each), so the score is fresh and the final whistle is known within minutes.
   */
  async syncLive(now = new Date()): Promise<{ leagues: number; fixtures: number }> {
    const leagues = await this.prisma.league.findMany({
      where: {
        active: true,
        fixtures: { some: { provider: this.provider.name, kickoffAt: { lte: now, gte: new Date(now.getTime() - LONGEST_MATCH_MS) }, status: { in: ['SCHEDULED', 'LIVE', 'HALFTIME'] } } },
      },
    });
    const playing = leagues.filter((l) => this.provider.supports(this.leagueRef(l)));
    if (!playing.length) return { leagues: 0, fixtures: 0 };
    const match = await this.clubMatcher();
    let fixtures = 0;
    // From the day the match began (it may end after midnight), to a day later: not every provider counts the last day.
    for (const l of playing) fixtures += (await this.syncFixtures(l, match, new Date(now.getTime() - LONGEST_MATCH_MS), addDays(now, 1))).count;
    return { leagues: playing.length, fixtures };
  }

  /** Pulls fixtures (−7d…+21d, or from further back) and standings for every supported league into the cache tables. */
  async sync(daysBack = 7): Promise<{ fixtures: number; standings: number; errors: string[] }> {
    const leagues = await this.prisma.league.findMany({ where: { active: true } });
    const match = await this.clubMatcher();
    const now = new Date();
    let fixtures = 0;
    let standings = 0;
    const errors: string[] = [];
    for (const league of leagues) {
      const ref = this.leagueRef(league);
      if (!this.provider.supports(ref)) continue;
      const matches = await this.syncFixtures(league, match, addDays(now, -daysBack), addDays(now, 21));
      fixtures += matches.count;
      if (matches.error) errors.push(`${league.slug} fixtures: ${matches.error}`);
      try {
        const table = await this.provider.standings(ref);
        const season = ref.season;
        await this.prisma.$transaction(async (tx) => {
          await tx.standing.deleteMany({ where: { leagueId: league.id, provider: this.provider.name, season } });
          if (table.length) {
            await tx.standing.createMany({
              data: table.map((t) => ({
                leagueId: league.id,
                provider: this.provider.name,
                season,
                position: t.position,
                clubId: match(t.teamExternalId, t.teamName)?.id ?? null,
                teamName: t.teamName,
                played: t.played,
                won: t.won,
                drawn: t.drawn,
                lost: t.lost,
                goalDifference: t.goalDifference,
                points: t.points,
                isSample: this.provider.isSample,
                retrievedAt: now,
              })),
            });
          }
        });
        standings += table.length;
        await this.recordSync(`standings:${league.slug}`, true, null);
      } catch (err) {
        errors.push(`${league.slug} standings: ${(err as Error).message}`);
        await this.recordSync(`standings:${league.slug}`, false, (err as Error).message.slice(0, 300));
      }
    }
    metrics.inc('football_sync_total', { provider: this.provider.name, result: errors.length ? 'partial' : 'ok' });
    return { fixtures, standings, errors };
  }

  async source(resource: string, retrievedAt: Date | null): Promise<DataSource> {
    return {
      provider: this.provider.name,
      label: this.provider.label,
      retrievedAt: retrievedAt?.toISOString() ?? null,
      isSample: this.provider.isSample,
      stale: !retrievedAt || Date.now() - retrievedAt.getTime() > STALE_AFTER_MS,
    };
  }

  private async toDto(f: FixtureRow): Promise<FixtureDto> {
    return {
      id: f.id,
      leagueId: f.leagueId,
      leagueName: f.league.name,
      kickoffAt: f.kickoffAt.toISOString(),
      status: f.status,
      minute: f.minute,
      homeClub: f.homeClub ? clubDto(f.homeClub) : null,
      awayClub: f.awayClub ? clubDto(f.awayClub) : null,
      homeName: f.homeName,
      awayName: f.awayName,
      homeScore: f.homeScore,
      awayScore: f.awayScore,
      awarded: f.awarded,
      venue: f.venue,
      source: {
        provider: f.provider,
        label: f.isSample ? 'Sample data (development only)' : f.provider === 'api-football' ? 'API-Football' : f.provider === 'football-data' ? 'football-data.org' : f.provider,
        retrievedAt: f.retrievedAt.toISOString(),
        isSample: f.isSample,
        stale: Date.now() - f.retrievedAt.getTime() > STALE_AFTER_MS && (f.status === 'LIVE' || f.status === 'HALFTIME' || f.kickoffAt > new Date()),
      },
    };
  }

  fixtureDto(f: FixtureRow) {
    return this.toDto(f);
  }

  async fixtures(q: { clubId?: string; leagueId?: string; window?: 'upcoming' | 'recent' | 'live' | 'all'; limit?: number }): Promise<FixturesResponse> {
    const now = new Date();
    const where: Prisma.FixtureWhereInput = { provider: this.provider.name };
    if (q.leagueId) where.leagueId = q.leagueId;
    if (q.clubId) where.OR = [{ homeClubId: q.clubId }, { awayClubId: q.clubId }];
    if (q.window === 'upcoming') Object.assign(where, { kickoffAt: { gte: addDays(now, -0.1) }, status: { in: ['SCHEDULED', 'LIVE', 'HALFTIME'] } });
    if (q.window === 'recent') Object.assign(where, { status: 'FINISHED' });
    if (q.window === 'live') Object.assign(where, { status: { in: ['LIVE', 'HALFTIME'] } });
    const rows = await this.prisma.fixture.findMany({
      where,
      include: fixtureInclude,
      orderBy: { kickoffAt: q.window === 'recent' ? 'desc' : 'asc' },
      take: Math.min(q.limit ?? 20, 60),
    });
    const syncs = await this.prisma.providerSync.findMany({ where: { provider: this.provider.name, resource: { startsWith: 'fixtures:' } } });
    const lastSuccess = syncs.map((s) => s.lastSuccessAt).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;
    const source = await this.source('fixtures', lastSuccess);
    if (!lastSuccess && !rows.length) {
      return {
        fixtures: [],
        availability: 'unavailable',
        message: syncs[0]?.message ? 'Match data is temporarily unavailable from our provider.' : 'Match data has not been loaded yet.',
        source,
      };
    }
    const failing = syncs.some((s) => s.status === 'error');
    return {
      fixtures: await Promise.all(rows.map((r) => this.toDto(r))),
      availability: 'available',
      message: failing ? 'Some match data could not be refreshed; showing the last known information.' : null,
      source,
    };
  }

  async fixture(id: string) {
    const f = await this.prisma.fixture.findUnique({ where: { id }, include: { ...fixtureInclude, events: { orderBy: { minute: 'asc' } } } });
    if (!f) throw notFound('That match');
    return { ...(await this.toDto(f)), events: f.events.map((e) => ({ id: e.id, minute: e.minute, type: e.type, side: e.side, player: e.player, detail: e.detail })) };
  }

  async leagues(): Promise<(LeagueDto & { clubCount: number })[]> {
    const leagues = await this.prisma.league.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' }, include: { _count: { select: { clubs: true } } } });
    return leagues.map((l) => ({ id: l.id, slug: l.slug, name: l.name, country: l.country, season: l.season, clubCount: l._count.clubs }));
  }

  async clubs(leagueId?: string) {
    const clubs = await this.prisma.club.findMany({ where: { active: true, ...(leagueId ? { leagueId } : {}) }, include: clubInclude, orderBy: [{ league: { sortOrder: 'asc' } }, { name: 'asc' }] });
    return clubs.map(clubDto);
  }

  async club(slug: string) {
    const c = await this.prisma.club.findUnique({ where: { slug }, include: clubInclude });
    if (!c) throw notFound('That club');
    return { ...clubDto(c), stadium: c.stadium, founded: c.founded };
  }

  async standings(leagueId: string): Promise<{ rows: StandingRowDto[]; source: DataSource; availability: 'available' | 'unavailable' }> {
    const league = await this.prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) throw notFound('That league');
    const rows = await this.prisma.standing.findMany({
      where: { leagueId, provider: this.provider.name, season: this.leagueRef(league).season },
      include: { club: { include: clubInclude } },
      orderBy: { position: 'asc' },
    });
    const source = await this.source('standings', rows[0]?.retrievedAt ?? null);
    return {
      availability: rows.length ? 'available' : 'unavailable',
      source: { ...source, stale: source.stale && rows.length > 0 },
      rows: rows.map((r) => ({
        position: r.position,
        club: r.club ? clubDto(r.club) : null,
        teamName: r.teamName,
        played: r.played,
        won: r.won,
        drawn: r.drawn,
        lost: r.lost,
        goalDifference: r.goalDifference,
        points: r.points,
      })),
    };
  }

  /** The match, if it has been played to the end; null before that. */
  async played(fixtureId: string, clubId: string | null): Promise<PlayedMatch | null> {
    const f = await this.prisma.fixture.findUnique({ where: { id: fixtureId }, include: fixtureInclude });
    if (!f || !isPlayed(f)) return null;
    const side = clubId && clubId === f.homeClubId ? 'home' : clubId && clubId === f.awayClubId ? 'away' : null;
    return {
      home: { name: f.homeName, nameAm: f.homeClub?.nameAm ?? null },
      away: { name: f.awayName, nameAm: f.awayClub?.nameAm ?? null },
      homeScore: f.homeScore,
      awayScore: f.awayScore,
      outcome: side ? matchResult(f, side)!.outcome : null,
      factId: 'F2',
    };
  }

  /**
   * Verified facts the AI may reference. Every fact carries its source and
   * retrieval time; anything not in this list must be treated as fiction.
   */
  async contextFacts(fixtureId: string): Promise<ContextFact[]> {
    const f = await this.prisma.fixture.findUnique({ where: { id: fixtureId }, include: fixtureInclude });
    if (!f) throw notFound('That match');
    const src = f.isSample ? 'Sample data (development only)' : f.provider;
    const at = f.retrievedAt.toISOString();
    const kickoff = f.kickoffAt.toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const facts: ContextFact[] = [{ id: 'F1', text: fixtureFact(f.homeName, f.awayName, f.league.name, kickoff, f.venue), source: src, retrievedAt: at }];
    if (f.status === 'FINISHED' && f.homeScore != null && f.awayScore != null) {
      facts.push({ id: 'F2', text: resultFact(f.homeName, f.homeScore, f.awayScore, f.awayName, f.awarded), source: src, retrievedAt: at });
    } else if ((f.status === 'LIVE' || f.status === 'HALFTIME') && f.homeScore != null) {
      facts.push({ id: 'F2', text: `${f.status === 'HALFTIME' ? 'Half time' : `Live, ${f.minute ?? '?'}'`}: ${f.homeName} ${f.homeScore}–${f.awayScore} ${f.awayName}`, source: src, retrievedAt: at });
    }
    const table = await this.prisma.standing.findMany({
      where: { leagueId: f.leagueId, provider: f.provider, clubId: { in: [f.homeClubId, f.awayClubId].filter((x): x is string => !!x) } },
    });
    for (const s of table)
      facts.push({ id: `F${facts.length + 1}`, text: `${s.teamName} are ${ordinal(s.position)} in the ${f.league.name} table with ${s.points} points from ${s.played} games`, source: src, retrievedAt: s.retrievedAt.toISOString() });
    return facts;
  }
}

/** What a script needs to know of a match that was played: the score, and how it went for the fan's club. */
export interface PlayedMatch {
  home: { name: string; nameAm: string | null };
  away: { name: string; nameAm: string | null };
  homeScore: number;
  awayScore: number;
  /** Null when the fan's club wasn't playing. */
  outcome: MatchOutcome | null;
  /** The fact (see contextFacts) that states the result. */
  factId: string;
}

/** How the facts a script may use are worded (also in the script check, so it asks what fans' videos ask). */
export const fixtureFact = (home: string, away: string, league: string, kickoff: string, venue: string | null) => `${home} vs ${away} (${league}), kick-off ${kickoff} Addis Ababa time${venue ? ` at ${venue}` : ''}`;
export const resultFact = (home: string, homeScore: number, awayScore: number, away: string, awarded = false) => `${awarded ? 'Result awarded, not played out' : 'Full time'}: ${home} ${homeScore}–${awayScore} ${away}`;

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
