import { type MyFan, parseFan, type SimFrameOptions, type VideoSettings } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import type { MediaService } from '../media/media.service';

/** The owner's own fan (My fan), if they designed one and the video stars them. Always the latest design. */
export async function fanFor(prisma: PrismaService, ownerId: string | null, settings: Pick<VideoSettings, 'myFan'>): Promise<MyFan | null> {
  if (!settings.myFan || !ownerId) return null;
  return parseFan((await prisma.userPreference.findUnique({ where: { userId: ownerId }, select: { fan: true } }))?.fan);
}

/** The friend's fan who plays the rival in this video: only while their yes stands (see FanInvitesService). Always their latest design. */
export async function friendIn(prisma: PrismaService, projectId: string): Promise<{ inviteId: string; fan: MyFan } | null> {
  const invite = await prisma.fanInvite.findFirst({
    where: { liveProjectId: projectId, status: 'ACCEPTED', friend: { deletedAt: null, suspendedAt: null } },
    select: { id: true, friend: { select: { preference: { select: { fan: true } } } } },
  });
  const fan = parseFan(invite?.friend?.preference?.fan);
  return invite && fan ? { inviteId: invite.id, fan } : null;
}

/** What every animated scene of a video is drawn with. */
export type FrameLook = Pick<SimFrameOptions, 'heroNumber' | 'celebration' | 'banner' | 'fan' | 'friend'>;

/** What the creator chose for every animated scene: their fan and a friend's, their player's number and celebration, and their banner. The same for posters and renders. */
export async function frameLook(deps: { prisma: PrismaService; media: MediaService }, project: { id: string; ownerId: string | null }, settings: VideoSettings): Promise<FrameLook> {
  const [banner, fan, friend] = await Promise.all([deps.media.bannerForFrames(settings.bannerAssetId), fanFor(deps.prisma, project.ownerId, settings), friendIn(deps.prisma, project.id)]);
  return { heroNumber: settings.heroNumber, celebration: settings.celebration, banner, fan, friend: friend?.fan ?? null };
}
