import type { ClubDto } from '@rivalry/shared';
import type { Club, League, Prisma } from '../../generated/prisma/client';

export const clubInclude = { league: true, _count: { select: { fans: true } } } satisfies Prisma.ClubInclude;
export type ClubWithLeague = Club & { league: League; _count?: { fans: number } };

export function clubDto(c: ClubWithLeague): ClubDto {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    shortName: c.shortName,
    city: c.city,
    country: c.country,
    leagueId: c.leagueId,
    leagueName: c.league.name,
    primaryColor: c.primaryColor,
    secondaryColor: c.secondaryColor,
    crestPattern: c.crestPattern as ClubDto['crestPattern'],
    nickname: c.nickname,
    nicknameAm: c.nicknameAm,
    nameAm: c.nameAm,
    fanCount: c._count?.fans ?? 0,
  };
}

export function clubLite(c: Club) {
  return { id: c.id, slug: c.slug, shortName: c.shortName, name: c.name, primaryColor: c.primaryColor, secondaryColor: c.secondaryColor, crestPattern: c.crestPattern as ClubDto['crestPattern'] };
}
