import type { RenderJobDto } from '@sceneai/shared';
import type { AuditService } from '../../common/audit.service';
import { conflict } from '../../common/errors';
import type { PrismaService } from '../../common/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { CreditsService } from '../billing/credits.service';
import type { JobsService } from '../jobs/jobs.service';

export interface StartRender {
  userId: string;
  projectId: string;
  idempotencyKey: string;
  resolution: number;
  /** Everything the render works from, as it is now: later edits don't change a render already asked for. */
  snapshot: object;
  credits: number;
  durationMs: number;
  /** Added to the line on the credits page. */
  note?: string;
}

/** Charges for a render and puts it in the queue, for every kind of video. One at a time per project. */
export async function startRender(deps: { prisma: PrismaService; credits: CreditsService; jobs: JobsService; audit: AuditService }, r: StartRender): Promise<RenderJobDto> {
  const active = await deps.prisma.renderJob.findFirst({ where: { projectId: r.projectId, status: { in: ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'] } } });
  if (active) throw conflict('A render is already in progress for this project.', 'render_in_progress');
  const job = await deps.prisma.$transaction(async (tx) => {
    const j = await tx.renderJob.create({
      data: { userId: r.userId, projectId: r.projectId, status: 'QUEUED', idempotencyKey: r.idempotencyKey, resolution: r.resolution, snapshot: r.snapshot as Prisma.InputJsonValue, creditsCharged: r.credits, stage: 'queued', message: 'In the queue for the edit suite…' },
      include: { output: true },
    });
    await deps.credits.charge(r.userId, r.credits, `render:${j.id}`, `Video render (${Math.round(r.durationMs / 1000)}s${r.note ?? ''})`, { type: 'render', id: j.id }, tx);
    await tx.contentProject.update({ where: { id: r.projectId }, data: { status: 'RENDERING' } });
    return j;
  });
  await deps.jobs.enqueueRender(job.id);
  await deps.audit.log({ actorId: r.userId, action: 'video.render_requested', targetType: 'render', targetId: job.id, metadata: { credits: r.credits } });
  return deps.jobs.renderDto(job);
}
