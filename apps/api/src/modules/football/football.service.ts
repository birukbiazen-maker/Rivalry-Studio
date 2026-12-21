import { Injectable } from '@nestjs/common';
import type { DataSource, FixtureDto, FixturesResponse, LeagueDto, StandingRowDto } from '@rivalry/shared';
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

  /** Pulls fixtures (−7d…+21d) and standings for every supported league into the cache tables. */
  async sync(): Promise<{ fixtures: number; standings: number; errors: string[] }> {
    const leagues = await this.prisma.league.findMany({ where: { active: true } });
    const match = await this.clubMatcher();
    const now = new Date();
    let fixtures = 0;
    let standings = 0;
    const errors: string[] = [];
    for (const league of leagues) {
      const ref = this.leagueRef(league);
      if (!this.provider.supports(ref)) continue;
      try {
        const rows = await this.provider.fixtures(ref, addDays(now, -7), addDays(now, 21));
        for (const f of rows) {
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
            venue: f.venue,
            isSample: this.provider.isSample,
            retrievedAt: now,
          };
          await this.prisma.fixture.upsert({
            where: { provider_externalId: { provider: this.provider.name, externalId: f.externalId } },
            create: { provider: this.provider.name, externalId: f.externalId, ...data },
            update: data,
          });
          fixtures++;
        }
        await this.recordSync(`fixtures:${league.slug}`, true, null);
      } catch (err) {
        errors.push(`${league.slug} fixtures: ${(err as Error).message}`);
        await this.recordSync(`fixtures:${league.slug}`, false, (err as Error).message.slice(0, 300));
        logger.warn({ err, league: league.slug }, 'fixture sync failed');
      }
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
    const facts: ContextFact[] = [{ id: 'F1', text: `${f.homeName} vs ${f.awayName} (${f.league.name}), kick-off ${kickoff} Addis Ababa time${f.venue ? ` at ${f.venue}` : ''}`, source: src, retrievedAt: at }];
    if (f.status === 'FINISHED' && f.homeScore != null && f.awayScore != null) {
      facts.push({ id: 'F2', text: `Full time: ${f.homeName} ${f.homeScore}–${f.awayScore} ${f.awayName}`, source: src, retrievedAt: at });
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

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
