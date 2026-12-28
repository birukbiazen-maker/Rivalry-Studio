import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import {
  type AspectRatio, ASPECT_RATIOS, type CoverLook, coverSvg, creditText, isFormatKey, type MakeCoverInput, mashupChoicesSchema, plainLine, type PostFacts, type PostingDto, type PostPack, postPackSchema, type SavePostInput, type TimelineClip,
  timelineClipSchema, videoSettingsSchema, writePost,
} from '@sceneai/shared';
import { z } from 'zod';
import { AppError, conflict, notFound } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ProviderError, TEXT_PROVIDER, type TextProvider } from '../ai/types';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { clipTimes, stillOf } from '../mashup/compose';
import { runFfmpeg } from '../media/ffmpeg';
import { MediaService } from '../media/media.service';
import { svgToPng } from '../media/raster';
import { ModerationService } from '../moderation/moderation.service';
import { StudioService } from '../studio/studio.service';
import { ExportsService, type FinishedRender, renderInclude } from './exports.service';
import { type VideoWords, writeWithAi } from './post-writer';

type Owned = Awaited<ReturnType<StudioService['owned']>>;

const coverSchema = z.object({ headline: z.string(), look: z.string(), place: z.enum(['top', 'bottom']), atMs: z.number(), renderId: z.string() });
/** What a render kept of the video it made. */
const snapshotSchema = z.object({
  settings: videoSettingsSchema,
  scenes: z.array(z.object({ order: z.number(), durationMs: z.number(), caption: z.string().default(''), narration: z.string().default('') })).default([]),
  mashup: z.object({ clips: z.array(timelineClipSchema) }).optional(),
});
type Made = z.infer<typeof snapshotSchema>;

const PICTURES = 4;
/** The clips whose picture tells the joke, before the others. */
const TELLING: TimelineClip['role'][] = ['punchline', 'twist', 'reaction', 'hook'];
/** YouTube takes thumbnails of up to 2 MB. */
const MAX_COVER_BYTES = 2_000_000;
/** The creator's own file isn't fetched for one picture when it is bigger than this. */
const MAX_SOURCE_BYTES = 200_000_000;
const NEW_TITLES = new Set(['New mashup', 'አዲስ ቅንብር']);

/** Good moments for a thumbnail, best first. */
function picturesOf(made: Made, durationMs: number): number[] {
  const inside = (ms: number) => Math.round(Math.min(Math.max(ms, 0), Math.max(0, durationMs - 200)));
  if (made.mashup) {
    const { clips } = made.mashup;
    const times = clipTimes(clips);
    const rank = (c: Pick<TimelineClip, 'role'>) => (TELLING.includes(c.role) ? TELLING.indexOf(c.role) : TELLING.length);
    return clips
      .map((c, i) => ({ c, at: times[i]!.startMs + times[i]!.transitionMs + (c.durationMs - times[i]!.transitionMs) * 0.55 }))
      .sort((a, b) => rank(a.c) - rank(b.c))
      .slice(0, PICTURES)
      .map((x) => inside(x.at));
  }
  // The scenes of a cartoon, by their share of the finished video: a voice-over may have stretched them.
  const scenes = [...made.scenes].sort((a, b) => a.order - b.order);
  const whole = scenes.reduce((n, s) => n + s.durationMs, 0) || 1;
  let before = 0;
  const middles = scenes.map((s) => {
    const at = ((before + s.durationMs * 0.55) / whole) * durationMs;
    before += s.durationMs;
    return inside(at);
  });
  return [...middles.slice(-2).reverse(), ...middles.slice(0, -2)].slice(0, PICTURES);
}

