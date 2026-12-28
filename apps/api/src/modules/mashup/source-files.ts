import type { PrismaService } from '../../common/prisma.service';
import { logger } from '../../common/logger';
import type { VideoSource } from '../../generated/prisma/client';
import type { MediaService } from '../media/media.service';
import type { StorageDriver } from '../media/storage';

/** Where the parts of a file on its way are kept until the worker puts them together. */
export const partKey = (uploadId: string, n: number) => `parts/${uploadId}/${n}`;

export async function deleteParts(storage: StorageDriver, source: Pick<VideoSource, 'uploadId' | 'parts'>) {
  if (!source.uploadId) return;
  const gone = await Promise.allSettled(source.parts.map((n) => storage.delete(partKey(source.uploadId!, n))));
  for (const g of gone) if (g.status === 'rejected') logger.warn({ err: g.reason }, 'upload part not deleted');
}

/** What YouTube said about a linked video, forgotten. */
export const NOTHING_FROM_YOUTUBE = { youtubeTitle: null, channel: null, thumbnailUrl: null, externalMs: null, license: null, youtubeAt: null } as const;

/** Deletes what is stored for some sources: their videos, pictures and parts. The rows stay (or are deleted by whoever asks). */
export async function releaseMedia(db: PrismaService, media: MediaService, where: { id: string } | { projectId: string } | { project: { ownerId: string } }) {
  const sources = await db.videoSource.findMany({ where, include: { moments: { select: { thumbnailAssetId: true } } } });
  for (const s of sources) await deleteParts(media.storage, s);
  const assets = sources.flatMap((s) => [s.videoAssetId, s.thumbnailAssetId, ...s.moments.map((m) => m.thumbnailAssetId)]).filter((x): x is string => !!x);
  for (const id of assets) await media.softDelete(id);
}

/** A mashup, or a whole account, is deleted: its videos go for good, and so does the work under way on them. */
export async function closeSources(db: PrismaService, media: MediaService, where: { projectId: string } | { project: { ownerId: string } }) {
  const jobs = 'projectId' in where ? { projectId: where.projectId } : { userId: where.project.ownerId };
  await db.generationJob.updateMany({ where: { ...jobs, type: { in: ['SOURCE_PREPARE', 'MASHUP_PLAN', 'MASHUP_EDIT', 'MASHUP_VOICES'] }, status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'CANCEL_REQUESTED' } });
  await db.copilotMessage.deleteMany({ where });
  await releaseMedia(db, media, where);
  await db.videoSource.updateMany({ where: { ...where, youtubeId: { not: null } }, data: { ...NOTHING_FROM_YOUTUBE, title: 'YouTube', youtubeId: null } });
  await db.videoSource.updateMany({ where, data: { status: 'FAILED', uploadId: null, parts: [], videoAssetId: null, thumbnailAssetId: null } });
}
