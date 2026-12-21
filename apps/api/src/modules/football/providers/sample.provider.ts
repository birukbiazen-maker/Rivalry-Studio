import { createHash } from 'node:crypto';
import type { FootballProvider, LeagueRef, ProviderEvent, ProviderFixture, ProviderStanding } from './types';

export interface SampleClub {
  externalId: string;
  name: string;
  leagueSlug: string;
  stadium: string | null;
}

function h(s: string) {
  return createHash('sha256').update(s).digest().readUInt32LE(0);
}

/**
 * DEVELOPMENT ONLY. Generates a believable fixture calendar around "now" for
 * the seeded clubs so screens can be built and tested offline. Every record is
 * stored with isSample=true and surfaced in the UI as "Sample data". Refused
 * when NODE_ENV=production.
 */
export class SampleFootballProvider implements FootballProvider {
  readonly name = 'sample';
  readonly label = 'Sample data (development only)';
  readonly isSample = true;

  constructor(private readonly clubs: () => Promise<SampleClub[]>) {}

  supports() {
    return true;
  }

  private async round(league: LeagueRef, from: Date, to: Date) {
    const clubs = (await this.clubs()).filter((c) => c.leagueSlug === league.slug).sort((a, b) => a.name.localeCompare(b.name));
    if (clubs.length < 2) return [];
    const out: ProviderFixture[] = [];
    const now = Date.now();
    const startDay = Math.floor(from.getTime() / 86400000);
    const endDay = Math.floor(to.getTime() / 86400000);
    for (let day = startDay; day <= endDay; day++) {
      // Matchdays on Saturdays & Sundays (UTC) with a midweek round every other week.
      const dow = new Date(day * 86400000).getUTCDay();
      const week = Math.floor(day / 7);
      if (!(dow === 6 || dow === 0 || (dow === 3 && week % 2 === 0))) continue;
      const seed = h(`${league.slug}:${day}`);
      const shuffled = [...clubs].sort((a, b) => h(`${a.name}:${day}`) - h(`${b.name}:${day}`));
      const pairs = Math.min(dow === 3 ? 2 : 3, Math.floor(shuffled.length / 2));
      for (let p = 0; p < pairs; p++) {
        const home = shuffled[p * 2]!;
        const away = shuffled[p * 2 + 1]!;
        const hour = league.slug.startsWith('ethiopian') ? 12 + ((seed + p) % 3) * 3 : 12 + ((seed + p) % 4) * 2;
        const kickoff = new Date(day * 86400000 + hour * 3600000 + 30 * 60000 * ((seed >> p) & 1));
        const elapsed = (now - kickoff.getTime()) / 60000;
        const goals = (k: string) => h(`${k}:${day}:${home.name}:${away.name}`) % 4;
        let status: ProviderFixture['status'] = 'SCHEDULED';
        let minute: number | null = null;
        if (elapsed >= 115) status = 'FINISHED';
        else if (elapsed >= 45 && elapsed < 60) status = 'HALFTIME';
        else if (elapsed >= 0) {
          status = 'LIVE';
          minute = Math.min(90, Math.floor(elapsed < 45 ? elapsed : elapsed - 15));
        }
        const scored = status !== 'SCHEDULED';
        const frac = status === 'FINISHED' ? 1 : Math.max(0, Math.min(1, (minute ?? 45) / 90));
        out.push({
          externalId: `${league.slug}-${day}-${p}`,
          homeName: home.name,
          awayName: away.name,
          homeExternalId: home.externalId,
          awayExternalId: away.externalId,
          kickoffAt: kickoff,
          status,
          minute,
          homeScore: scored ? Math.floor(goals('h') * frac) : null,
          awayScore: scored ? Math.floor(goals('a') * frac) : null,
          venue: home.stadium,
        });
      }
    }
    return out;
  }

  fixtures(league: LeagueRef, from: Date, to: Date) {
    return this.round(league, from, to);
  }

  async standings(league: LeagueRef): Promise<ProviderStanding[]> {
    const clubs = (await this.clubs()).filter((c) => c.leagueSlug === league.slug);
    const rows = clubs.map((c) => {
      const played = 16;
      const won = 3 + (h(`w:${c.name}`) % 9);
      const drawn = h(`d:${c.name}`) % Math.max(1, played - won);
      const lost = played - won - drawn;
      return { teamName: c.name, teamExternalId: c.externalId, played, won, drawn, lost, goalDifference: (won - lost) * 2 + (h(`gd:${c.name}`) % 5) - 2, points: won * 3 + drawn };
    });
    rows.sort((a, b) => b.points - a.points || b.goalDifference - a.goalDifference);
    return rows.map((r, i) => ({ ...r, position: i + 1 }));
  }

  async events(): Promise<ProviderEvent[]> {
    return [];
  }
}
