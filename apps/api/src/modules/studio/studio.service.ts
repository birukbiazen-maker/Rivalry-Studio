import { Inject, Injectable } from '@nestjs/common';
import {
  aiIdeasResponseSchema,
  type GenerateIdeasInput,
  type GenerateImageInput,
  generateIdeasSchema,
  type GenerationResultDto,
  type JobDto,
  type MemeSpec,
  memeSpecSchema,
  type ProjectDto,
  renderMemeSvg,
  type SaveTextProjectInput,
} from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { Prisma, type Club, type ContentProject, type MediaAsset } from '../../generated/prisma/client';
import { withRetry } from '../ai/resilience';
import type { DevClub, IdeasInput } from '../ai/text/dev.provider';
import { ProviderError, TEXT_PROVIDER, type TextProvider } from '../ai/types';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { answerable, postRef, postRefSelect } from '../community/post-refs';
import { mayTease } from '../predictions/tease';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import { clubDto, clubInclude } from '../football/club.mapper';
import { type ContextFact, FootballService } from '../football/football.service';
import { jobDto, JobsService } from '../jobs/jobs.service';
import { svgToPng } from '../media/raster';
import { closeSources } from '../mashup/source-files';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { COMEDY_SYSTEM, ideasPrompt } from './prompts';
import { validateIdeas } from './validation';

export function devClub(c: Club): DevClub {
  return { name: c.name, nameAm: c.nameAm, shortName: c.shortName, nickname: c.nickname, nicknameAm: c.nicknameAm, stadium: c.stadium };
}

export const projectInclude = {
  club: { include: clubInclude },
  rivalClub: { include: clubInclude },
  thumbnail: true,
  output: true,
  posts: { where: { deletedAt: null }, select: { id: true }, take: 1 },
  replyTo: { select: postRefSelect },
  teaseFriend: { include: userSummaryInclude },
} satisfies Prisma.ContentProjectInclude;
type ProjectRow = Prisma.ContentProjectGetPayload<{ include: typeof projectInclude }>;

