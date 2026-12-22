import type { UserSummaryDto } from '@rivalry/shared';
import type { Club, MediaAsset, Prisma, User, UserPreference } from '../../generated/prisma/client';
import { clubLite } from '../football/club.mapper';
import type { MediaService } from '../media/media.service';

export const userSummaryInclude = {
  avatar: true,
  preference: { include: { favoriteClub: true } },
} satisfies Prisma.UserInclude;

export type UserWithSummary = User & { avatar: MediaAsset | null; preference: (UserPreference & { favoriteClub: Club | null }) | null };

export function levelFor(points: number) {
  return Math.floor(Math.sqrt(Math.max(0, points) / 40)) + 1;
}

export async function userSummary(u: UserWithSummary, media: MediaService): Promise<UserSummaryDto> {
  const showClub = u.preference?.showClubOnProfile ?? true;
  return {
    id: u.id,
    username: u.deletedAt ? 'deleted' : u.username,
    displayName: u.deletedAt ? 'Deleted fan' : u.displayName,
    avatarUrl: u.deletedAt ? null : ((await media.ref(u.avatar))?.url ?? null),
    favoriteClub: showClub && u.preference?.favoriteClub && !u.deletedAt ? clubLite(u.preference.favoriteClub) : null,
    level: levelFor(u.points),
  };
}
