import { type MyFan, parseFan, type ShootoutNames, type SimFrameOptions, type VideoSettings } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import type { MediaService } from '../media/media.service';

/** The owner's own fan (My fan), if they designed one and the video stars them. Always the latest design. */
export async function fanFor(prisma: PrismaService, ownerId: string | null, settings: Pick<VideoSettings, 'myFan'>): Promise<MyFan | null> {
  if (!settings.myFan || !ownerId) return null;
  return parseFan((await prisma.userPreference.findUnique({ where: { userId: ownerId }, select: { fan: true } }))?.fan);
}

/** The friend who plays the rival in this video, and their fan if they designed one: only while their yes stands (see FanInvitesService). Always their latest design. */
export async function friendIn(prisma: PrismaService, projectId: string): Promise<{ inviteId: string; id: string; name: string; fan: MyFan | null } | null> {
  const invite = await prisma.fanInvite.findFirst({
    where: { liveProjectId: projectId, status: 'ACCEPTED', friend: { deletedAt: null, suspendedAt: null } },
    select: { id: true, friend: { select: { id: true, displayName: true, preference: { select: { fan: true } } } } },
  });
  return invite?.friend ? { inviteId: invite.id, id: invite.friend.id, name: invite.friend.displayName, fan: parseFan(invite.friend.preference?.fan) } : null;
}

/**
 * The names on a shootout's board: the creator's, and the other fan's while they are in the
 * video (another friend playing the rival isn't who took those kicks). A visitor who played
 * without an account goes by the name they gave.
 */
export async function namesIn(prisma: PrismaService, projectId: string, friend: { id: string; name: string } | null): Promise<ShootoutNames | null> {
  const p = await prisma.contentProject.findUnique({
    where: { id: projectId },
    select: { ownerId: true, owner: { select: { displayName: true } }, shootout: { select: { challengerId: true, friendId: true, guestName: true } } },
  });
  if (!p) return null;
  const s = p.shootout;
  const other = s && (s.challengerId === p.ownerId ? s.friendId : s.challengerId);
  return { hero: p.owner.displayName, villain: s && !other ? s.guestName : friend && friend.id === other ? friend.name : null };
}

/** What every animated scene of a video is drawn with. */
export type FrameLook = Pick<SimFrameOptions, 'heroNumber' | 'celebration' | 'banner' | 'fan' | 'friend' | 'names'>;

/** What the creator chose for every animated scene: their fan and a friend's, their player's number and celebration, their banner, and the names on a shootout's board. The same for posters and renders. */
export async function frameLook(deps: { prisma: PrismaService; media: MediaService }, project: { id: string; ownerId: string | null }, settings: VideoSettings): Promise<FrameLook> {
  const [banner, fan, friend] = await Promise.all([deps.media.bannerForFrames(settings.bannerAssetId), fanFor(deps.prisma, project.ownerId, settings), friendIn(deps.prisma, project.id)]);
  return { heroNumber: settings.heroNumber, celebration: settings.celebration, banner, fan, friend: friend?.fan ?? null, names: await namesIn(deps.prisma, project.id, friend) };
}
