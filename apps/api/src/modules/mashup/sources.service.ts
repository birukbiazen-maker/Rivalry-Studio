import { Inject, Injectable } from '@nestjs/common';
import {
  type AttachFileInput,
  type MashupSourceDto,
  MAX_SOURCE_TITLE,
  MAX_SOURCES,
  type MomentDto,
  type PlanLimits,
  type StartUploadInput,
  UPLOAD_PART_BYTES,
  uploadExtension,
  youtubeId,
  youtubeUrl,
} from '@sceneai/shared';
import { randomBytes } from 'node:crypto';
import { AppError, badRequest, conflict, forbidden, insufficientCredits, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { type MediaAsset, Prisma } from '../../generated/prisma/client';
import { TEXT_PROVIDER, type TextProvider, TRANSCRIBE_PROVIDER, type TranscribeProvider } from '../ai/types';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { jobDto, JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { momentOf, projectSources } from './rows';
import { deleteParts, NOTHING_FROM_YOUTUBE, partKey, releaseMedia } from './source-files';
import { type YoutubeDetails, YoutubeService } from './youtube.service';

export const sourceInclude = { video: true, thumbnail: true, job: true, moments: { orderBy: { startMs: 'asc' }, include: { thumbnail: true } } } satisfies Prisma.VideoSourceInclude;
export type SourceRow = Prisma.VideoSourceGetPayload<{ include: typeof sourceInclude }>;

const MB = 1024 * 1024;
const partsOf = (bytes: number) => Math.ceil(bytes / UPLOAD_PART_BYTES);
const fromYoutube = (v: YoutubeDetails) => ({ youtubeTitle: v.title.slice(0, MAX_SOURCE_TITLE), channel: v.channel?.slice(0, MAX_SOURCE_TITLE) ?? null, thumbnailUrl: v.thumbnailUrl, externalMs: v.durationMs, license: v.license, youtubeAt: new Date() });

/** The videos of a mashup: links, uploads and recordings, from the first byte to the analysis. */
@Injectable()
export class SourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly plans: PlansService,
    private readonly credits: CreditsService,
    private readonly jobs: JobsService,
    private readonly youtube: YoutubeService,
    @Inject(TEXT_PROVIDER) private readonly text: TextProvider,
    @Inject(TRANSCRIBE_PROVIDER) private readonly transcriber: TranscribeProvider,
  ) {}

  /** What helps here: an AI that watches, one that writes down what is said, one that writes. */
  get ai() {
    return { watches: !!this.text.sees, listens: this.transcriber.available, writes: !this.text.info.isDevelopment };
  }

  /** The user's own videos kept here, and those on their way, in bytes. */
  async storageUsed(userId: string, db: Tx | PrismaService = this.prisma): Promise<number> {
    const kept = await db.mediaAsset.aggregate({ _sum: { bytes: true }, where: { ownerId: userId, deletedAt: null, sourceVideo: { isNot: null } } });
    const coming = await db.videoSource.aggregate({ _sum: { fileBytes: true }, where: { status: { in: ['UPLOADING', 'PREPARING'] }, videoAssetId: null, project: { ownerId: userId, deletedAt: null } } });
    return (kept._sum.bytes ?? 0) + (coming._sum.fileBytes ?? 0);
  }

  async row(projectId: string, id: string) {
    const s = await this.prisma.videoSource.findUnique({ where: { id } });
    if (!s || s.projectId !== projectId) throw notFound('That video');
    return s;
  }

  async addYoutube(userId: string, projectId: string, url: string) {
    const id = youtubeId(url);
    if (!id) throw new AppError(422, 'youtube_link', 'That is not a link to a YouTube video. Copy it from the video’s Share button.');
    const again = () => conflict('That video is already in this mashup.', 'youtube_twice');
    if (await this.prisma.videoSource.count({ where: { projectId, youtubeId: id } })) throw again();
    const v = await this.youtube.details(id);
    const { sourceMinutes } = await this.plans.limits(userId);
    if (v.durationMs && v.durationMs > sourceMinutes * 60_000) throw this.tooLong(sourceMinutes);
    await this.prisma.$transaction(async (tx) => {
      const order = await this.place(tx, projectId);
      if (await tx.videoSource.count({ where: { projectId, youtubeId: id } })) throw again();
      await tx.videoSource.create({
        data: { projectId, type: 'YOUTUBE', status: 'NEEDS_FILE', order, title: v.title.slice(0, MAX_SOURCE_TITLE), youtubeId: id, ...fromYoutube(v) },
      });
    });
  }

  /**
   * A video its creator gave before, in another of their mashups: the same file, its moments
   * and what was found out about it, without sending or analysing it again.
   */
  async copy(userId: string, projectId: string, sourceId: string) {
    const from = await this.prisma.videoSource.findUnique({ where: { id: sourceId }, include: { ...sourceInclude, project: { select: { ownerId: true, deletedAt: true } } } });
    if (!from || from.project.deletedAt) throw notFound('That video');
    if (from.project.ownerId !== userId) throw forbidden();
    if (from.status !== 'READY' || !from.video || from.video.deletedAt) throw conflict('That video is still being prepared. Give it a moment.', 'source_busy');
    const again = () => conflict('That video is already in this mashup.', 'source_twice');
    // The same file, or the same link: twice in one mashup is no use.
    const same: Prisma.VideoSourceWhereInput = { projectId, OR: [...(from.video.checksum ? [{ video: { checksum: from.video.checksum, deletedAt: null } }] : []), ...(from.youtubeId ? [{ youtubeId: from.youtubeId }] : [])] };
    if (from.projectId === projectId || (await this.prisma.videoSource.count({ where: same }))) throw again();
    const limits = await this.plans.limits(userId);
    if (from.durationMs && from.durationMs > limits.sourceMinutes * 60_000 + 1000) throw this.tooLong(limits.sourceMinutes);
    if ((await this.storageUsed(userId)) + from.video.bytes > limits.storageMb * MB) throw this.full(limits.storageMb);

    const made: MediaAsset[] = [];
    const twin = async (asset: MediaAsset | null) => {
      if (!asset || asset.deletedAt) return null;
      const copy = await this.media.copy(asset);
      made.push(copy);
      return copy.id;
    };
    try {
      const videoAssetId = await twin(from.video);
      const thumbnailAssetId = await twin(from.thumbnail);
      const pictures = await Promise.all(from.moments.map((m) => twin(m.thumbnail)));
      const { type, title, role, youtubeId, youtubeTitle, youtubeAt, channel, thumbnailUrl, externalMs, license, fileName, rightsAt, durationMs, width, height, hasSound, analysis } = from;
      await this.prisma.$transaction(async (tx) => {
        const order = await this.place(tx, projectId);
        if (await tx.videoSource.count({ where: same })) throw again();
        const s = await tx.videoSource.create({
          data: { projectId, order, status: 'READY', type, title, role, youtubeId, youtubeTitle, youtubeAt, channel, thumbnailUrl, externalMs, license, fileName, rightsAt, durationMs, width, height, hasSound, analysis: analysis ?? Prisma.DbNull, videoAssetId, thumbnailAssetId },
        });
        await tx.sourceMoment.createMany({ data: from.moments.map(({ id: _id, thumbnail: _thumbnail, signals, ...m }, i) => ({ ...m, signals: signals as Prisma.InputJsonValue, sourceId: s.id, thumbnailAssetId: pictures[i]! })) });
      });
    } catch (err) {
      for (const asset of made) await this.media.softDelete(asset.id).catch(() => undefined);
      throw err;
    }
  }

  /** What YouTube says about a linked video is kept for a month at most: read again before that, or forgotten. */
  async refreshYoutube(now = Date.now()) {
    const day = 24 * 3600_000;
    const old = await this.prisma.videoSource.findMany({ where: { youtubeId: { not: null }, youtubeAt: { lt: new Date(now - 25 * day) } }, orderBy: { youtubeAt: 'asc' }, take: 500, select: { id: true, youtubeId: true, youtubeAt: true, youtubeTitle: true, title: true } });
    if (!old.length) return { refreshed: 0, forgotten: 0 };
    const known = await this.youtube.again([...new Set(old.map((s) => s.youtubeId!))]);
    let refreshed = 0;
    let forgotten = 0;
    for (const s of old) {
      const v = known.get(s.youtubeId!);
      // A name the creator typed is theirs.
      const itsOwn = s.title === s.youtubeTitle;
      if (v) {
        await this.prisma.videoSource.update({ where: { id: s.id }, data: { ...fromYoutube(v), youtubeAt: new Date(now), ...(itsOwn ? { title: v.title.slice(0, MAX_SOURCE_TITLE) } : {}) } });
        refreshed++;
      } else if (v === null || s.youtubeAt!.getTime() < now - 29 * day) {
        await this.prisma.videoSource.update({ where: { id: s.id }, data: { ...NOTHING_FROM_YOUTUBE, ...(itsOwn ? { title: `YouTube ${s.youtubeId}` } : {}) } });
        forgotten++;
      }
    }
    return { refreshed, forgotten };
  }

  /** The next free place in the list, with the project locked so two at once can't pass the limit. */
  private async place(tx: Tx, projectId: string): Promise<number> {
    await tx.$queryRaw`SELECT id FROM content_projects WHERE id = ${projectId} FOR UPDATE`;
    const { _count, _max } = await tx.videoSource.aggregate({ where: { projectId }, _count: true, _max: { order: true } });
    if (_count >= MAX_SOURCES) throw conflict(`A mashup takes up to ${MAX_SOURCES} videos. Remove one first.`, 'too_many_sources');
    return (_max.order ?? -1) + 1;
  }

  private tooLong(minutes: number) {
    return new AppError(402, 'source_too_long', `Your plan takes videos up to ${minutes} minutes long. Cut a shorter piece, or upgrade.`);
  }

  private full(mb: number) {
    return new AppError(402, 'storage_full', `Your videos would take more than the ${mb} MB your plan keeps. Delete a mashup you no longer need, or upgrade.`);
  }

  /** May this file come in? Its kind, its size, the room left, and credits for the AI that will watch it. */
  private async assertRoom(userId: string, limits: PlanLimits, file: { name: string; bytes: number }) {
    if (!uploadExtension(file.name)) throw new AppError(422, 'video_type', 'Upload an MP4, MOV, WebM or AVI video.');
    if (file.bytes > limits.sourceMb * MB) throw new AppError(402, 'source_too_big', `Your plan takes files up to ${limits.sourceMb} MB. Make a smaller copy, or upgrade.`);
    if ((await this.storageUsed(userId)) + file.bytes > limits.storageMb * MB) throw this.full(limits.storageMb);
    if (this.ai.watches) {
      const [cost, balance] = await Promise.all([this.plans.cost('video_analysis'), this.credits.balance(userId)]);
      if (cost > balance) throw insufficientCredits(cost, balance);
    }
  }

  async startUpload(userId: string, projectId: string, input: StartUploadInput): Promise<string> {
    await this.assertRoom(userId, await this.plans.limits(userId), input);
    const title = input.name.replace(/\.[a-z0-9]{2,4}$/i, '').trim().slice(0, MAX_SOURCE_TITLE) || input.name.slice(0, MAX_SOURCE_TITLE);
    return this.prisma.$transaction(async (tx) => {
      const order = await this.place(tx, projectId);
      const s = await tx.videoSource.create({
        data: { projectId, type: input.type === 'recording' ? 'RECORDING' : 'UPLOAD', status: 'UPLOADING', order, title, role: input.type === 'recording' ? (input.role ?? 'reaction') : null, ...this.upload(input) },
      });
      return s.id;
    });
  }

  private upload(file: { name: string; bytes: number }) {
    return { fileName: file.name.slice(0, 200), fileBytes: file.bytes, uploadId: randomBytes(16).toString('hex'), parts: [], rightsAt: new Date(), error: null };
  }

  /** The file behind a YouTube link, or another one in place of what was uploaded: the clips cut from the old one go. */
  async attachFile(userId: string, projectId: string, id: string, input: AttachFileInput) {
    const s = await this.row(projectId, id);
    if (s.status === 'PREPARING') throw conflict('This video is still being prepared. Give it a moment.', 'source_busy');
    await this.assertRoom(userId, await this.plans.limits(userId), input);
    await releaseMedia(this.prisma, this.media, { id });
    await this.prisma.$transaction(async (tx) => {
      const cut = await tx.contentScene.deleteMany({ where: { sourceId: id } });
      await tx.sourceMoment.deleteMany({ where: { sourceId: id } });
      await tx.videoSource.update({ where: { id }, data: { status: 'UPLOADING', durationMs: null, width: null, height: null, hasSound: false, videoAssetId: null, thumbnailAssetId: null, analysis: Prisma.DbNull, jobId: null, ...this.upload(input) } });
      if (cut.count) await tx.contentProject.update({ where: { id: projectId }, data: { timelineVersion: { increment: 1 } } });
    });
  }

  async putPart(projectId: string, id: string, n: number, body: Buffer) {
    const s = await this.row(projectId, id);
    if (s.status !== 'UPLOADING' || !s.uploadId) throw conflict('This upload is over. Start it again.', 'upload_over');
    const parts = partsOf(s.fileBytes!);
    if (!Number.isInteger(n) || n < 0 || n >= parts) throw badRequest('There is no such part.');
    const expected = n === parts - 1 ? s.fileBytes! - n * UPLOAD_PART_BYTES : UPLOAD_PART_BYTES;
    if (body.length !== expected) throw badRequest('That part arrived incomplete. Send it again.');
    await this.media.storage.put(partKey(s.uploadId, n), body, 'application/octet-stream');
    // Parts arrive side by side: each adds itself, once.
    await this.prisma.$executeRaw`UPDATE video_sources SET parts = array_append(parts, ${n}::int), "updatedAt" = now() WHERE id = ${id} AND "uploadId" = ${s.uploadId} AND NOT (${n}::int = ANY(parts))`;
    return { received: n };
  }

  /** Everything has arrived: into the queue to be prepared and cut into moments. */
  async complete(userId: string, projectId: string, id: string) {
    const s = await this.row(projectId, id);
    if (s.status === 'PREPARING' || s.status === 'READY') return;
    if (s.status !== 'UPLOADING') throw conflict('This upload is over. Start it again.', 'upload_over');
    if (s.parts.length !== partsOf(s.fileBytes!)) throw conflict('Part of the file is still missing.', 'upload_incomplete');
    await this.prepare(userId, projectId, id, 'UPLOADING');
  }

  /** Tries again after something went wrong on our side: the file is still here. */
  async retry(userId: string, projectId: string, id: string) {
    const s = await this.row(projectId, id);
    if (!canRetry(s)) throw conflict('Add the file again to try once more.', 'upload_over');
    await this.prepare(userId, projectId, id, 'FAILED');
  }

  private async prepare(userId: string, projectId: string, id: string, from: 'UPLOADING' | 'FAILED') {
    const cost = this.ai.watches ? await this.plans.cost('video_analysis') : 0;
    const job = await this.prisma.$transaction(async (tx) => {
      const mine = await tx.videoSource.updateMany({ where: { id, status: from }, data: { status: 'PREPARING', error: null } });
      if (!mine.count) return null; // asked twice
      const j = await tx.generationJob.create({
        data: { userId, projectId, type: 'SOURCE_PREPARE', status: 'QUEUED', idempotencyKey: `source:${id}:${randomBytes(8).toString('hex')}`, input: { sourceId: id }, creditsCharged: cost, stage: 'queued', message: 'Waiting for a free editor…' },
      });
      if (cost) await this.credits.charge(userId, cost, `gen:${j.id}`, 'AI watches a video', { type: 'generation', id: j.id }, tx);
      await tx.videoSource.update({ where: { id }, data: { jobId: j.id } });
      return j;
    });
    if (job) await this.jobs.enqueueHeavy(job.id);
  }

  async update(projectId: string, id: string, input: { title?: string; role?: string }) {
    const s = await this.row(projectId, id);
    if (input.role && s.type !== 'RECORDING') throw badRequest('Only a recording of yourself has a part to play.');
    await this.prisma.videoSource.update({ where: { id }, data: input });
  }

  async reorder(projectId: string, ids: string[]) {
    const rows = await projectSources(this.prisma, projectId);
    if (rows.length !== ids.length || !rows.every((r) => ids.includes(r.id))) throw badRequest('That list is out of date. Refresh and try again.');
    await this.prisma.$transaction(ids.map((id, order) => this.prisma.videoSource.update({ where: { id }, data: { order } })));
  }

  async remove(userId: string, projectId: string, id: string) {
    const s = await this.row(projectId, id);
    if (s.jobId && s.status === 'PREPARING') await this.jobs.cancel(userId, s.jobId);
    await releaseMedia(this.prisma, this.media, { id });
    await this.prisma.$transaction(async (tx) => {
      const cut = await tx.contentScene.count({ where: { sourceId: id } });
      await tx.videoSource.delete({ where: { id } });
      if (cut) await tx.contentProject.update({ where: { id: projectId }, data: { timelineVersion: { increment: 1 } } });
    });
  }

  /** Uploads nobody finished within a day, and files kept for another try that never came within a week. */
  async sweep(now = Date.now()) {
    const day = 24 * 3600_000;
    const idle = await this.prisma.videoSource.findMany({ where: { uploadId: { not: null }, OR: [{ status: 'UPLOADING', updatedAt: { lt: new Date(now - day) } }, { status: 'FAILED', updatedAt: { lt: new Date(now - 7 * day) } }] } });
    for (const s of idle) {
      const given = s.type === 'YOUTUBE' ? { status: 'NEEDS_FILE' as const, error: null } : { status: 'FAILED' as const, error: s.error ?? 'This upload was never finished. Add the file again.' };
      const mine = await this.prisma.videoSource.updateMany({ where: { id: s.id, uploadId: s.uploadId, status: s.status }, data: { ...given, uploadId: null, parts: [], fileBytes: null } });
      if (mine.count) await deleteParts(this.media.storage, s);
    }
    return { swept: idle.length };
  }

  async dto(s: SourceRow): Promise<MashupSourceDto> {
    const [video, thumb, moments] = await Promise.all([this.media.ref(s.video), this.media.ref(s.thumbnail), Promise.all(s.moments.map(async (m): Promise<MomentDto> => ({ ...momentOf(m), thumbnail: (await this.media.ref(m.thumbnail))?.url ?? null })))]);
    const analysis = (s.analysis ?? {}) as { watched?: boolean; transcribed?: boolean };
    return {
      id: s.id,
      type: s.type.toLowerCase() as MashupSourceDto['type'],
      role: s.role as MashupSourceDto['role'],
      title: s.title,
      order: s.order,
      status: s.status.toLowerCase() as MashupSourceDto['status'],
      error: s.error,
      canRetry: canRetry(s),
      durationMs: s.durationMs,
      width: s.width,
      height: s.height,
      hasSound: s.hasSound,
      thumbnail: thumb?.url ?? s.thumbnailUrl,
      video,
      youtube: s.youtubeId ? { url: youtubeUrl(s.youtubeId), channel: s.channel, durationMs: s.externalMs, reusable: s.license === 'creativeCommon' } : null,
      upload: s.status === 'UPLOADING' && s.fileBytes ? { name: s.fileName ?? '', bytes: s.fileBytes, partBytes: UPLOAD_PART_BYTES, parts: partsOf(s.fileBytes), received: [...s.parts].sort((a, b) => a - b) } : null,
      job: s.status === 'PREPARING' && s.job ? jobDto(s.job) : null,
      watched: !!analysis.watched,
      transcribed: !!analysis.transcribed,
      moments,
    };
  }
}

/** A failed source can be tried again while its file is still kept. */
export const canRetry = (s: { status: string; uploadId: string | null }) => s.status === 'FAILED' && !!s.uploadId;
