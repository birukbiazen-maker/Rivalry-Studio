import { type MyFan, parseFan, type SimFrameOptions, type VideoSettings } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import type { MediaService } from '../media/media.service';

/** The owner's own fan (My fan), if they designed one and the video stars them. Always the latest design. */
export async function fanFor(prisma: PrismaService, ownerId: string | null, settings: Pick<VideoSettings, 'myFan'>): Promise<MyFan | null> {
  if (!settings.myFan || !ownerId) return null;
  return parseFan((await prisma.userPreference.findUnique({ where: { userId: ownerId }, select: { fan: true } }))?.fan);
}

/** What the creator chose for every animated scene: their fan, their player's number and celebration, and their banner. The same for posters and renders. */
export async function frameLook(deps: { prisma: PrismaService; media: MediaService }, ownerId: string | null, settings: VideoSettings): Promise<Pick<SimFrameOptions, 'heroNumber' | 'celebration' | 'banner' | 'fan'>> {
  const [banner, fan] = await Promise.all([deps.media.bannerForFrames(settings.bannerAssetId), fanFor(deps.prisma, ownerId, settings)]);
  return { heroNumber: settings.heroNumber, celebration: settings.celebration, banner, fan };
}
