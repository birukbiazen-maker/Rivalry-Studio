import { Injectable } from '@nestjs/common';
import type { JobDto, RenderJobDto } from '@sceneai/shared';
import { notFound } from '../../common/errors';
import { logger } from '../../common/logger';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import type { GenerationJob, JobStatus, MediaAsset, Prisma, RenderJob } from '../../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { getQueues } from './queues';

export const TERMINAL: JobStatus[] = ['SUCCEEDED', 'FAILED', 'CANCELLED'];

export function jobDto(j: GenerationJob | RenderJob, type?: string): JobDto {
  return {
    id: j.id,
    type: type ?? ('type' in j ? j.type : 'RENDER'),
    status: j.status,
    progress: j.progress,
    stage: j.stage,
    message: j.message,
    error: j.error,
    creditsCharged: j.creditsCharged,
    createdAt: j.createdAt.toISOString(),
    updatedAt: j.updatedAt.toISOString(),
  };
}

@Injectable()
export class JobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly media: MediaService,
  ) {}

  channel(id: string) {
    return `sceneai:job:${id}`;
  }

  async publish(id: string, dto: JobDto) {
    await this.redis.client.publish(this.channel(id), JSON.stringify(dto)).catch((err) => logger.warn({ err }, 'job publish failed'));
  }

  async enqueueMedia(generationJobId: string) {
    await getQueues().media.add('generate', { generationJobId }, { jobId: generationJobId });
  }

  async enqueueRender(renderJobId: string) {
    await getQueues().render.add('render', { renderJobId }, { jobId: renderJobId });
  }

  async updateGeneration(id: string, data: Prisma.GenerationJobUpdateInput) {
    const j = await this.prisma.generationJob.update({ where: { id }, data });
    await this.publish(id, jobDto(j));
    return j;
  }

  async updateRender(id: string, data: Prisma.RenderJobUpdateInput) {
    const j = await this.prisma.renderJob.update({ where: { id }, data, include: { output: true } });
    await this.publish(id, await this.renderDto(j));
    return j;
  }

  async renderDto(j: RenderJob & { output?: MediaAsset | null }): Promise<RenderJobDto> {
    return { ...jobDto(j, 'RENDER'), output: await this.media.ref(j.output ?? null), resolution: j.resolution };
  }

  /** Looks a job up across both tables, scoped to its owner. */
  async get(userId: string, id: string): Promise<JobDto | RenderJobDto> {
    const g = await this.prisma.generationJob.findUnique({ where: { id } });
    if (g) {
      if (g.userId !== userId) throw notFound('That job');
      return jobDto(g);
    }
    const r = await this.prisma.renderJob.findUnique({ where: { id }, include: { output: true } });
    if (!r || r.userId !== userId) throw notFound('That job');
    return this.renderDto(r);
  }

  /**
   * Requests cancellation. Queued jobs are cancelled immediately (and refunded
   * by the caller's refund hook in the worker); running jobs stop at the next checkpoint.
   */
  async cancel(userId: string, id: string) {
    const r = await this.prisma.renderJob.findUnique({ where: { id } });
    const g = r ? null : await this.prisma.generationJob.findUnique({ where: { id } });
    const row = r ?? g;
    if (!row || row.userId !== userId) throw notFound('That job');
    if (TERMINAL.includes(row.status)) return this.get(userId, id);
    if (r) {
      await this.updateRender(id, { status: 'CANCEL_REQUESTED', cancelRequestedAt: new Date(), message: 'Stopping…' });
      const qJob = await getQueues().render.getJob(id);
      if (qJob && (await qJob.isWaiting())) await qJob.remove().catch(() => undefined);
    } else {
      await this.updateGeneration(id, { status: 'CANCEL_REQUESTED', message: 'Stopping…' });
      const qJob = await getQueues().media.getJob(id);
      if (qJob && (await qJob.isWaiting())) await qJob.remove().catch(() => undefined);
    }
    return this.get(userId, id);
  }
}