@Injectable()
export class StudioService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(TEXT_PROVIDER) private readonly text: TextProvider,
    private readonly moderation: ModerationService,
    private readonly football: FootballService,
    private readonly credits: CreditsService,
    private readonly plans: PlansService,
    private readonly media: MediaService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  private async clubPair(clubId: string, rivalClubId: string) {
    if (clubId === rivalClubId) throw badRequest('Pick two different clubs — even derbies need two sides.');
    const [club, rival] = await Promise.all([this.prisma.club.findUnique({ where: { id: clubId } }), this.prisma.club.findUnique({ where: { id: rivalClubId } })]);
    if (!club || !rival) throw badRequest('One of those clubs does not exist.');
    return { club, rival };
  }

  async generateIdeas(userId: string, raw: GenerateIdeasInput, idempotencyKey: string): Promise<GenerationResultDto> {
    const input = generateIdeasSchema.parse(raw);
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) {
      if (existing.status === 'SUCCEEDED' && existing.output) return existing.output as unknown as GenerationResultDto;
      if (existing.status === 'RUNNING' || existing.status === 'QUEUED') throw conflict('That generation is already running.', 'in_progress');
    }

    const { club, rival } = await this.clubPair(input.clubId, input.rivalClubId);
    let facts: ContextFact[] = [];
    let customNote: string | null = null;
    if (input.context.kind === 'fixture') facts = await this.football.contextFacts(input.context.fixtureId);
    if (input.context.kind === 'custom') {
      await this.moderation.assertAllowed(input.context.note, { surface: 'generation_input' });
      customNote = input.context.note;
    }

    const quota = await this.credits.consumeTextQuota(userId);
    const job = existing
      ? await this.prisma.generationJob.update({ where: { id: existing.id }, data: { status: 'RUNNING', attempts: { increment: 1 }, error: null } })
      : await this.prisma.generationJob.create({
          data: { userId, type: 'IDEAS', status: 'RUNNING', idempotencyKey, input: input as unknown as Prisma.InputJsonValue, startedAt: new Date(), attempts: 1 },
        });

    try {
      let accepted: GenerationResultDto['ideas'] = [];
      let usage = { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 };
      let info = this.text.info;
      // One extra pass with a fresh variation if validation rejects everything.
      for (let pass = 0; pass < 2 && accepted.length === 0; pass++) {
        const devInput: IdeasInput = {
          club: devClub(club),
          rival: devClub(rival),
          contentType: input.contentType,
          language: input.language,
          humorStyle: input.humorStyle,
          intensity: input.intensity,
          facts: facts.map((f) => ({ id: f.id, text: f.text })),
          customNote,
          count: input.count,
          variation: Date.now() + pass,
        };
        const res = await withRetry({ retries: 1, label: 'ideas' }, () =>
          this.text.generate({
            task: 'ideas',
            system: COMEDY_SYSTEM,
            prompt: ideasPrompt({ club: devClub(club), rival: devClub(rival), contentType: input.contentType, language: input.language, humorStyle: input.humorStyle, intensity: input.intensity, facts, customNote, count: input.count }),
            schema: aiIdeasResponseSchema,
            input: devInput,
            maxTokens: 6000,
            effort: 'medium',
          }),
        );
        info = res.info;
        usage = { inputTokens: usage.inputTokens + res.usage.inputTokens, outputTokens: usage.outputTokens + res.usage.outputTokens, costMicrosUsd: usage.costMicrosUsd + res.usage.costMicrosUsd };
        const outcome = await validateIdeas(res.data.ideas, { language: input.language, facts, brief: customNote, moderation: this.moderation });
        if (outcome.rejected.length) logger.info({ rejected: outcome.rejected.map((r) => r.reason) }, 'ideas rejected by validation');
        metrics.inc('ai_ideas_rejected_total', { reason: 'validation' }, outcome.rejected.length);
        accepted = outcome.accepted.map((idea, i) => ({ id: `${job.id}-${pass}-${i}`, ...idea }));
      }
      if (!accepted.length) throw new ProviderError('all ideas rejected', info.name, false, "We couldn't produce ideas that pass our quality and community checks. Try a different angle or a lighter intensity.");

      const result: GenerationResultDto = {
        generationId: job.id,
        ideas: accepted,
        facts: facts.map((f) => ({ id: f.id, text: f.text, source: f.source, retrievedAt: f.retrievedAt })),
        provider: { name: info.name, isDevelopment: info.isDevelopment },
        quota,
      };
      await this.prisma.generationJob.update({
        where: { id: job.id },
        data: {
          status: 'SUCCEEDED',
          progress: 100,
          output: result as unknown as Prisma.InputJsonValue,
          provider: info.name,
          model: info.model,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          costMicrosUsd: usage.costMicrosUsd,
          finishedAt: new Date(),
        },
      });
      metrics.inc('ai_generations_total', { type: 'ideas', provider: info.name, result: 'ok' });
      return result;
    } catch (err) {
      await this.credits.releaseTextQuota(userId);
      const message = err instanceof ProviderError ? err.userMessage : 'Something went wrong while writing your ideas. Please try again.';
      await this.prisma.generationJob.update({ where: { id: job.id }, data: { status: 'FAILED', error: message, finishedAt: new Date() } });
      metrics.inc('ai_generations_total', { type: 'ideas', provider: this.text.info.name, result: 'error' });
      if (err instanceof AppError) throw err;
      logger.error({ err }, 'idea generation failed');
      throw new AppError(502, 'generation_failed', message);
    }
  }

  /** Queues an AI illustration; charges credits once per idempotency key. */
  async requestImage(userId: string, input: GenerateImageInput, idempotencyKey: string): Promise<JobDto> {
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) return jobDto(existing);
    await this.moderation.assertAllowed(input.prompt, { surface: 'generation_input' });
    if (input.clubId || input.rivalClubId) {
      const ids = [input.clubId, input.rivalClubId].filter((x): x is string => !!x);
      if ((await this.prisma.club.count({ where: { id: { in: ids } } })) !== ids.length) throw badRequest('Unknown club.');
    }
    const cost = await this.plans.cost('image_generation');
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.generationJob.create({
        data: { userId, type: 'IMAGE', status: 'QUEUED', idempotencyKey, input: input as unknown as Prisma.InputJsonValue, creditsCharged: cost, message: 'Waiting for an illustrator…' },
      });
      await this.credits.charge(userId, cost, `gen:${j.id}`, 'AI illustration', { type: 'generation', id: j.id }, tx);
      return j;
    });
    await this.jobs.enqueueMedia(job.id);
    return jobDto(job);
  }

  async projectDto(p: ProjectRow): Promise<ProjectDto> {
    return {
      id: p.id,
      kind: p.kind,
      title: p.title,
      contentType: p.contentType as ProjectDto['contentType'],
      language: p.language,
      body: p.body,
      humorStyle: p.humorStyle as ProjectDto['humorStyle'],
      meme: (p.memeSpec as MemeSpec | null) ?? null,
      memeBackground: await this.memeBackground(p.memeSpec as MemeSpec | null, p.ownerId),
      status: p.status,
      club: p.club ? clubDto(p.club) : null,
      rivalClub: p.rivalClub ? clubDto(p.rivalClub) : null,
      fixtureId: p.fixtureId,
      thumbnail: await this.media.ref(p.thumbnail),
      output: await this.media.ref(p.output),
      isFictional: p.isFictional,
      factSources: (p.factSources as { label: string; retrievedAt: string | null }[]) ?? [],
      mashup: p.mashup !== null,
      publishedPostId: p.posts[0]?.id ?? null,
      replyTo: p.replyTo?.authorId === p.ownerId ? null : await postRef(p.replyTo, this.media),
      about: p.teaseFriend && (await mayTease(this.prisma, { leagueId: p.teaseLeagueId, userId: p.ownerId, friendId: p.teaseFriendId })) ? await userSummary(p.teaseFriend, this.media) : null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  private async memeBackground(spec: MemeSpec | null, ownerId: string) {
    if (!spec?.backgroundAssetId) return null;
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: spec.backgroundAssetId } });
    if (!asset || (asset.ownerId && asset.ownerId !== ownerId && !asset.isPublic)) return null;
    return this.media.ref(asset);
  }

  /** Status of an illustration job, including a signed URL for the finished image. */
  async imageJob(userId: string, jobId: string) {
    const job = await this.prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!job || job.userId !== userId || job.type !== 'IMAGE') throw notFound('That job');
    const out = job.output as { assetId?: string } | null;
    const asset = out?.assetId ? await this.prisma.mediaAsset.findUnique({ where: { id: out.assetId } }) : null;
    const ref = await this.media.ref(asset);
    return { ...jobDto(job), output: ref ? { assetId: ref.id, url: ref.url } : null };
  }

  async owned(userId: string, id: string) {
    const p = await this.prisma.contentProject.findUnique({ where: { id }, include: projectInclude });
    if (!p || p.deletedAt) throw notFound('That creation');
    if (p.ownerId !== userId) throw forbidden();
    return p;
  }

  /** Enforces plan rules on a meme spec (e.g. watermark on Free). */
  private async effectiveSpec(userId: string, spec: MemeSpec): Promise<MemeSpec> {
    const limits = await this.plans.limits(userId);
    return limits.watermarkRemoval ? spec : { ...spec, watermark: true };
  }

  async renderMemePng(userId: string, spec: MemeSpec): Promise<{ png: Buffer; width: number; height: number }> {
    const effective = await this.effectiveSpec(userId, memeSpecSchema.parse(spec));
    let backgroundHref: string | null = null;
    if (effective.backgroundAssetId) backgroundHref = await this.media.dataUri(await this.media.usable(effective.backgroundAssetId, userId));
    const svg = renderMemeSvg(effective, { backgroundHref });
    const png = svgToPng(svg);
    const w = Number(/width="(\d+)"/.exec(svg)?.[1] ?? 1080);
    const h = Number(/height="(\d+)"/.exec(svg)?.[1] ?? 1080);
    return { png, width: w, height: h };
  }

  async saveProject(userId: string, input: SaveTextProjectInput, projectId?: string): Promise<ProjectDto> {
    const limits = await this.plans.limits(userId);
    if (!projectId && limits.maxSavedProjects !== null) {
      const count = await this.prisma.contentProject.count({ where: { ownerId: userId, deletedAt: null } });
      if (count >= limits.maxSavedProjects) {
        throw new AppError(402, 'project_limit', `Your plan saves up to ${limits.maxSavedProjects} creations. Delete an old one or upgrade to keep more.`);
      }
    }
    const textToCheck = [input.title, input.body, input.meme?.topText, input.meme?.bottomText, input.meme?.homeLabel, input.meme?.awayLabel].filter(Boolean).join('\n');
    await this.moderation.assertAllowed(textToCheck, { surface: 'post' });
    if (input.clubId && input.rivalClubId) await this.clubPair(input.clubId, input.rivalClubId);

    let factSources: { label: string; retrievedAt: string | null }[] = [];
    if (input.sourceGenerationId) {
      const gen = await this.prisma.generationJob.findUnique({ where: { id: input.sourceGenerationId } });
      if (gen?.userId === userId && gen.output) {
        factSources = ((gen.output as unknown as GenerationResultDto).facts ?? []).map((f) => ({ label: `${f.text} — ${f.source}`, retrievedAt: f.retrievedAt }));
      }
    }

    let outputAsset: MediaAsset | null = null;
    if (input.meme) {
      const { png, width, height } = await this.renderMemePng(userId, input.meme);
      outputAsset = await this.media.put({ ownerId: userId, kind: 'IMAGE', source: 'RENDER', body: png, mime: 'image/png', width, height, provider: 'meme-renderer' });
    }
    const data = {
      title: input.title,
      kind: input.meme ? ('MEME' as const) : ('TEXT' as const),
      contentType: input.contentType,
      language: input.language,
      body: input.body,
      humorStyle: input.humorStyle,
      clubId: input.clubId,
      rivalClubId: input.rivalClubId,
      fixtureId: input.fixtureId,
      memeSpec: (input.meme as unknown as Prisma.InputJsonValue) ?? Prisma.DbNull,
      status: 'READY' as const,
      sourceGenerationId: input.sourceGenerationId,
      factSources: factSources as unknown as Prisma.InputJsonValue,
      isFictional: true,
      ...(input.replyToId === undefined ? {} : { replyToId: await answerable(this.prisma, input.replyToId, userId) }),
      ...(outputAsset ? { outputAssetId: outputAsset.id, thumbnailAssetId: outputAsset.id } : {}),
    };
    let saved;
    if (projectId) {
      const existing = await this.owned(userId, projectId);
      if (existing.kind === 'VIDEO') throw badRequest('Use the video editor to change video projects.');
      saved = await this.prisma.contentProject.update({ where: { id: projectId }, data, include: projectInclude });
    } else {
      saved = await this.prisma.contentProject.create({ data: { ...data, ownerId: userId }, include: projectInclude });
      await this.audit.log({ actorId: userId, action: 'project.created', targetType: 'project', targetId: saved.id, metadata: { kind: saved.kind } });
    }
    return this.projectDto(saved);
  }

  async list(userId: string, kind?: string, cursor?: string) {
    const where: Prisma.ContentProjectWhereInput = { ownerId: userId, deletedAt: null };
    if (kind && ['TEXT', 'MEME', 'IMAGE', 'VIDEO'].includes(kind)) where.kind = kind as ProjectRow['kind'];
    const rows = await this.prisma.contentProject.findMany({
      where,
      include: projectInclude,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 25,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { items: await Promise.all(rows.slice(0, 24).map((r) => this.projectDto(r))), nextCursor: rows.length > 24 ? rows[23]!.id : null };
  }

  async get(userId: string, id: string) {
    return this.projectDto(await this.owned(userId, id));
  }

  async remove(userId: string, id: string) {
    const p = await this.owned(userId, id);
    await this.prisma.$transaction([
      this.prisma.contentProject.update({ where: { id: p.id }, data: { deletedAt: new Date(), posting: Prisma.DbNull } }),
      // The links of its posts elsewhere go with it; that it was taken there still counts.
      this.prisma.videoExport.updateMany({ where: { render: { projectId: p.id } }, data: { url: null, youtubeId: null, views: null, likes: null, comments: null, countsAt: null } }),
    ]);
    if (p.coverAssetId) await this.media.softDelete(p.coverAssetId);
    if (p.mashup !== null) await closeSources(this.prisma, this.media, { projectId: p.id });
    await this.audit.log({ actorId: userId, action: 'project.deleted', targetType: 'project', targetId: id });
    return { ok: true };
  }

  async exportProject(userId: string, id: string): Promise<{ body: Buffer; mime: string; filename: string }> {
    const p = await this.owned(userId, id);
    if (p.kind === 'MEME' && p.memeSpec) {
      const { png } = await this.renderMemePng(userId, p.memeSpec as MemeSpec);
      return { body: png, mime: 'image/png', filename: `sceneai-${p.id}.png` };
    }
    if (p.output) return { body: await this.media.read(p.output), mime: p.output.mime, filename: `sceneai-${p.id}.${p.output.mime.split('/')[1]}` };
    if (p.kind === 'TEXT') return { body: Buffer.from(`${p.body ?? ''}\n\n— made with SceneAi\n`, 'utf8'), mime: 'text/plain; charset=utf-8', filename: `sceneai-${p.id}.txt` };
    throw badRequest('This creation has nothing to export yet — render it first.');
  }
}

export type { ContentProject };
