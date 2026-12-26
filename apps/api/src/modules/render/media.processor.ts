import { Inject, Injectable } from '@nestjs/common';
import {
  type Chant,
  chantMs,
  chantPlan,
  chantSchema,
  isChantScene,
  clipSecondsFor,
  ASPECT_RATIOS,
  type AspectRatio,
  type CreateVideoProjectInput,
  defaultVideoSettings,
  type Delivery,
  dimensionsFor,
  fitDurations,
  type GenerateImageInput,
  lookBrand,
  MEME_FORMATS,
  MY_VOICE,
  type AnimatedScene,
  isFanScene,
  isTalkScene,
  rivalVoice,
  type SceneLine,
  sceneCountFor,
  sceneLinesSchema,
  talkMs,
  TRANSITION_MS,
  simSceneMs,
  type VideoSettings,
  videoSettingsSchema,
} from '@sceneai/shared';
import { UnrecoverableError } from 'bullmq';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { type Club, type ContentProject, type ContentScene, type GenerationJob, Prisma } from '../../generated/prisma/client';
import { withRetry } from '../ai/resilience';
import { IMAGE_PROVIDER, type ImageProvider, ProviderError, SPEECH_PROVIDER, type SpeechProvider, type SpeechResult, TEXT_PROVIDER, type TextProvider, VIDEO_CLIP_PROVIDER, type VideoClipProvider } from '../ai/types';
import { env } from '../../config/env';
import { clipPosterPng } from './ai-clip';
import { chantVoice, chantWordsToSay, CROWD_VOICES } from './chant-voice';
import { joinLines, voiceSamples } from './dialogue';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import type { TeasedFriend } from '../predictions/tease';
import type { AnsweredPost } from '../community/post-refs';
import type { ContextFact, PlayedMatch } from '../football/football.service';
import { CancelledError } from '../jobs/cancelled';
import { JobsService } from '../jobs/jobs.service';
import { recordedLines, type SpokenLine } from '../mashup/commentary';
import { MashupProcessor } from '../mashup/mashup.processor';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { writeScript } from '../studio/script-writer';
import { devClub } from '../studio/studio.service';
import { frameLook } from '../video/frame-look';
import { animatedBeats, makeRoomForMoments, scenePosterPng, sceneNeeds } from '../video/moments';
import { animateSceneInPlace, chantOf, linesOf } from '../video/animate';
import { VoiceProfilesService } from '../voice/voice-profiles.service';
import { lengthFor, lengthForTalk, lengthForVoice } from '../video/scene-length';


type ProjectWithClubs = ContentProject & { club: Club | null; rivalClub: Club | null };

