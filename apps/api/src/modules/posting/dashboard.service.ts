import { Injectable } from '@nestjs/common';
import { type CreditUse, type DashboardDto, type FormatResultDto, isFormatKey, mashupChoicesSchema, type MonthDto, ownFormatId, type TemplateUseDto } from '@sceneai/shared';
import { PrismaService } from '../../common/prisma.service';
import { env } from '../../config/env';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { SourcesService } from '../mashup/sources.service';
import { YoutubeService } from '../mashup/youtube.service';
import { ExportsService } from './exports.service';

const MONTHS = 6;
const MB = 1024 * 1024;
const MAX_ROWS = 6;

const USES: Record<string, CreditUse> = {
  SOURCE_PREPARE: 'analysis',
  MASHUP_PLAN: 'plan',
  MASHUP_EDIT: 'copilot',
  MASHUP_VOICES: 'voice',
  SCENE_VOICE: 'voice',
  VOICE_PROFILE: 'voice',
  STORYBOARD: 'script',
  SCENE_IMAGE: 'pictures',
  VIDEO_ASSETS: 'pictures',
  SCENE_CLIP: 'clips',
};
const useOf = (refType: string | null, type: string | null): CreditUse => (refType === 'render' ? 'render' : refType === 'project' ? 'plan' : (USES[type ?? ''] ?? 'other'));

type Template = Omit<TemplateUseDto, 'count'>;
const keyOf = (t: Template) => `${t.kind}:${t.key}`;

