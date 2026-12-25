import { Injectable } from '@nestjs/common';
import {
  type CreateMashupInput,
  DEFAULT_CHOICES,
  defaultVideoSettings,
  type MashupChoices,
  mashupChoicesSchema,
  mashupCaptionSize,
  type MashupDto,
  MAX_SOURCES,
  MIN_CLIPS,
  type PlanInput,
  type PlannedClip,
  type SaveTimelineInput,
  type TimelineClipInput,
  type TimelineDto,
  timelineProblem,
  totalDurationMs,
  type UpdateMashupInput,
  type UpdateMomentInput,
  type VideoSettings,
  videoSettingsSchema,
} from '@sceneai/shared';
import { randomInt } from 'node:crypto';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { jobDto, JobsService } from '../jobs/jobs.service';
import { ModerationService } from '../moderation/moderation.service';
import { startRender } from '../render/start-render';
import { StudioService } from '../studio/studio.service';
import { clipOf, clipRow, momentOf } from './rows';
import { sourceInclude, SourcesService } from './sources.service';

const ACTIVE = ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'] as const;
const MB = 1024 * 1024;

export const choicesOf = (p: { mashup: unknown }): MashupChoices => mashupChoicesSchema.catch(DEFAULT_CHOICES).parse(p.mashup);
/** What a mashup's render works from: the timeline as it was when it was asked for. */
export interface MashupSnapshot {
  settings: VideoSettings;
  scenes: [];
  mashup: { clips: ReturnType<typeof clipOf>[] };
}

