import { Injectable } from '@nestjs/common';
import { braidsFor, isChantScene, isTalkScene, rivalOf, simSceneOf, MY_VOICE, voiceSpeechSchema, type AspectRatio, dimensionsFor, type MusicTrack, type SceneSimulation, sceneSimulationSchema, type VideoSettings, videoSettingsSchema, wordsFromMs } from '@sceneai/shared';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import type { RenderJob } from '../../generated/prisma/client';
import { ProviderError } from '../ai/types';
import { CreditsService } from '../billing/credits.service';
import { GamificationService } from '../gamification/gamification.service';
import { JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { lookBrand } from './look';
import { chantOf, linesOf } from '../video/animate';
import { frameLook, friendIn } from '../video/frame-look';
import { prepareScenes } from './prepare';
import { NotificationsService } from '../notifications/notifications.service';
import { AssetGenerator } from './media.processor';
import { musicFile } from './music';
import { extractThumbnail, layout, render, type RenderScene } from './renderer';

interface Snapshot {
  settings: VideoSettings;
  scenes: { id: string; order: number; durationMs: number; caption: string; narration: string; motion: string; transition: string; visualPrompt: string }[];
}

class RenderCancelled extends Error {}

@Injectable()
export class RenderProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly media: MediaService,
    private readonly credits: CreditsService,
    private readonly notifications: NotificationsService,
    private readonly gamification: GamificationService,
    private readonly assets: AssetGenerator,
  ) {}

  private async cancelled(id: string) {
    const j = await this.prisma.renderJob.findUnique({ where: { id }, select: { status: true } });
    return j?.status === 'CANCEL_REQUESTED';
  }

  async process(renderJobId: string, attempt: number, maxAttempts: number) {
    const job = await this.prisma.renderJob.findUnique({ where: { id: renderJobId } });
    if (!job) return;
    if (['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(job.status)) return;
    if (job.status === 'CANCEL_REQUESTED') return this.finishCancelled(job);
    const workDir = await mkdtemp(path.join(os.tmpdir(), `sceneai-render-${job.id}-`));
    const started = Date.now();
    try {
      await this.jobs.updateRender(job.id, { status: 'RUNNING', startedAt: job.startedAt ?? new Date(), attempts: { increment: 1 }, stage: 'assets', progress: 2, message: 'Gathering scenes…' });
      await this.run(job, workDir);
      metrics.inc('render_jobs_total', { result: 'ok' });
      metrics.set('render_job_last_duration_ms', Date.now() - started);
      metrics.inc('render_job_duration_seconds_sum', {}, (Date.now() - started) / 1000);
      metrics.inc('render_job_duration_seconds_count');
    } catch (err) {
      if (err instanceof RenderCancelled) {
        await this.finishCancelled(job);
        return;
      }
      const retryable = !(err instanceof ProviderError) || err.retryable;
      if (retryable && attempt < maxAttempts) {
        await this.jobs.updateRender(job.id, { status: 'QUEUED', message: 'Render hiccup — retrying…' });
        throw err;
      }
      logger.error({ err, renderJobId }, 'render failed');
      await this.credits.refundCharge(`render:${job.id}`, 'render failed');
      await this.jobs.updateRender(job.id, {
        status: 'FAILED',
        error: err instanceof ProviderError ? err.userMessage : 'The render failed. Your credits have been refunded — please try again.',
        message: null,
        finishedAt: new Date(),
      });
      await this.prisma.contentProject.update({ where: { id: job.projectId }, data: { status: 'READY' } });
      await this.notifications.create({ userId: job.userId, type: 'render', message: { key: 'render_failed' }, href: `/studio/video/${job.projectId}` });
      metrics.inc('render_jobs_total', { result: 'failed' });
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async finishCancelled(job: RenderJob) {
    await this.credits.refundCharge(`render:${job.id}`, 'render cancelled');
    await this.jobs.updateRender(job.id, { status: 'CANCELLED', message: 'Render cancelled — credits refunded', finishedAt: new Date() });
    await this.prisma.contentProject.update({ where: { id: job.projectId }, data: { status: 'READY' } });
  }

  private async run(job: RenderJob, workDir: string) {
    const snapshot = job.snapshot as unknown as Snapshot;
    const settings = videoSettingsSchema.parse(snapshot.settings);
    const project = await this.prisma.contentProject.findUniqueOrThrow({ where: { id: job.projectId }, include: { club: true, rivalClub: true } });
    const order = snapshot.scenes.sort((a, b) => a.order - b.order);

    // Stage 1 — make sure every scene has its visual and voiceover.
    const rows = await this.prisma.contentScene.findMany({ where: { id: { in: order.map((s) => s.id) } }, include: { image: true, voice: true } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const live = order.filter((s) => byId.has(s.id));
    if (live.length < 2) throw new ProviderError('scenes missing', 'render', false, 'Scenes were deleted while the render was queued. Please render again.');
    const missing = live.filter((s) => !byId.get(s.id)!.imageAssetId || (settings.voiceEnabled && !byId.get(s.id)!.voiceAssetId && s.narration.trim()));
    for (const [i, s] of missing.entries()) {
      if (await this.cancelled(job.id)) throw new RenderCancelled();
      await this.jobs.updateRender(job.id, { stage: 'assets', progress: 2 + Math.round((i / missing.length) * 28), message: `Preparing scene ${s.order + 1}…` });
      const row = byId.get(s.id)!;
      if (!row.imageAssetId) await this.assets.sceneVisual(project, row, settings);
      // Re-read the scene: animating it may have lengthened it, and the voice must not shorten it again.
      const now = await this.prisma.contentScene.findUnique({ where: { id: s.id } });
      if (now && settings.voiceEnabled && !now.voiceAssetId && now.narration.trim()) await this.assets.sceneVoice(project, now, settings);
    }
    const fresh = await this.prisma.contentScene.findMany({ where: { id: { in: live.map((s) => s.id) } }, include: { image: true, voice: true, clip: true } });
    const freshById = new Map(fresh.map((r) => [r.id, r]));

    // Stage 2 — download assets into the scratch directory.
    await this.jobs.updateRender(job.id, { stage: 'assets', progress: 32, message: 'Loading visuals and audio…' });
    await mkdir(path.join(workDir, 'in'), { recursive: true });
    const scenes: RenderScene[] = [];
    const sims: (SceneSimulation | null)[] = [];
    const clips: (string | null)[] = [];
    let aiVoice = false;
    for (const [i, s] of live.entries()) {
      const row = freshById.get(s.id)!;
      if (!row.image) throw new ProviderError('image missing', 'render', false, 'A scene is missing its visual.');
      const imagePath = path.join(workDir, 'in', `scene${i}.${row.image.mime.split('/')[1]}`);
      await this.media.downloadTo(row.image, imagePath);
      let voicePath: string | null = null;
      if (settings.voiceEnabled && row.voice) {
        voicePath = path.join(workDir, 'in', `voice${i}.${row.voice.mime === 'audio/mpeg' ? 'mp3' : 'wav'}`);
        await this.media.downloadTo(row.voice, voicePath);
        if (row.voice.source === 'GENERATED' && row.voice.prompt?.startsWith(`${MY_VOICE}|`)) aiVoice = true;
      }
      // Voice generation may have lengthened the scene; never cut a line short.
      const durationMs = Math.max(s.durationMs, row.durationMs);
      const sim = sceneSimulationSchema.safeParse(row.simulation);
      sims.push(sim.success ? sim.data : null);
      // An AI video clip is the scene's footage.
      let clipPath: string | null = null;
      if (row.clip && !row.clip.deletedAt) {
        clipPath = path.join(workDir, 'in', `clip${i}.mp4`);
        await this.media.downloadTo(row.clip, clipPath);
      }
      clips.push(clipPath);
      // Two people talking face to face: acted out, with bubbles in place of the caption.
      const lines = sim.success && isTalkScene(sim.data.moment) ? linesOf(row) : null;
      const talk = lines ? { lines, speech: voiceSpeechSchema.nullable().catch(null).parse(row.voice?.speech ?? null), bubbles: settings.speechBubbles, braids: braidsFor(settings, project.language) } : null;
      // A chant: seen in the stand or the street, its words lighting up in place of the caption; heard anywhere.
      const words = chantOf(row);
      const chant = words ? { chant: words, own: row.voice?.source === 'UPLOAD', speech: voiceSpeechSchema.nullable().catch(null).parse(row.voice?.speech ?? null), words: settings.speechBubbles } : null;
      const lit = !!chant?.words && sim.success && isChantScene(sim.data.moment);
      scenes.push({ imagePath, voicePath, voiceDurationMs: row.voice?.durationMs ?? null, durationMs, motion: s.motion, transition: i === 0 ? 'fade' : s.transition, caption: talk?.bubbles || lit ? '' : s.caption, wordsFromMs: wordsFromMs(sim.data, durationMs), talk, chant });
    }

    // Stage 3 — compose with FFmpeg.
    if (await this.cancelled(job.id)) throw new RenderCancelled();
    const { width, height } = dimensionsFor(settings.aspectRatio as AspectRatio, job.resolution === 720 ? 720 : 1080);
    // Movement for every scene: simulations are animated, pictures pop in and float (matchday).
    const matchday = settings.look === 'matchday';
    const colours = lookBrand(project.club, project.rivalClub, project.language === 'am' ? 'am' : 'en');
    const brand = matchday ? colours : undefined;
    const friend = await friendIn(this.prisma, project.id);
    const { soundTrack, beatTrack } = await prepareScenes({
      scenes,
      sims,
      clips,
      matchday,
      brand: colours,
      width,
      height,
      dir: path.join(workDir, 'in'),
      seed: project.id,
      look: { ...(await frameLook({ prisma: this.prisma, media: this.media }, project, settings)), friend: friend?.fan ?? null },
      soundEffects: settings.soundEffects,
      screenText: settings.screenText,
      beforeAnimate: async (i) => {
        if (await this.cancelled(job.id)) throw new RenderCancelled();
        await this.jobs.updateRender(job.id, { stage: 'assets', progress: 33, message: `Animating scene ${i + 1}…` });
      },
    });
    const outPath = path.join(workDir, 'out.mp4');
    let lastWrite = 0;
    const handle = await render(
      { scenes, settings, width, height, musicPath: await musicFile(settings.musicTrack as MusicTrack), soundTrack, beatTrack, workDir, outPath, watermark: settings.watermark, aiVoice: aiVoice ? (project.language === 'am' ? 'am' : 'en') : null, brand },
      (fraction) => {
        const now = Date.now();
        if (now - lastWrite < 900) return;
        lastWrite = now;
        void this.jobs.updateRender(job.id, { stage: 'compose', progress: 35 + Math.round(fraction * 55), message: 'Cutting scenes, captions and sound together…' });
        void this.cancelled(job.id).then((c) => c && handle.kill());
      },
    );
    await this.jobs.updateRender(job.id, { stage: 'compose', progress: 35, message: 'Cutting scenes, captions and sound together…' });
    try {
      await handle.done;
    } catch (err) {
      if (await this.cancelled(job.id)) throw new RenderCancelled();
      throw err;
    }

    // Stage 4 — store the output and a poster frame.
    await this.jobs.updateRender(job.id, { stage: 'publish', progress: 93, message: 'Uploading your video…' });
    const thumbPath = path.join(workDir, 'thumb.jpg');
    await extractThumbnail(outPath, thumbPath).catch((err) => logger.warn({ err }, 'thumbnail failed'));
    const video = await readFile(outPath);
    const durationMs = layout(scenes).totalMs;
    const out = await this.media.put({ ownerId: job.userId, kind: 'VIDEO', source: 'RENDER', body: video, mime: 'video/mp4', width, height, durationMs, provider: 'ffmpeg' });
    let thumbId: string | null = null;
    try {
      const thumb = await readFile(thumbPath);
      const sharp = (await import('sharp')).default;
      const webp = await sharp(thumb).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      thumbId = (await this.media.put({ ownerId: job.userId, kind: 'IMAGE', source: 'RENDER', body: webp.data, mime: 'image/webp', width: webp.info.width, height: webp.info.height })).id;
    } catch {
      /* thumbnail is optional */
    }
    // Whether a friend's fan is in this video, for the post to name them. If they left while it was being made, it has to be made again before it can be posted.
    // (In a shootout their name is on the board, whoever plays for them.)
    const shown = !!friend && sims.some((s, i) => s && (s.shootout || (friend.fan && (scenes[i]!.talk || rivalOf(simSceneOf(s)) >= 0))));
    await this.prisma.fanInvite.updateMany({ where: { liveProjectId: project.id }, data: { renderedAt: null } });
    const stillIn = !shown || (await this.prisma.fanInvite.updateMany({ where: { id: friend.inviteId, status: 'ACCEPTED' }, data: { renderedAt: new Date() } })).count > 0;
    await this.prisma.contentProject.update({ where: { id: project.id }, data: { status: stillIn ? 'RENDERED' : 'READY', outputAssetId: out.id, ...(thumbId ? { thumbnailAssetId: thumbId } : {}) } });
    await this.jobs.updateRender(job.id, { status: 'SUCCEEDED', progress: 100, stage: 'done', message: 'Your video is ready', output: { connect: { id: out.id } }, finishedAt: new Date() });
    await this.notifications.create({ userId: job.userId, type: 'render', message: { key: 'render_ready', title: project.title }, href: `/studio/video/${project.id}`, dedupeKey: `render:${job.id}` });
    await this.gamification.awardBadge(job.userId, 'director', project.id);
  }
}