/** Generates scene visuals and voiceovers; shared by asset jobs and the renderer. */
@Injectable()
export class AssetGenerator {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    @Inject(IMAGE_PROVIDER) private readonly images: ImageProvider,
    @Inject(SPEECH_PROVIDER) private readonly speech: SpeechProvider,
    @Inject(VIDEO_CLIP_PROVIDER) private readonly clips: VideoClipProvider,
    private readonly voices: VoiceProfilesService,
  ) {}

  palette(project: ProjectWithClubs) {
    return {
      primary: project.club?.primaryColor ?? '#0E5C3A',
      secondary: project.rivalClub?.primaryColor ?? project.club?.secondaryColor ?? '#C6F432',
    };
  }

  async sceneImage(project: ProjectWithClubs, scene: ContentScene, settings: VideoSettings, signal?: AbortSignal) {
    const { width, height } = ASPECT_RATIOS[settings.aspectRatio as AspectRatio];
    const res = await withRetry({ retries: 2, label: 'scene-image' }, () =>
      this.images.generate({
        prompt: scene.visualPrompt || scene.caption || 'Football stadium under floodlights',
        style: settings.visualStyle,
        width,
        height,
        palette: this.palette(project),
        labels: { home: project.club?.shortName, away: project.rivalClub?.shortName },
        seed: `${scene.id}:${Date.now()}`,
        signal,
      }),
    );
    const asset = await this.media.put({
      ownerId: project.ownerId,
      kind: 'IMAGE',
      source: 'GENERATED',
      body: res.png,
      mime: 'image/png',
      width: res.width,
      height: res.height,
      provider: res.info.name,
      prompt: scene.visualPrompt,
    });
    // A new picture replaces an animation or an AI clip: the scene becomes a picture scene.
    await this.prisma.contentScene.update({ where: { id: scene.id }, data: { imageAssetId: asset.id, simulation: Prisma.DbNull, clipAssetId: null } });
    return { asset, cost: res.usage.costMicrosUsd, provider: res.info };
  }

  /**
   * A scene's visual, as the video's settings say: animated from its words (free, the
   * default) or an AI picture (credits).
   */
  async sceneVisual(project: ProjectWithClubs, scene: ContentScene, settings: VideoSettings, signal?: AbortSignal) {
    if (settings.visuals === 'pictures') return this.sceneImage(project, scene, settings, signal);
    const { asset } = await animateSceneInPlace({ prisma: this.prisma, media: this.media }, project, scene, settings);
    return { asset, cost: 0, provider: { name: 'moment-illustrator', model: 'simulation', isDevelopment: false } };
  }

  /**
   * An AI video clip of the scene, from its words, by the configured AI video service. It
   * starts from the scene's own generated picture (an AI picture or an animation's poster)
   * when there is one, never from a fan's upload, so no real person's photo is ever
   * animated. The clip becomes the scene's footage; a frame of it becomes its picture.
   */
  async sceneClip(project: ProjectWithClubs, scene: ContentScene, settings: VideoSettings, seconds: number, onProgress?: (percent: number) => void, signal?: AbortSignal) {
    const { width, height } = ASPECT_RATIOS[settings.aspectRatio as AspectRatio];
    const picture = env.AI_VIDEO_START_FROM_PICTURE && scene.imageAssetId ? await this.prisma.mediaAsset.findUnique({ where: { id: scene.imageAssetId } }) : null;
    const startImage = picture && picture.kind === 'IMAGE' && picture.source === 'GENERATED' && !picture.deletedAt ? await this.media.read(picture) : undefined;
    const res = await this.clips.generate({
      prompt: scene.visualPrompt || scene.caption || scene.narration || 'Football fans celebrating in the stands',
      seconds,
      width,
      height,
      palette: this.palette(project),
      startImage,
      signal,
      onProgress,
    });
    const clip = await this.media.put({ ownerId: project.ownerId, kind: 'VIDEO', source: 'GENERATED', body: res.mp4, mime: 'video/mp4', width: res.width, height: res.height, durationMs: res.seconds * 1000, provider: res.info.name, prompt: scene.visualPrompt });
    const poster = await this.media.put({ ownerId: project.ownerId, kind: 'IMAGE', source: 'GENERATED', body: await clipPosterPng(res.mp4, res.seconds, width, height), mime: 'image/png', width, height, provider: res.info.name, prompt: scene.visualPrompt });
    await this.prisma.contentScene.update({ where: { id: scene.id }, data: { clipAssetId: clip.id, imageAssetId: poster.id, simulation: Prisma.DbNull } });
    return { asset: clip, cost: res.usage.costMicrosUsd, provider: res.info, vendorId: res.vendorId };
  }

  /** One text in one voice: a built-in one, or the creator's saved one. */
  private say(project: Pick<ContentProject, 'ownerId' | 'language'>, text: string, voiceId: string, signal?: AbortSignal, delivery?: Delivery) {
    return withRetry({ retries: 2, label: 'scene-voice' }, () =>
      voiceId === MY_VOICE ? this.voices.speak(project.ownerId, text, project.language, signal, delivery) : this.speech.synthesize({ text, language: project.language, voiceId, delivery, signal }),
    );
  }

  /** What is said over a mashup's clips: every line's recording, by its key, made now where there is none yet. */
  async commentary(project: Pick<ContentProject, 'ownerId' | 'language'>, lines: SpokenLine[], beforeEach: (index: number, count: number) => Promise<void>) {
    const recorded = await recordedLines(this.prisma, project.ownerId, lines);
    const missing = lines.filter((l) => !recorded.has(l.key));
    let cost = 0;
    let provider: string | null = null;
    for (const [i, line] of missing.entries()) {
      await beforeEach(i, missing.length);
      const res = await this.say(project, line.text, line.voiceId, undefined, line.delivery);
      recorded.set(line.key, await this.media.put({ ownerId: project.ownerId, kind: 'AUDIO', source: 'GENERATED', body: res.audio, mime: res.mime, durationMs: res.durationMs, provider: res.info.name, prompt: line.key }));
      cost += res.usage.costMicrosUsd;
      provider = res.info.name;
    }
    return { recorded, made: missing.length, cost, provider };
  }

  /** A conversation's voice-over: each line in its speaker's voice, joined, with its timing for the mouths. */
  private async conversationVoice(project: ProjectWithClubs, scene: ContentScene, lines: SceneLine[], settings: VideoSettings, signal?: AbortSignal) {
    const voiceOf = (l: SceneLine) => (l.speaker === 'hero' ? settings.voiceId : rivalVoice(settings, project.language));
    const said = await Promise.all(lines.map((l) => this.say(project, l.text, voiceOf(l), signal)));
    const { wav, durationMs, speech } = await joinLines(
      said.map((r) => r.audio),
      lines.map((l) => l.speaker === 'villain' && voiceOf(l) === settings.voiceId),
    );
    // Marked as the creator's saved voice when any line is spoken in it: the video then says so.
    const voices = [...new Set(lines.map(voiceOf))];
    const mark = voices.includes(MY_VOICE) ? MY_VOICE : voices[0]!;
    const { info } = said[lines.findIndex((l) => voiceOf(l) === mark)]!;
    const asset = await this.media.put({
      ownerId: project.ownerId,
      kind: 'AUDIO',
      source: 'GENERATED',
      body: wav,
      mime: 'audio/wav',
      durationMs,
      provider: info.name,
      prompt: `${mark}|${lines.map((l) => `${voiceOf(l)}: ${l.text}`).join('\n')}`,
      speech,
    });
    const length = await lengthForTalk(this.prisma, project, scene, durationMs);
    await this.prisma.contentScene.update({ where: { id: scene.id }, data: { voiceAssetId: asset.id, durationMs: length } });
    return { asset, cost: said.reduce((a, r) => a + r.usage.costMicrosUsd, 0), provider: info };
  }

  /**
   * A chant's voice-over: the leader's words in the video's voice, the crowd's in the
   * language's own voices, each word spoken once and set on the drum's beat (chant-voice.ts).
   */
  private async chantVoiceOver(project: ProjectWithClubs, scene: ContentScene, chant: Chant, settings: VideoSettings, signal?: AbortSignal) {
    const plan = chantPlan(chant);
    const need = chantWordsToSay(plan);
    const results: SpeechResult[] = [];
    const say = async (words: string[], voiceId: string) => {
      const out = new Map<string, Float32Array>();
      // A few at a time: a chant has up to a few dozen words, each in two voices.
      for (let i = 0; i < words.length; i += 4) {
        const some = words.slice(i, i + 4);
        const said = await Promise.all(some.map((w) => this.say(project, w, voiceId, signal)));
        results.push(...said);
        const samples = await Promise.all(said.map((r) => voiceSamples(r.audio)));
        some.forEach((w, k) => out.set(w, samples[k]!));
      }
      return out;
    };
    const leader = await say(need.leader, settings.voiceId);
    const led = results.length > 0;
    const crowd: Map<string, Float32Array>[] = [];
    if (need.crowd.length) for (const voice of CROWD_VOICES[project.language === 'am' ? 'am' : 'en']) crowd.push(await say(need.crowd, voice));
    const { wav, durationMs, speech } = await chantVoice(plan, leader, crowd);
    const { info } = results[0]!;
    const asset = await this.media.put({
      ownerId: project.ownerId,
      kind: 'AUDIO',
      source: 'GENERATED',
      body: wav,
      mime: 'audio/wav',
      durationMs,
      provider: info.name,
      // Marked with the leader's voice: when that is the creator's saved one, the video says so.
      prompt: `${led ? settings.voiceId : 'crowd'}|${chant.lines.map((l) => `${l.by}: ${l.text}`).join('\n')}`,
      speech,
    });
    const length = await lengthFor(this.prisma, project, scene, chantMs(chant));
    await this.prisma.contentScene.update({ where: { id: scene.id }, data: { voiceAssetId: asset.id, durationMs: length } });
    return { asset, cost: results.reduce((a, r) => a + r.usage.costMicrosUsd, 0), provider: info };
  }

  /** A scene's voice-over: its conversation in two voices, its chant in a crowd's, or its narration in one. */
  async sceneVoice(project: ProjectWithClubs, scene: ContentScene, settings: VideoSettings, signal?: AbortSignal) {
    const lines = linesOf(scene);
    if (lines) return this.conversationVoice(project, scene, lines, settings, signal);
    const chant = chantOf(scene);
    if (chant) return this.chantVoiceOver(project, scene, chant, settings, signal);
    const res = await this.say(project, scene.narration, settings.voiceId, signal);
    const asset = await this.media.put({
      ownerId: project.ownerId,
      kind: 'AUDIO',
      source: 'GENERATED',
      body: res.audio,
      mime: res.mime,
      durationMs: res.durationMs,
      provider: res.info.name,
      prompt: `${settings.voiceId}|${scene.narration}`,
    });
    const durationMs = await lengthForVoice(this.prisma, project, scene, res.durationMs);
    await this.prisma.contentScene.update({ where: { id: scene.id }, data: { voiceAssetId: asset.id, durationMs } });
    return { asset, cost: res.usage.costMicrosUsd, provider: res.info };
  }
}