/** Smart clip mashups: the project, its choices, the plan, the timeline and its render. The videos in it are SourcesService's. */
@Injectable()
export class MashupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studio: StudioService,
    private readonly sources: SourcesService,
    private readonly plans: PlansService,
    private readonly credits: CreditsService,
    private readonly jobs: JobsService,
    private readonly moderation: ModerationService,
    private readonly audit: AuditService,
  ) {}

  /** The user's own mashup. */
  async owned(userId: string, id: string) {
    const p = await this.studio.owned(userId, id);
    if (p.mashup === null) throw notFound('That mashup');
    return p;
  }

  async create(userId: string, input: CreateMashupInput): Promise<MashupDto> {
    const title = input.title || (input.language === 'am' ? 'አዲስ ቅንብር' : 'New mashup');
    if (input.title) await this.moderation.assertAllowed(input.title, { surface: 'post' });
    const settings = videoSettingsSchema.parse({ ...defaultVideoSettings(input.language), aspectRatio: input.aspectRatio, look: 'classic', voiceEnabled: false, musicTrack: 'comedy_bounce', captionSize: mashupCaptionSize(input.aspectRatio, input.language) });
    const p = await this.prisma.contentProject.create({
      data: { ownerId: userId, kind: 'VIDEO', status: 'DRAFT', title, language: input.language, settings: settings as unknown as Prisma.InputJsonValue, mashup: DEFAULT_CHOICES },
    });
    await this.audit.log({ actorId: userId, action: 'project.created', targetType: 'project', targetId: p.id, metadata: { kind: 'mashup' } });
    return this.dto(userId, p.id);
  }

  async dto(userId: string, id: string): Promise<MashupDto> {
    const p = await this.owned(userId, id);
    const [base, rows, scenes, planJob, render, limits, costs, storageUsed] = await Promise.all([
      this.studio.projectDto(p),
      this.prisma.videoSource.findMany({ where: { projectId: id }, orderBy: { order: 'asc' }, include: sourceInclude }),
      this.prisma.contentScene.findMany({ where: { projectId: id }, orderBy: { order: 'asc' } }),
      this.prisma.generationJob.findFirst({ where: { projectId: id, type: 'MASHUP_PLAN' }, orderBy: { createdAt: 'desc' } }),
      this.prisma.renderJob.findFirst({ where: { projectId: id }, orderBy: { createdAt: 'desc' }, include: { output: true } }),
      this.plans.limits(userId),
      this.plans.costs(),
      this.sources.storageUsed(userId),
    ]);
    return {
      ...base,
      settings: videoSettingsSchema.parse(p.settings),
      choices: choicesOf(p),
      sources: await Promise.all(rows.map((s) => this.sources.dto(s))),
      clips: scenes.filter((s) => s.sourceId).map(clipOf),
      timelineVersion: p.timelineVersion,
      storyline: p.logline,
      planJob: planJob && (planJob.status === 'FAILED' || (ACTIVE as readonly string[]).includes(planJob.status)) ? jobDto(planJob) : null,
      latestRender: render ? await this.jobs.renderDto(render) : null,
      limits: { sources: MAX_SOURCES, sourceSeconds: limits.sourceMinutes * 60, sourceBytes: limits.sourceMb * MB, videoSeconds: limits.maxVideoSeconds, storageBytes: limits.storageMb * MB, storageUsed },
      costs: { analysis: this.sources.ai.watches ? costs.video_analysis : 0, plan: costs.mashup_plan, renderPer15s: costs.video_render_per_15s },
      ai: this.sources.ai,
    };
  }

  async update(userId: string, id: string, input: UpdateMashupInput): Promise<MashupDto> {
    await this.owned(userId, id);
    if (input.title) await this.moderation.assertAllowed(input.title, { surface: 'post' });
    const limits = await this.plans.limits(userId);
    if (input.settings?.watermark === false && !limits.watermarkRemoval) throw new AppError(402, 'plan_limit', 'Removing the watermark needs the Creator plan or higher.');
    await this.prisma.$transaction(async (tx) => {
      // Read under a lock: two changes saved at the same moment apply one after the other.
      const [row] = await tx.$queryRaw<{ settings: unknown; mashup: unknown }[]>`SELECT settings, mashup FROM content_projects WHERE id = ${id} FOR UPDATE`;
      await tx.contentProject.update({
        where: { id },
        data: {
          title: input.title,
          ...(input.settings ? { settings: videoSettingsSchema.parse({ ...(row!.settings as object), ...input.settings }) as unknown as Prisma.InputJsonValue } : {}),
          ...(input.choices ? { mashup: { ...choicesOf(row!), ...input.choices } } : {}),
        },
      });
    });
    return this.dto(userId, id);
  }

  async updateMoment(userId: string, id: string, momentId: string, input: UpdateMomentInput) {
    await this.owned(userId, id);
    const m = await this.prisma.sourceMoment.findFirst({ where: { id: momentId, source: { projectId: id } } });
    if (!m) throw notFound('That moment');
    const said = input.category !== undefined || input.emotion !== undefined || input.description !== undefined;
    const row = await this.prisma.sourceMoment.update({ where: { id: momentId }, data: { ...input, ...(said ? { evidence: 'creator', confidence: 95 } : {}) } });
    return momentOf(row);
  }

  private async assertNotPlanning(projectId: string) {
    const busy = await this.prisma.generationJob.count({ where: { projectId, type: 'MASHUP_PLAN', status: { in: [...ACTIVE] } } });
    if (busy) throw conflict('The clips are being put together. Give it a few seconds.', 'mashup_planning');
  }

  /** Asks for a (new) plan: the videos and what was found in them stay as they are. */
  async plan(userId: string, id: string, idempotencyKey: string) {
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) return jobDto(existing);
    await this.owned(userId, id);
    await this.assertNotPlanning(id);
    const sources = await this.prisma.videoSource.findMany({ where: { projectId: id }, select: { status: true, _count: { select: { moments: { where: { hidden: false } } } } } });
    if (sources.some((s) => s.status === 'PREPARING' || s.status === 'UPLOADING')) throw conflict('One of your videos is not ready yet. Wait for it, or remove it.', 'source_busy');
    if (!sources.some((s) => s.status === 'READY' && s._count.moments)) throw new AppError(422, 'no_moments', 'Add at least one video first.');
    const cost = await this.plans.cost('mashup_plan');
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.generationJob.create({ data: { userId, projectId: id, type: 'MASHUP_PLAN', status: 'QUEUED', idempotencyKey, input: { seed: randomInt(1_000_000_000) }, creditsCharged: cost, stage: 'queued', message: 'Picking the best moments…' } });
      await this.credits.charge(userId, cost, `gen:${j.id}`, 'Mashup plan', { type: 'generation', id: j.id }, tx);
      return j;
    });
    await this.jobs.enqueueMedia(job.id);
    return jobDto(job);
  }

  /** What the planner works from. Null when no video is ready. */
  async planInput(projectId: string, seed: number): Promise<{ input: PlanInput; titles: Map<string, string> } | null> {
    const p = await this.prisma.contentProject.findUniqueOrThrow({ where: { id: projectId } });
    const rows = await this.prisma.videoSource.findMany({ where: { projectId, status: 'READY', durationMs: { not: null } }, orderBy: { order: 'asc' }, include: { moments: { orderBy: { startMs: 'asc' } } } });
    if (!rows.length) return null;
    const { mode, comedy, targetSec } = choicesOf(p);
    return {
      input: {
        moments: rows.flatMap((r) => r.moments.map(momentOf)),
        sources: rows.map((r) => ({ id: r.id, type: r.type.toLowerCase() as 'youtube', role: r.role as PlanInput['sources'][number]['role'], durationMs: r.durationMs! })),
        mode,
        comedy,
        targetMs: targetSec * 1000,
        language: p.language,
        seed,
      },
      titles: new Map(rows.map((r) => [r.id, r.title])),
    };
  }

  /** Puts a whole new timeline in place of the old one. */
  async replaceTimeline(tx: Tx, projectId: string, clips: (TimelineClipInput | PlannedClip)[], extra: Prisma.ContentProjectUpdateInput = {}) {
    // Ids stay with their clips; one that isn't this timeline's is not taken over.
    const mine = new Set((await tx.contentScene.findMany({ where: { projectId }, select: { id: true } })).map((s) => s.id));
    await tx.contentScene.deleteMany({ where: { projectId } });
    for (const [order, c] of clips.entries()) {
      const id = 'id' in c && c.id && mine.delete(c.id) ? { id: c.id } : {};
      await tx.contentScene.create({ data: { ...id, projectId, ...clipRow(c, order) } });
    }
    return tx.contentProject.update({ where: { id: projectId }, data: { timelineVersion: { increment: 1 }, status: 'READY', durationSec: Math.max(1, Math.round(totalDurationMs(clips.map((c) => ({ ...c, id: '' }))) / 1000)), ...extra } });
  }

  async saveTimeline(userId: string, id: string, input: SaveTimelineInput): Promise<TimelineDto> {
    await this.owned(userId, id);
    await this.assertNotPlanning(id);
    const [sources, before] = await Promise.all([
      this.prisma.videoSource.findMany({ where: { projectId: id, status: 'READY' }, select: { id: true, durationMs: true, moments: { select: { id: true } } } }),
      this.prisma.contentScene.findMany({ where: { projectId: id }, select: { caption: true } }),
    ]);
    const problem = timelineProblem(input.clips, new Map(sources.map((s) => [s.id, s.durationMs ?? 0])));
    if (problem) throw badRequest(problem === 'unknown_source' ? 'One of the clips is from a video that is no longer here. Refresh and try again.' : problem === 'too_many' ? 'That is more clips than a mashup can have.' : 'A clip runs past the end of its video.');
    // Only words that weren't there before are checked again.
    const old = new Set(before.map((s) => s.caption));
    const fresh = [...new Set(input.clips.map((c) => c.caption))].filter((c) => c && !old.has(c));
    if (fresh.length) await this.moderation.assertAllowed(fresh.join('\n'), { surface: 'post' });
    const moments = new Set(sources.flatMap((s) => s.moments.map((m) => m.id)));
    const clips = input.clips.map((c) => ({ ...c, momentId: c.momentId && moments.has(c.momentId) ? c.momentId : null }));
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ timelineVersion: number }[]>`SELECT "timelineVersion" FROM content_projects WHERE id = ${id} FOR UPDATE`;
      if (row?.timelineVersion !== input.version) throw conflict('This timeline was changed somewhere else. We are showing you the latest one.', 'timeline_changed');
      const p = await this.replaceTimeline(tx, id, clips);
      const rows = await tx.contentScene.findMany({ where: { projectId: id }, orderBy: { order: 'asc' } });
      return { version: p.timelineVersion, clips: rows.map(clipOf) };
    });
  }

  async render(userId: string, id: string, idempotencyKey: string) {
    const existing = await this.prisma.renderJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } }, include: { output: true } });
    if (existing) return this.jobs.renderDto(existing);
    const p = await this.owned(userId, id);
    await this.assertNotPlanning(id);
    const [limits, rows, cost] = await Promise.all([this.plans.limits(userId), this.prisma.contentScene.findMany({ where: { projectId: id, sourceId: { not: null } }, orderBy: { order: 'asc' } }), this.plans.cost('video_render_per_15s')]);
    if (rows.length < MIN_CLIPS) throw badRequest(`A mashup needs at least ${MIN_CLIPS} clips.`);
    const settings = videoSettingsSchema.parse(p.settings);
    if (!settings.watermark && !limits.watermarkRemoval) settings.watermark = true;
    const clips = rows.map(clipOf);
    const durationMs = totalDurationMs(clips);
    if (durationMs > (limits.maxVideoSeconds + 2) * 1000) throw new AppError(402, 'plan_limit', `This cut runs ${Math.round(durationMs / 1000)}s; your plan renders up to ${limits.maxVideoSeconds}s. Trim scenes or upgrade.`);
    const snapshot: MashupSnapshot = { settings, scenes: [], mashup: { clips } };
    return startRender({ prisma: this.prisma, credits: this.credits, jobs: this.jobs, audit: this.audit }, { userId, projectId: id, idempotencyKey, resolution: limits.exportResolution, snapshot, credits: Math.ceil(durationMs / 15_000) * cost, durationMs });
  }
}
