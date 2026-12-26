import { Injectable } from '@nestjs/common';
import { type ExportDto, type ExportTarget, type FinishedVideoDto, type LinkPostInput, type Platform, postLink, type RecordExportInput } from '@sceneai/shared';
import { conflict, forbidden, notFound, unprocessable } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import type { Prisma, VideoExport } from '../../generated/prisma/client';
import { YoutubeService } from '../mashup/youtube.service';
import { MediaService } from '../media/media.service';

export const renderInclude = { output: true, exports: { orderBy: { createdAt: 'asc' } }, project: { include: { coverImage: true, thumbnail: true } } } satisfies Prisma.RenderJobInclude;
export type FinishedRender = Prisma.RenderJobGetPayload<{ include: typeof renderInclude }>;

const HOUR = 3_600_000;
const COUNTS_FRESH_MS = 6 * HOUR;
/** YouTube's rules let an app keep a video's counts for 30 days; ours go a day earlier. */
const COUNTS_KEPT_MS = 29 * 24 * HOUR;
const PAGE = 12;

const exportDto = (e: VideoExport): ExportDto => ({
  id: e.id,
  to: e.target as ExportTarget,
  times: e.times,
  lastAt: e.lastAt.toISOString(),
  url: e.url,
  counts: e.views === null || !e.countsAt ? null : { views: e.views, likes: e.likes, comments: e.comments, at: e.countsAt.toISOString() },
});

/** Every finished video, where it was taken, and the post it became there. */
@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly youtube: YoutubeService,
  ) {}

  get readsViews(): boolean {
    return this.youtube.readsCounts;
  }

  async dto(r: FinishedRender): Promise<FinishedVideoDto> {
    const [file, thumbnail] = await Promise.all([this.media.ref(r.output), this.media.ref(r.project.coverImage?.deletedAt === null ? r.project.coverImage : r.project.thumbnail)]);
    return {
      renderId: r.id,
      project: { id: r.projectId, title: r.project.title, language: r.project.language, mashup: r.project.mashup !== null },
      file,
      thumbnail,
      bytes: file ? r.output!.bytes : 0,
      resolution: r.resolution,
      finishedAt: (r.finishedAt ?? r.updatedAt).toISOString(),
      exports: r.exports.map(exportDto),
    };
  }

  async history(userId: string, cursor: string | undefined): Promise<{ items: FinishedVideoDto[]; nextCursor: string | null }> {
    await this.refresh(userId);
    const from = cursor ? await this.prisma.renderJob.findFirst({ where: { id: cursor, userId }, select: { id: true } }) : null;
    if (cursor && !from) throw notFound('That page');
    const rows = await this.prisma.renderJob.findMany({
      where: { userId, status: 'SUCCEEDED', project: { deletedAt: null } },
      include: renderInclude,
      orderBy: [{ finishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      ...(from ? { cursor: { id: from.id }, skip: 1 } : {}),
      take: PAGE + 1,
    });
    const page = rows.slice(0, PAGE);
    return { items: await Promise.all(page.map((r) => this.dto(r))), nextCursor: rows.length > PAGE ? page.at(-1)!.id : null };
  }

  /** A finished video of the caller's project. */
  async render(userId: string, projectId: string, renderId: string): Promise<FinishedRender> {
    const r = await this.prisma.renderJob.findUnique({ where: { id: renderId }, include: renderInclude });
    if (!r || r.projectId !== projectId || r.project.deletedAt || r.status !== 'SUCCEEDED') throw notFound('That video');
    if (r.userId !== userId) throw forbidden();
    return r;
  }

  async record(userId: string, projectId: string, { renderId, to }: RecordExportInput): Promise<FinishedVideoDto> {
    const r = await this.render(userId, projectId, renderId);
    if (!r.output || r.output.deletedAt) throw conflict('That video’s file is gone. Make the video again to take it.', 'file_gone');
    await this.prisma.videoExport.upsert({
      where: { renderJobId_target: { renderJobId: r.id, target: to } },
      create: { userId, renderJobId: r.id, target: to, times: 1 },
      update: { times: { increment: 1 }, lastAt: new Date() },
    });
    return this.dto(await this.render(userId, projectId, renderId));
  }

  /** The creator says which post the video became. A YouTube one is asked for its counts at once. */
  async link(userId: string, projectId: string, { renderId, url }: LinkPostInput): Promise<FinishedVideoDto> {
    const r = await this.render(userId, projectId, renderId);
    const post = postLink(url);
    if (!post) throw unprocessable('Paste the link of the post itself, from YouTube, TikTok or Instagram.', 'not_a_post_link');
    const row = await this.prisma.videoExport.upsert({
      where: { renderJobId_target: { renderJobId: r.id, target: post.platform } },
      create: { userId, renderJobId: r.id, target: post.platform, url: post.url, youtubeId: post.youtubeId },
      update: { url: post.url, youtubeId: post.youtubeId, views: null, likes: null, comments: null, countsAt: null },
    });
    if (row.youtubeId) await this.count([row]);
    return this.dto(await this.render(userId, projectId, renderId));
  }

  async unlink(userId: string, projectId: string, { renderId, to }: { renderId: string; to: Platform }): Promise<FinishedVideoDto> {
    const r = await this.render(userId, projectId, renderId);
    const row = r.exports.find((e) => e.target === to);
    // Never taken for it, only linked: nothing of it is left to remember.
    if (row && row.times === 0) await this.prisma.videoExport.deleteMany({ where: { id: row.id } });
    else if (row) await this.prisma.videoExport.update({ where: { id: row.id }, data: { url: null, youtubeId: null, views: null, likes: null, comments: null, countsAt: null } });
    return this.dto(await this.render(userId, projectId, renderId));
  }

  private async count(rows: Pick<VideoExport, 'id' | 'youtubeId'>[]) {
    const counts = await this.youtube.counts([...new Set(rows.flatMap((r) => r.youtubeId ?? []))]);
    if (!counts) return;
    const now = new Date();
    await Promise.all(
      rows.map(({ id, youtubeId }) => {
        const c = counts.get(youtubeId!);
        // Gone or private on YouTube: its old counts go too, and it is asked about again later.
        return this.prisma.videoExport.updateMany({ where: { id, youtubeId }, data: { views: c?.views ?? null, likes: c?.likes ?? null, comments: c?.comments ?? null, countsAt: now } });
      }),
    );
  }

  /** Asks YouTube again about the creator's posts whose counts are old: the longest waiting first. */
  async refresh(userId: string) {
    const rows = await this.prisma.videoExport.findMany({
      where: { userId, youtubeId: { not: null }, OR: [{ countsAt: null }, { countsAt: { lt: new Date(Date.now() - COUNTS_FRESH_MS) } }] },
      orderBy: { countsAt: { sort: 'asc', nulls: 'first' } },
      select: { id: true, youtubeId: true },
      take: 50,
    });
    if (rows.length) await this.count(rows);
  }

  /** Clears counts that may not be kept any longer. */
  async sweep() {
    await this.prisma.videoExport.updateMany({ where: { countsAt: { lt: new Date(Date.now() - COUNTS_KEPT_MS) } }, data: { views: null, likes: null, comments: null, countsAt: null } });
  }
}