/** Jobs whose own code leaves the closing of a stopped job to the worker. */
const MASHUP_JOBS = new Set(['SOURCE_PREPARE', 'MASHUP_PLAN', 'MASHUP_EDIT', 'MASHUP_VOICES']);

@Injectable()
export class MediaProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly credits: CreditsService,
    private readonly plans: PlansService,
    private readonly media: MediaService,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
    private readonly assets: AssetGenerator,
    private readonly voices: VoiceProfilesService,
    private readonly mashups: MashupProcessor,
    @Inject(TEXT_PROVIDER) private readonly text: TextProvider,
    @Inject(IMAGE_PROVIDER) private readonly images: ImageProvider,
  ) {}

  private async checkCancelled(id: string) {
    const j = await this.prisma.generationJob.findUnique({ where: { id }, select: { status: true } });
    if (j?.status === 'CANCEL_REQUESTED') throw new CancelledError('cancelled');
  }

  /** Entry point for the BullMQ worker. `final` = no BullMQ retries left. */
  async process(generationJobId: string, attempt: number, maxAttempts: number) {
    const job = await this.prisma.generationJob.findUnique({ where: { id: generationJobId } });
    if (!job) return logger.warn({ generationJobId }, 'generation job vanished');
    if (job.status === 'SUCCEEDED' || job.status === 'FAILED' || job.status === 'CANCELLED') return;
    if (job.status === 'CANCEL_REQUESTED') return this.finishCancelled(job, job.creditsCharged);
    await this.jobs.updateGeneration(job.id, { status: 'RUNNING', startedAt: job.startedAt ?? new Date(), attempts: { increment: 1 } });
    const started = Date.now();
    try {
      switch (job.type) {
        case 'IMAGE':
          await this.image(job);
          break;
        case 'STORYBOARD':
          await this.storyboard(job);
          break;
        case 'VIDEO_ASSETS':
          await this.videoAssets(job);
          break;
        case 'SCENE_IMAGE':
        case 'SCENE_VOICE':
        case 'SCENE_CLIP':
          await this.sceneAsset(job);
          break;
        case 'VOICE_PROFILE':
          await this.jobs.updateGeneration(job.id, { stage: 'voice', progress: 30, message: 'Learning your voice…' });
          await this.voices.build((job.input as { voiceProfileId: string }).voiceProfileId);
          await this.jobs.updateGeneration(job.id, { status: 'SUCCEEDED', progress: 100, stage: 'done', message: 'Your voice is ready', finishedAt: new Date() });
          break;
        case 'SOURCE_PREPARE':
          await this.mashups.prepareSource(job);
          break;
        case 'MASHUP_PLAN':
          await this.mashups.plan(job);
          break;
        case 'MASHUP_EDIT':
          await this.mashups.copilot(job);
          break;
        case 'MASHUP_VOICES':
          await this.mashups.speak(job, this.assets);
          break;
        default:
          throw new ProviderError(`unknown job type ${job.type}`, 'worker', false, 'Unsupported job.');
      }
      metrics.inc('generation_jobs_total', { type: job.type, result: 'ok' });
      metrics.set('generation_job_last_duration_ms', Date.now() - started, { type: job.type });
      metrics.inc('generation_job_duration_seconds_sum', { type: job.type }, (Date.now() - started) / 1000);
      metrics.inc('generation_job_duration_seconds_count', { type: job.type });
    } catch (err) {
      if (err instanceof CancelledError) {
        // The others handled it in-line, with partial refunds.
        if (MASHUP_JOBS.has(job.type)) await this.finishCancelled(job, job.creditsCharged);
        return;
      }
      const retryable = err instanceof ProviderError ? err.retryable : !(err instanceof UnrecoverableError);
      if (retryable && attempt < maxAttempts) {
        await this.jobs.updateGeneration(job.id, { status: 'QUEUED', message: 'Hit a snag — retrying shortly…' });
        throw err;
      }
      await this.fail(job, err);
    }
  }

  private async fail(job: GenerationJob, err: unknown) {
    const message = err instanceof ProviderError ? err.userMessage : 'Generation failed. Your credits have been refunded — please try again.';
    logger.error({ err, jobId: job.id, type: job.type }, 'generation job failed');
    if (job.type === 'VOICE_PROFILE') await this.voices.failed((job.input as { voiceProfileId: string }).voiceProfileId, err instanceof ProviderError ? err.userMessage : 'We could not make your voice. Please record it again.');
    if (job.type === 'SOURCE_PREPARE') await this.mashups.sourceFailed(job, err instanceof ProviderError ? err.userMessage : 'Something went wrong on our side while preparing this video. Try again.', err instanceof ProviderError && !err.retryable);
    await this.credits.refundCharge(`gen:${job.id}`, `${job.type.toLowerCase().replace('_', ' ')} failed`);
    await this.jobs.updateGeneration(job.id, { status: 'FAILED', error: message, message: null, finishedAt: new Date() });
    if (job.type === 'STORYBOARD' && job.projectId) await this.prisma.contentProject.update({ where: { id: job.projectId }, data: { status: 'FAILED' } });
    metrics.inc('generation_jobs_total', { type: job.type, result: 'failed' });
  }

  private async finishCancelled(job: GenerationJob, refundCredits: number) {
    await this.credits.refundPartial(`gen:${job.id}`, refundCredits, 'cancelled before completion');
    await this.jobs.updateGeneration(job.id, { status: 'CANCELLED', message: 'Cancelled', finishedAt: new Date() });
    if (job.type === 'SOURCE_PREPARE') await this.mashups.sourceFailed(job, 'You stopped this one. Try again, or remove it.', false);
    if (job.type === 'STORYBOARD' && job.projectId) await this.prisma.contentProject.update({ where: { id: job.projectId }, data: { status: 'FAILED' } });
  }

  private async image(job: GenerationJob) {
    const input = job.input as unknown as GenerateImageInput;
    const dims = input.format === 'landscape' ? [1920, 1080] : MEME_FORMATS[input.format];
    const [club, rival] = await Promise.all([
      input.clubId ? this.prisma.club.findUnique({ where: { id: input.clubId } }) : null,
      input.rivalClubId ? this.prisma.club.findUnique({ where: { id: input.rivalClubId } }) : null,
    ]);
    await this.jobs.updateGeneration(job.id, { stage: 'illustrating', progress: 20, message: 'Sketching your illustration…' });
    const res = await withRetry({ retries: 1, label: 'image' }, () =>
      this.images.generate({
        prompt: input.prompt,
        style: input.visualStyle,
        width: dims[0]!,
        height: dims[1]!,
        palette: { primary: club?.primaryColor ?? '#0E5C3A', secondary: rival?.primaryColor ?? club?.secondaryColor ?? '#C6F432' },
        labels: { home: club?.shortName, away: rival?.shortName },
        seed: job.id,
      }),
    );
    await this.checkCancelled(job.id).catch(async (e) => {
      await this.finishCancelled(job, job.creditsCharged);
      throw e;
    });
    const asset = await this.media.put({ ownerId: job.userId, kind: 'IMAGE', source: 'GENERATED', body: res.png, mime: 'image/png', width: res.width, height: res.height, provider: res.info.name, prompt: input.prompt });
    await this.jobs.updateGeneration(job.id, {
      status: 'SUCCEEDED',
      progress: 100,
      stage: 'done',
      message: 'Illustration ready',
      output: { assetId: asset.id, isDevelopment: res.info.isDevelopment },
      provider: res.info.name,
      model: res.info.model,
      costMicrosUsd: res.usage.costMicrosUsd,
      finishedAt: new Date(),
    });
  }

  private async storyboard(job: GenerationJob) {
    const input = job.input as unknown as CreateVideoProjectInput & { facts: ContextFact[]; played?: PlayedMatch | null; answering?: AnsweredPost | null; teased?: TeasedFriend | null };
    const project = await this.prisma.contentProject.findUniqueOrThrow({ where: { id: job.projectId! }, include: { club: true, rivalClub: true } });
    await this.jobs.updateGeneration(job.id, { stage: 'script', progress: 15, message: 'Writing the script…' });
    const { board, attempts, info, usage } = await writeScript(
      this.text,
      this.moderation,
      {
        idea: input.idea,
        format: input.format,
        durationSec: input.durationSec,
        language: input.language,
        humorStyle: input.humorStyle,
        club: project.club ? devClub(project.club) : null,
        rival: project.rivalClub ? devClub(project.rivalClub) : null,
        facts: input.facts,
        played: input.played ?? null,
        answering: input.answering ?? null,
        teased: input.teased ?? null,
        sceneCount: sceneCountFor(input.durationSec, input.format),
      },
      (pass) => this.jobs.updateGeneration(job.id, { stage: 'review', progress: 55 + pass * 15, message: 'Checking jokes against the community rules…' }),
    );
    for (const a of attempts) if (a.refused.length) logger.info({ refused: a.refused }, 'storyboard rejected by validation');
    if (!board) throw new ProviderError('storyboard rejected', info.name, false, "We couldn't write a script that passes our quality and community checks. Try rephrasing your idea.");
    await this.checkCancelled(job.id).catch(async (e) => {
      await this.finishCancelled(job, job.creditsCharged);
      throw e;
    });

    const transitionsCount = board.scenes.slice(1).filter((s) => s.transition !== 'cut').length;
    // Scenes the writer set on the pitch are animated: the moment's key beat (the strike, the
    // tackle, the save); scenes set off the pitch play that fan scene. Each runs long enough to
    // play out, with its poster frame drawn for free.
    // Two people talking off the pitch need a place where they face each other.
    const lines = board.scenes.map((s) => (s.lines?.length ? (sceneLinesSchema.safeParse(s.lines).data ?? null) : null));
    // A chant needs a crowd: the stand, or the street. (One too long for a scene is only narrated.)
    const chants = board.scenes.map((s, i) => (s.chant && !lines[i] ? (chantSchema.safeParse(s.chant).data ?? null) : null));
    const moments: (AnimatedScene | null)[] = board.scenes.map((s, i) => {
      if (lines[i]) return s.pitchMoment ?? (s.fanScene && isTalkScene(s.fanScene) ? s.fanScene : 'buna_watch');
      if (chants[i]) return s.fanScene && isChantScene(s.fanScene) ? s.fanScene : 'terrace_drums';
      return s.pitchMoment ?? s.fanScene ?? null;
    });
    const beatOf = (m: AnimatedScene) => (isFanScene(m) ? 0 : 1);
    const durations = makeRoomForMoments(
      fitDurations(board.scenes.map((s) => Math.round(s.durationSec * 1000)), input.durationSec * 1000, transitionsCount),
      sceneNeeds(
        moments.map((m) => (m ? simSceneMs({ moment: m, beat: beatOf(m) }) : null)),
        lines.map((l, i) => (l ? talkMs(l) : chants[i] ? chantMs(chants[i]!) : null)),
        input.durationSec * 1000 + transitionsCount * TRANSITION_MS,
      ),
    );
    const settings = videoSettingsSchema.parse(project.settings ?? defaultVideoSettings(project.language));
    const { width, height } = dimensionsFor(settings.aspectRatio as AspectRatio, 1080);
    const brand = lookBrand(project.club, project.rivalClub, project.language === 'am' ? 'am' : 'en');
    const look = await frameLook({ prisma: this.prisma, media: this.media }, project, settings);
    const posters = await Promise.all(
      moments.map((m, i) =>
        m ? this.media.put({ ownerId: job.userId, kind: 'IMAGE', source: 'GENERATED', body: scenePosterPng({ moment: m, beat: beatOf(m) }, { lines: lines[i]!, chant: chants[i]! }, width, height, brand, project.id, settings, look), mime: 'image/png', width, height, provider: 'moment-illustrator', prompt: animatedBeats(m)[beatOf(m)]!.visualPrompt }) : null,
      ),
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.contentScene.deleteMany({ where: { projectId: project.id } });
      await tx.contentScene.createMany({
        data: board.scenes.map((s, i) => ({
          projectId: project.id,
          order: i,
          durationMs: durations[i]!,
          narration: s.narration,
          caption: s.caption,
          visualPrompt: s.visualPrompt,
          motion: s.motion,
          transition: i === 0 ? 'fade' : s.transition,
          ...(lines[i] ? { lines: lines[i]! } : {}),
          ...(chants[i] ? { chant: chants[i]! } : {}),
          ...(moments[i] ? { simulation: { moment: moments[i], beat: beatOf(moments[i]!) }, imageAssetId: posters[i]!.id } : {}),
        })),
      });
      await tx.contentProject.update({
        where: { id: project.id },
        data: {
          title: board.title,
          logline: board.logline,
          status: 'READY',
          isFictional: board.factRefs.length === 0,
          factSources: input.facts.filter((f) => board.factRefs.includes(f.id)).map((f) => ({ label: `${f.text} — ${f.source}`, retrievedAt: f.retrievedAt })) as unknown as Prisma.InputJsonValue,
        },
      });
    });
    await this.jobs.updateGeneration(job.id, {
      status: 'SUCCEEDED',
      progress: 100,
      stage: 'done',
      message: 'Storyboard ready for review',
      provider: info.name,
      model: info.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costMicrosUsd: usage.costMicrosUsd,
      output: { scenes: board.scenes.length, isDevelopment: info.isDevelopment },
      finishedAt: new Date(),
    });
  }

  private async loadProject(projectId: string) {
    const project = await this.prisma.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: { club: true, rivalClub: true } });
    const settings = videoSettingsSchema.parse(project.settings ?? defaultVideoSettings(project.language));
    return { project, settings };
  }

  private async videoAssets(job: GenerationJob) {
    const { project, settings } = await this.loadProject(job.projectId!);
    const costs = await this.plans.costs();
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId: project.id }, orderBy: { order: 'asc' } });
    const work: { scene: ContentScene; kind: 'image' | 'voice' }[] = [];
    for (const s of scenes) {
      if (!s.imageAssetId) work.push({ scene: s, kind: 'image' });
      if (settings.voiceEnabled && !s.voiceAssetId && s.narration.trim()) work.push({ scene: s, kind: 'voice' });
    }
    let cost = 0;
    const animated = settings.visuals !== 'pictures';
    for (const [i, w] of work.entries()) {
      try {
        await this.checkCancelled(job.id);
      } catch (e) {
        const remaining = work.slice(i).reduce((sum, r) => sum + (r.kind === 'image' ? (animated ? 0 : costs.scene_image) : costs.scene_voiceover), 0);
        await this.finishCancelled(job, remaining);
        throw e;
      }
      await this.jobs.updateGeneration(job.id, {
        stage: w.kind === 'image' ? 'visuals' : 'voiceover',
        progress: Math.round((i / work.length) * 100),
        message: w.kind === 'image' ? (animated ? `Animating scene ${w.scene.order + 1}…` : `Illustrating scene ${w.scene.order + 1} of ${scenes.length}…`) : `Recording voiceover for scene ${w.scene.order + 1}…`,
      });
      const fresh = await this.prisma.contentScene.findUnique({ where: { id: w.scene.id } });
      if (!fresh) continue; // scene deleted meanwhile
      const r = w.kind === 'image' ? await this.assets.sceneVisual(project, fresh, settings) : await this.assets.sceneVoice(project, fresh, settings);
      cost += r.cost;
    }
    await this.prisma.contentProject.update({ where: { id: project.id }, data: { status: 'READY' } });
    await this.jobs.updateGeneration(job.id, { status: 'SUCCEEDED', progress: 100, stage: 'done', message: 'All scenes have visuals and voice', costMicrosUsd: cost, finishedAt: new Date() });
  }

  private async sceneAsset(job: GenerationJob) {
    const { project, settings } = await this.loadProject(job.projectId!);
    const scene = await this.prisma.contentScene.findUnique({ where: { id: job.sceneId! } });
    if (!scene) throw new ProviderError('scene deleted', 'worker', false, 'That scene was deleted.');
    if (job.type === 'SCENE_CLIP') {
      // The service reports its own progress; the job shows it between 10% and 90%.
      await this.jobs.updateGeneration(job.id, { stage: 'clip', progress: 10, message: 'Filming this scene with AI…' });
      let shown = 10;
      const seconds = (job.input as { seconds?: number }).seconds ?? clipSecondsFor(scene.durationMs);
      const r = await this.assets.sceneClip(project, scene, settings, seconds, (pct) => {
        const at = 10 + Math.round(pct * 0.8);
        if (at >= shown + 5) {
          shown = at;
          void this.jobs.updateGeneration(job.id, { progress: at }).catch(() => undefined);
        }
      });
      await this.jobs.updateGeneration(job.id, { status: 'SUCCEEDED', progress: 100, stage: 'done', message: 'Scene updated', output: { assetId: r.asset.id, vendorId: r.vendorId }, provider: r.provider.name, model: r.provider.model, costMicrosUsd: r.cost, finishedAt: new Date() });
      return;
    }
    await this.jobs.updateGeneration(job.id, { stage: job.type === 'SCENE_IMAGE' ? 'visuals' : 'voiceover', progress: 30, message: job.type === 'SCENE_IMAGE' ? 'Re-drawing this scene…' : 'Re-recording this line…' });
    const r = job.type === 'SCENE_IMAGE' ? await this.assets.sceneImage(project, scene, settings) : await this.assets.sceneVoice(project, scene, settings);
    await this.jobs.updateGeneration(job.id, { status: 'SUCCEEDED', progress: 100, stage: 'done', message: 'Scene updated', output: { assetId: r.asset.id }, provider: r.provider.name, costMicrosUsd: r.cost, finishedAt: new Date() });
  }
}

export { CancelledError };