/** Gets a finished video ready for YouTube, TikTok and Instagram: its words and its thumbnail. */
@Injectable()
export class PostingService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(TEXT_PROVIDER) private readonly text: TextProvider,
    private readonly moderation: ModerationService,
    private readonly credits: CreditsService,
    private readonly plans: PlansService,
    private readonly media: MediaService,
    private readonly studio: StudioService,
    private readonly exports: ExportsService,
  ) {}

  /** The caller's project and its newest finished video. */
  private async finished(userId: string, projectId: string): Promise<{ p: Owned; render: FinishedRender; made: Made; durationMs: number }> {
    const p = await this.studio.owned(userId, projectId);
    const render = await this.prisma.renderJob.findFirst({ where: { projectId, status: 'SUCCEEDED', output: { deletedAt: null } }, include: renderInclude, orderBy: { finishedAt: 'desc' } });
    if (!render?.output) throw conflict('Make the video first. Then we get it ready to post.', 'not_made_yet');
    return { p, render, made: snapshotSchema.parse(render.snapshot), durationMs: render.output.durationMs ?? 0 };
  }

  private facts(p: Owned, seed: number): PostFacts {
    const choices = p.mashup === null ? null : mashupChoicesSchema.parse(p.mashup);
    const name = (c: Owned['club']) => (c ? [(p.language === 'am' && c.nameAm) || c.name] : []);
    return {
      language: p.language,
      joke: choices && (isFormatKey(choices.format) ? choices.format : choices.mode),
      storyline: p.logline,
      title: NEW_TITLES.has(p.title) ? null : p.title,
      clubs: [...name(p.club), ...name(p.rivalClub)],
      seed,
    };
  }

  /** The saved words, or the app's own when there are none yet, or none in the language the video now has. */
  private packOf(p: Owned): PostPack {
    const saved = postPackSchema.safeParse(p.posting);
    return saved.success && (saved.data.by === 'you' || saved.data.language === p.language) ? saved.data : writePost(this.facts(p, 0));
  }

  /** The reused videos (Creative Commons) that pictures in the finished one come from. */
  private async credit(p: Owned, made: Made): Promise<string | null> {
    if (!made.mashup) return null;
    const used = await this.prisma.videoSource.findMany({ where: { projectId: p.id, id: { in: made.mashup.clips.map((c) => c.sourceId) }, license: 'creativeCommon', youtubeId: { not: null } }, orderBy: { order: 'asc' } });
    return creditText(p.language, used.map((s) => ({ title: s.youtubeTitle ?? s.title, channel: s.channel ?? 'YouTube', youtubeId: s.youtubeId! })));
  }

  async dto(userId: string, projectId: string): Promise<PostingDto> {
    const { p, render, made, durationMs } = await this.finished(userId, projectId);
    const [video, limits, used, costs, credit] = await Promise.all([this.exports.dto(render), this.plans.limits(userId), this.credits.textUsage(userId), this.plans.costs(), this.credit(p, made)]);
    const cover = coverSchema.safeParse(p.cover);
    const file = cover.success && render.project.coverImage ? await this.media.ref(render.project.coverImage) : null;
    return {
      projectId,
      video,
      pack: this.packOf(p),
      credit,
      ai: { writes: !this.text.info.isDevelopment, used, limit: limits.dailyTextGenerations },
      cover: cover.success && file ? { ...cover.data, look: cover.data.look as CoverLook, file } : null,
      pictures: picturesOf(made, durationMs),
      uprightCredits: made.settings.aspectRatio === '9:16' ? null : Math.ceil(durationMs / 15_000) * costs.video_render_per_15s,
      readsViews: this.exports.readsViews,
    };
  }

  private async savePack(projectId: string, pack: PostPack) {
    await this.prisma.contentProject.update({ where: { id: projectId }, data: { posting: pack as unknown as Prisma.InputJsonValue } });
  }

  /** Other words. An AI writes them where there is one; the app's own rules do otherwise, and whenever it fails. */
  async write(userId: string, projectId: string, idempotencyKey: string): Promise<PostingDto> {
    const { p, made } = await this.finished(userId, projectId);
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing?.status === 'SUCCEEDED') return this.dto(userId, projectId);
    if (existing?.status === 'RUNNING') throw conflict('That is being written already.', 'in_progress');
    const before = this.packOf(p);
    const byRules = () => {
      // The next ones that differ from what is there.
      const tries = Array.from({ length: 12 }, (_, i) => writePost(this.facts(p, (Date.now() % 1000) + i)));
      return tries.find((t) => t.title !== before.title && !t.titles.every((x) => before.titles.includes(x))) ?? tries[0]!;
    };
    if (this.text.info.isDevelopment) {
      await this.savePack(projectId, byRules());
      return this.dto(userId, projectId);
    }

    await this.credits.consumeTextQuota(userId);
    const start = { status: 'RUNNING' as const, startedAt: new Date(), error: null };
    const job = existing
      ? await this.prisma.generationJob.update({ where: { id: existing.id }, data: { ...start, attempts: { increment: 1 } } })
      : await this.prisma.generationJob.create({ data: { ...start, userId, projectId, type: 'POSTING', idempotencyKey, input: {}, attempts: 1 } });
    const facts = this.facts(p, 0);
    const video: VideoWords = {
      language: facts.language,
      title: facts.title,
      storyline: facts.storyline,
      words: (made.mashup ? made.mashup.clips.flatMap((c) => [c.caption, plainLine(c.say)]) : [...made.scenes].sort((a, b) => a.order - b.order).flatMap((s) => [s.caption, s.narration])).map((w) => w.trim()).filter(Boolean),
      clubs: facts.clubs,
      cartoon: !made.mashup,
    };
    try {
      const { pack, info, usage, refused } = await writeWithAi(this.text, this.moderation, video, before);
      if (!pack) logger.warn({ refused }, 'words for posting refused twice; using our own');
      await this.savePack(projectId, pack ?? byRules());
      if (!pack) await this.credits.releaseTextQuota(userId);
      await this.prisma.generationJob.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', progress: 100, provider: info.name, model: info.model, ...usage, output: { by: pack ? 'ai' : 'rules' }, finishedAt: new Date() } });
      metrics.inc('ai_generations_total', { type: 'posting', provider: info.name, result: pack ? 'ok' : 'refused' });
    } catch (err) {
      await this.credits.releaseTextQuota(userId);
      const said = err instanceof ProviderError ? err.userMessage : null;
      await this.prisma.generationJob.update({ where: { id: job.id }, data: { status: 'FAILED', error: said ?? 'Something went wrong.', finishedAt: new Date() } });
      metrics.inc('ai_generations_total', { type: 'posting', provider: this.text.info.name, result: 'error' });
      if (said) throw new AppError(503, 'generation_failed', said);
      throw err;
    }
    return this.dto(userId, projectId);
  }

  /** The creator's own words, as they will stand under their name on other platforms. */
  async save(userId: string, projectId: string, input: SavePostInput): Promise<PostingDto> {
    const p = await this.studio.owned(userId, projectId);
    await this.moderation.assertAllowed([input.title, input.description, input.hashtags.join(' ')].join('\n'), { surface: 'post' });
    const before = this.packOf(p);
    await this.savePack(projectId, { ...before, ...input, language: p.language, by: 'you' });
    return this.dto(userId, projectId);
  }

  /** The picture itself: from the creator's own footage, where no caption is burnt in, or else from the finished video. */
  private async picture(render: FinishedRender, made: Made, atMs: number, W: number, H: number, dir: string): Promise<string> {
    const out = path.join(dir, 'picture.png');
    if (made.mashup) {
      const { clips } = made.mashup;
      const times = clipTimes(clips);
      const i = Math.max(0, times.findLastIndex((t) => t.startMs + t.transitionMs / 2 <= atMs));
      const clip = clips[i]!;
      const source = await this.prisma.videoSource.findFirst({ where: { id: clip.sourceId, projectId: render.projectId, status: 'READY', video: { deletedAt: null, bytes: { lte: MAX_SOURCE_BYTES } } }, include: { video: true } });
      if (source?.video) {
        try {
          const file = path.join(dir, 'source.mp4');
          await this.media.downloadTo(source.video, file);
          await stillOf({ source: { file, width: source.width ?? source.video.width!, height: source.height ?? source.video.height!, hasSound: source.hasSound }, clip, atMs: atMs - times[i]!.startMs, W, H, out });
          await readFile(out);
          return out;
        } catch (err) {
          logger.warn({ err }, 'no picture from the source; taking it from the finished video');
        }
      }
    }
    const file = path.join(dir, 'video.mp4');
    await this.media.downloadTo(render.output!, file);
    await runFfmpeg(['-nostdin', '-ss', (atMs / 1000).toFixed(3), '-i', file, '-frames:v', '1', '-vf', `scale=${W}:${H}`, out], 30_000);
    return out;
  }

  async makeCover(userId: string, projectId: string, input: MakeCoverInput): Promise<PostingDto> {
    const { render, made, durationMs } = await this.finished(userId, projectId);
    if (render.id !== input.renderId) throw conflict('This video has been made again. Look at the new one first.', 'made_again');
    if (input.headline) await this.moderation.assertAllowed(input.headline, { surface: 'post' });
    const atMs = Math.min(input.atMs, Math.max(0, durationMs - 200));
    const { width: W, height: H } = ASPECT_RATIOS[made.settings.aspectRatio as AspectRatio];
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sceneai-cover-'));
    try {
      const sharp = (await import('sharp')).default;
      const picture = sharp(await this.picture(render, made, atMs, W, H, dir)).composite([{ input: svgToPng(coverSvg({ w: W, h: H, headline: input.headline, look: input.look, place: input.place })) }]);
      const flat = await picture.png({ compressionLevel: 1 }).toBuffer();
      let body = Buffer.alloc(0);
      for (const quality of [90, 80, 65, 45]) {
        body = await sharp(flat).jpeg({ quality, mozjpeg: true }).toBuffer();
        if (body.length <= MAX_COVER_BYTES) break;
      }
      const asset = await this.media.put({ ownerId: userId, kind: 'IMAGE', source: 'RENDER', body, mime: 'image/jpeg', width: W, height: H });
      const cover = { headline: input.headline, look: input.look, place: input.place, atMs, renderId: render.id };
      const old = await this.prisma.$transaction(async (tx) => {
        // Two made at the same moment follow each other, so that neither file is left behind.
        const [row] = await tx.$queryRaw<{ coverAssetId: string | null }[]>`SELECT "coverAssetId" FROM content_projects WHERE id = ${projectId} FOR UPDATE`;
        await tx.contentProject.update({ where: { id: projectId }, data: { coverAssetId: asset.id, cover } });
        return row?.coverAssetId ?? null;
      });
      if (old) await this.media.softDelete(old);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
    return this.dto(userId, projectId);
  }

  async removeCover(userId: string, projectId: string): Promise<PostingDto> {
    const p = await this.studio.owned(userId, projectId);
    if (!p.coverAssetId) throw notFound('That thumbnail');
    await this.prisma.contentProject.update({ where: { id: projectId }, data: { coverAssetId: null, cover: { deleted: true } } });
    await this.media.softDelete(p.coverAssetId);
    return this.dto(userId, projectId);
  }

  sweep() {
    return this.exports.sweep();
  }
}