/** What a creator has made, what it took, and how it went down: added up from what is already stored. */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly credits: CreditsService,
    private readonly sources: SourcesService,
    private readonly exports: ExportsService,
    private readonly youtube: YoutubeService,
  ) {}

  private templateOf(p: { mashup: unknown; videoFormat: string | null; memeSpec: unknown }, own: Map<string, string>): Template | null {
    if (p.mashup !== null) {
      const choices = mashupChoicesSchema.parse(p.mashup);
      const name = own.get(ownFormatId(choices.format) ?? '');
      if (name && choices.format) return { kind: 'format', key: choices.format, name };
      return isFormatKey(choices.format) ? { kind: 'format', key: choices.format, name: null } : { kind: 'mode', key: choices.mode, name: null };
    }
    if (p.videoFormat) return { kind: 'video', key: p.videoFormat, name: null };
    const meme = (p.memeSpec as { template?: unknown } | null)?.template;
    return typeof meme === 'string' ? { kind: 'meme', key: meme, name: null } : null;
  }

  async dto(userId: string): Promise<DashboardDto> {
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTHS + 1, 1));
    const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const names = Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
    const [limits, texts, searches, storage, projects, renders, everything, taken, takenAll, spent, analysed, made, formats] = await Promise.all([
      this.plans.limits(userId),
      this.credits.textUsage(userId),
      this.credits.searchUsage(userId),
      this.sources.storageUsed(userId),
      this.prisma.contentProject.count({ where: { ownerId: userId, deletedAt: null } }),
      this.prisma.$queryRaw<{ month: string; videos: number; video: number; render: number }[]>`
        SELECT to_char(r."finishedAt", 'YYYY-MM') AS month, count(*)::int AS videos, coalesce(sum(a."durationMs"), 0)::float8 AS video,
               coalesce(sum(extract(epoch FROM r."finishedAt" - r."startedAt") * 1000), 0)::float8 AS render
        FROM render_jobs r LEFT JOIN media_assets a ON a.id = r."outputAssetId"
        WHERE r."userId" = ${userId} AND r.status = 'SUCCEEDED' AND r."finishedAt" >= ${first} GROUP BY 1`,
      this.prisma.$queryRaw<{ videos: number; video: number; render: number }[]>`
        SELECT count(*)::int AS videos, coalesce(sum(a."durationMs"), 0)::float8 AS video, coalesce(sum(extract(epoch FROM r."finishedAt" - r."startedAt") * 1000), 0)::float8 AS render
        FROM render_jobs r LEFT JOIN media_assets a ON a.id = r."outputAssetId" WHERE r."userId" = ${userId} AND r.status = 'SUCCEEDED'`,
      this.prisma.$queryRaw<{ month: string; n: number }[]>`SELECT to_char("createdAt", 'YYYY-MM') AS month, count(*)::int AS n FROM video_exports WHERE "userId" = ${userId} AND "createdAt" >= ${first} GROUP BY 1`,
      this.prisma.videoExport.count({ where: { userId } }),
      // What was given back is taken off the charge it belongs to, in that charge's month.
      this.prisma.$queryRaw<{ month: string; refType: string | null; type: string | null; credits: number }[]>`
        SELECT to_char(coalesce(c."createdAt", l."createdAt"), 'YYYY-MM') AS month, coalesce(c."refType", l."refType") AS "refType", g.type AS type, (-sum(l.amount))::int AS credits
        FROM credit_ledger l
        LEFT JOIN credit_ledger c ON c.id = l."reversesId"
        LEFT JOIN generation_jobs g ON coalesce(c."refType", l."refType") = 'generation' AND g.id = coalesce(c."refId", l."refId")
        WHERE l."userId" = ${userId} AND l.kind IN ('CHARGE', 'REFUND') AND coalesce(c."createdAt", l."createdAt") >= ${first}
        GROUP BY 1, 2, 3`,
      this.prisma.$queryRaw<{ videos: number; ms: number }[]>`
        SELECT count(*)::int AS videos, coalesce(sum(s."durationMs"), 0)::float8 AS ms
        FROM video_sources s JOIN generation_jobs g ON g.id = s."jobId"
        WHERE g."userId" = ${userId} AND g.type = 'SOURCE_PREPARE' AND g.status = 'SUCCEEDED' AND g."finishedAt" >= ${thisMonth}`,
      // Videos count once they have been made; a meme is made as it is saved.
      this.prisma.contentProject.findMany({ where: { ownerId: userId, OR: [{ outputAssetId: { not: null } }, { kind: 'MEME' }] }, select: { id: true, mashup: true, videoFormat: true, memeSpec: true }, orderBy: { updatedAt: 'desc' }, take: 1000 }),
      this.prisma.mashupFormat.findMany({ where: { ownerId: userId }, select: { id: true, name: true } }),
    ]);
    const own = new Map(formats.map((f) => [f.id, f.name]));
    const templates = new Map<string, TemplateUseDto>();
    const templateBy = new Map<string, Template>();
    for (const p of made) {
      const t = this.templateOf(p, own);
      if (!t) continue;
      templateBy.set(p.id, t);
      const row = templates.get(keyOf(t)) ?? { ...t, count: 0 };
      templates.set(keyOf(t), { ...row, count: row.count + 1 });
    }
    const month = names.at(-1)!;
    const uses = new Map<CreditUse, number>();
    for (const s of spent.filter((x) => x.month === month)) uses.set(useOf(s.refType, s.type), (uses.get(useOf(s.refType, s.type)) ?? 0) + s.credits);
    const creditsIn = (m: string) => spent.filter((s) => s.month === m).reduce((n, s) => n + s.credits, 0);
    const months: MonthDto[] = names.map((m) => {
      const r = renders.find((x) => x.month === m);
      return { month: m, videos: r?.videos ?? 0, videoMs: Math.round(r?.video ?? 0), renderMs: Math.round(r?.render ?? 0), credits: creditsIn(m), exports: taken.find((x) => x.month === m)?.n ?? 0 };
    });
    const all = everything[0]!;
    return {
      months,
      all: { videos: all.videos, videoMs: Math.round(all.video), renderMs: Math.round(all.render), exports: takenAll },
      usage: {
        credits: creditsIn(month),
        projects: { used: projects, limit: limits.maxSavedProjects },
        texts: { used: texts, limit: limits.dailyTextGenerations },
        searches: this.youtube.searches ? { used: searches, limit: limits.dailyVideoSearches } : null,
        storage: { usedMb: Math.round((storage / MB) * 10) / 10, limitMb: limits.storageMb },
        analysed: { videos: analysed[0]!.videos, ms: Math.round(analysed[0]!.ms) },
        byUse: [...uses].map(([use, credits]) => ({ use, credits })).filter((u) => u.credits > 0).sort((a, b) => b.credits - a.credits),
      },
      templates: [...templates.values()].sort((a, b) => b.count - a.count).slice(0, MAX_ROWS),
      results: limits.creatorAnalytics ? { formats: await this.results(userId, templateBy), youtube: !!env.YOUTUBE_API_KEY } : null,
    };
  }

  /** How each comedy format went down: reactions here, and the post YouTube counted most views for. */
  private async results(userId: string, templateBy: Map<string, Template>): Promise<FormatResultDto[]> {
    await this.exports.refresh(userId);
    const [posts, onYoutube] = await Promise.all([
      this.prisma.post.findMany({ where: { authorId: userId, deletedAt: null, projectId: { not: null } }, select: { projectId: true, reactionCount: true, commentCount: true, shareCount: true }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      this.prisma.videoExport.findMany({ where: { userId, views: { not: null }, url: { not: null } }, orderBy: { views: 'desc' }, take: 500, include: { render: { select: { projectId: true, project: { select: { title: true, deletedAt: true } } } } } }),
    ]);
    const rows = new Map<string, FormatResultDto>();
    const rowOf = (projectId: string) => {
      const t = templateBy.get(projectId);
      if (!t) return null;
      const row = rows.get(keyOf(t)) ?? { ...t, posts: 0, reactions: 0, comments: 0, shares: 0, topOnYoutube: null };
      rows.set(keyOf(t), row);
      return row;
    };
    for (const p of posts) {
      const row = rowOf(p.projectId!);
      if (!row) continue;
      row.posts += 1;
      row.reactions += p.reactionCount;
      row.comments += p.commentCount;
      row.shares += p.shareCount;
    }
    // Most views first, so the first of each format is its top one.
    for (const e of onYoutube) {
      if (e.render.project.deletedAt) continue;
      const row = rowOf(e.render.projectId);
      if (row && !row.topOnYoutube) row.topOnYoutube = { title: e.render.project.title, views: e.views!, url: e.url! };
    }
    return [...rows.values()].sort((a, b) => b.reactions + b.comments + b.shares - (a.reactions + a.comments + a.shares) || b.posts - a.posts).slice(0, 10);
  }
}
