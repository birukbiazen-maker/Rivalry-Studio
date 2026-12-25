import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  freeVoice,
  type AnimatedScene,
  clipSecondsFor,
  isFanScene,
  isTalkScene,
  type Chant,
  chantMs,
  type ChantScene,
  chantText,
  isChantScene,
  linesText,
  rivalVoice,
  type SceneLine,
  type SimChoice,
  type TalkScene,
  talkMs,
  voiceSpeechSchema,
  type AspectRatio,
  dimensionsFor,
  lookBrand,
  sceneSimulationSchema,
  type CreateVideoProjectInput,
  defaultVideoSettings,
  estimateVideoCredits,
  type JobDto,
  MAX_SCENES,
  MY_VOICE,
  MIN_SCENES,
  type Scene,
  type ShootoutVideoInput,
  totalDurationMs,
  type UpdateSceneInput,
  type ProjectScriptDto,
  type RateScriptInput,
  type ScriptRatingReason,
  type VideoProjectDto,
  type VideoSettings,
  videoSettingsSchema,
  VOICES,
  type VoiceId,
} from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { VIDEO_CLIP_PROVIDER, type VideoClipProvider } from '../ai/types';
import { PredictionsService } from '../predictions/predictions.service';
import { VoiceProfilesService } from '../voice/voice-profiles.service';
import { AppError, badRequest, conflict, notFound, signupRequired } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { type ContentScene, type MediaAsset, Prisma } from '../../generated/prisma/client';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { answerable, answeredPost } from '../community/post-refs';
import { type ContextFact, FootballService, type PlayedMatch } from '../football/football.service';
import { jobDto, JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { projectInclude, StudioService } from '../studio/studio.service';
import { cleanVoice } from '../media/voice-intake';
import { FanInvitesService, INVITE_DAYS } from '../fans/fan-invites.service';
import { fanFor, frameLook, friendIn, namesIn } from './frame-look';
import { shootoutScenes } from './shootout-video';
import { ShootoutsService } from '../shootouts/shootouts.service';
import { animatedBeats, beatDurationMs, momentPosterPng, scenePosterPng } from './moments';
import { animateSceneInPlace, chantOf, linesOf } from './animate';
import { CHANTS_EACH, chantFor } from './chants';
import { conversationFor, CONVERSATIONS_EACH } from './conversations';
import { speechOf } from '../render/dialogue';
import { lengthForTalk, lengthForVoice } from './scene-length';

const ACTIVE: ('QUEUED' | 'RUNNING' | 'CANCEL_REQUESTED')[] = ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'];
type SceneRow = ContentScene & { image: MediaAsset | null; voice: MediaAsset | null; clip: MediaAsset | null };

@Injectable()
export class VideoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studio: StudioService,
    private readonly credits: CreditsService,
    private readonly plans: PlansService,
    private readonly media: MediaService,
    private readonly jobs: JobsService,
    private readonly moderation: ModerationService,
    private readonly football: FootballService,
    private readonly audit: AuditService,
    @Inject(VIDEO_CLIP_PROVIDER) private readonly clips: VideoClipProvider,
    private readonly voices: VoiceProfilesService,
    private readonly invites: FanInvitesService,
    private readonly predictions: PredictionsService,
    private readonly shootouts: ShootoutsService,
  ) {}

  private async ownedVideo(userId: string, id: string) {
    const p = await this.studio.owned(userId, id);
    if (p.kind !== 'VIDEO') throw notFound('That video project');
    return p;
  }

  private async bannerRef(assetId: string | null) {
    return assetId ? this.media.ref(await this.prisma.mediaAsset.findUnique({ where: { id: assetId } })) : null;
  }

  private async scenes(projectId: string): Promise<SceneRow[]> {
    return this.prisma.contentScene.findMany({ where: { projectId }, orderBy: { order: 'asc' }, include: { image: true, voice: true, clip: true } });
  }

  async dto(userId: string, id: string): Promise<VideoProjectDto> {
    const p = await this.ownedVideo(userId, id);
    const [base, scenes, activeJob, latestRender, clipCost, writer] = await Promise.all([
      this.studio.projectDto(p),
      this.scenes(p.id),
      this.prisma.generationJob.findFirst({ where: { projectId: p.id, status: { in: ACTIVE } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.renderJob.findFirst({ where: { projectId: p.id }, orderBy: { createdAt: 'desc' }, include: { output: true } }),
      this.plans.cost('scene_clip_second'),
      this.prisma.generationJob.findFirst({ where: { projectId: p.id, type: 'STORYBOARD', status: 'SUCCEEDED' }, orderBy: { createdAt: 'desc' }, select: { id: true, scriptRating: true } }),
    ]);
    const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
    return {
      ...base,
      format: (p.videoFormat ?? 'football_comedy') as VideoProjectDto['format'],
      durationSec: p.durationSec ?? 30,
      idea: p.idea ?? '',
      logline: p.logline,
      settings,
      banner: await this.bannerRef(settings.bannerAssetId),
      fan: await fanFor(this.prisma, p.ownerId, settings),
      friend: await this.invites.ofVideo(p.id),
      names: scenes.some((s) => sceneSimulationSchema.safeParse(s.simulation).data?.shootout) ? await namesIn(this.prisma, p.id, await friendIn(this.prisma, p.id)) : null,
      scenes: await Promise.all(
        scenes.map(async (s) => ({
          id: s.id,
          order: s.order,
          durationMs: s.durationMs,
          narration: s.narration,
          caption: s.caption,
          visualPrompt: s.visualPrompt,
          motion: s.motion as Scene['motion'],
          transition: s.transition as Scene['transition'],
          imageAssetId: s.imageAssetId,
          voiceAssetId: s.voiceAssetId,
          simulation: sceneSimulationSchema.nullable().catch(null).parse(s.simulation ?? null),
          ownVoice: s.voice?.source === 'UPLOAD' && !s.voice.deletedAt,
          image: await this.media.ref(s.image),
          voice: await this.media.ref(s.voice),
          clip: s.clip && !s.clip.deletedAt ? await this.media.ref(s.clip) : null,
          lines: linesOf(s),
          chant: chantOf(s),
          speech: voiceSpeechSchema.nullable().catch(null).parse(s.voice?.speech ?? null),
        })),
      ),
      aiClips: { available: this.clips.available, development: this.clips.available && this.clips.info.isDevelopment, creditsPerSecond: clipCost },
      activeJob: activeJob ? jobDto(activeJob) : null,
      latestRender: latestRender ? await this.jobs.renderDto(latestRender) : null,
      script: writer ? { jobId: writer.id, rating: writer.scriptRating ? { liked: writer.scriptRating.liked, reasons: writer.scriptRating.reasons as ScriptRatingReason[] } : null } : null,
    };
  }

  async create(userId: string, input: CreateVideoProjectInput, idempotencyKey: string): Promise<{ project: VideoProjectDto; job: JobDto }> {
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing?.projectId) return { project: await this.dto(userId, existing.projectId), job: jobDto(existing) };

    const limits = await this.plans.limits(userId);
    if (input.durationSec > limits.maxVideoSeconds) {
      throw new AppError(402, 'plan_limit', `Your plan makes videos up to ${limits.maxVideoSeconds} seconds. Upgrade for longer cuts.`);
    }
    await this.moderation.assertAllowed(input.idea, { surface: 'generation_input' });
    if (input.clubId && input.rivalClubId && input.clubId === input.rivalClubId) throw badRequest('Pick two different clubs.');
    const clubIds = [input.clubId, input.rivalClubId].filter((x): x is string => !!x);
    if (clubIds.length && (await this.prisma.club.count({ where: { id: { in: clubIds } } })) !== clubIds.length) throw badRequest('Unknown club.');
    // One about a friend who came last is about their guesses: no other match, and no post to answer.
    const tease = input.tease ? await this.predictions.tease(userId, input.tease) : null;
    const fixtureId = tease ? null : input.fixtureId;
    const { facts, played } = tease ? { facts: tease.facts, played: null } : await this.matchContext(fixtureId, input.clubId);
    const replyToId = tease ? null : await answerable(this.prisma, input.replyToId, userId);
    const answering = await answeredPost(this.prisma, replyToId);
    const cost = await this.plans.cost('video_storyboard');
    const settings: VideoSettings = { ...defaultVideoSettings(input.language, input.aspectRatio as '9:16' | '1:1' | '16:9'), watermark: !limits.watermarkRemoval, ...(await this.fanVoice(userId, input.language)) };

    const { project, job } = await this.prisma.$transaction(async (tx) => {
      await this.assertGuestMay(tx, userId);
      const project = await tx.contentProject.create({
        data: {
          ownerId: userId,
          kind: 'VIDEO',
          title: input.idea.slice(0, 60),
          language: input.language,
          humorStyle: input.humorStyle,
          clubId: input.clubId,
          rivalClubId: input.rivalClubId,
          fixtureId,
          videoFormat: input.format,
          durationSec: input.durationSec,
          idea: input.idea,
          replyToId,
          teaseLeagueId: input.tease?.leagueId,
          teaseWeek: input.tease?.week,
          teaseFriendId: input.tease?.friendId,
          settings: settings as unknown as Prisma.InputJsonValue,
          status: 'GENERATING',
          factSources: facts.map((f) => ({ label: `${f.text} — ${f.source}`, retrievedAt: f.retrievedAt })) as unknown as Prisma.InputJsonValue,
        },
      });
      const job = await tx.generationJob.create({
        data: {
          userId,
          projectId: project.id,
          type: 'STORYBOARD',
          status: 'QUEUED',
          idempotencyKey,
          input: { ...input, fixtureId, facts, played, answering, teased: tease?.friend ?? null } as unknown as Prisma.InputJsonValue,
          creditsCharged: cost,
          stage: 'queued',
          message: 'Warming up the writers’ room…',
        },
      });
      await this.credits.charge(userId, cost, `gen:${job.id}`, 'Video script & storyboard', { type: 'generation', id: job.id }, tx);
      return { project, job };
    });
    await this.jobs.enqueueMedia(job.id);
    await this.audit.log({ actorId: userId, action: 'video.created', targetType: 'project', targetId: project.id, metadata: { durationSec: input.durationSec, language: input.language } });
    return { project: await this.dto(userId, project.id), job: jobDto(job) };
  }

  /**
   * The video of a finished shootout: its kicks as scenes (the ones that mattered, where the
   * plan has no room for all), drawn here, free; a normal video from there on. The friend
   * agreed to it by playing; like any friend in a video they can take themselves out.
   */
  async fromShootout(userId: string, token: string, input: ShootoutVideoInput): Promise<VideoProjectDto> {
    const s = await this.shootouts.finished(userId, token);
    const made = () => this.prisma.contentProject.findFirst({ where: { shootoutId: s.id, ownerId: userId, deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    const before = await made();
    if (before) return this.dto(userId, before.id);
    const limits = await this.plans.limits(userId);
    const lang = input.language;
    const scenes = shootoutScenes(s.state, s.me, lang, limits.maxVideoSeconds);
    const totalMs = scenes.reduce((a, x) => a + x.durationMs, 0);
    // The board tells the score, so nothing else is written over the action but the captions.
    const settings: VideoSettings = { ...defaultVideoSettings(lang, input.aspectRatio), screenText: 'clean', watermark: !limits.watermarkRemoval, ...(await this.fanVoice(userId, lang)) };
    const [mine, theirs] = s.me === 'challenger' ? [s.state.challenger, s.state.friend] : [s.state.friend, s.state.challenger];
    const title = `${lang === 'am' ? 'ፍጹም ቅጣት ምት' : 'Penalty shootout'} ${mine}–${theirs}`;
    // Drawn first, so that the video is there whole or not at all.
    const id = `c${randomBytes(12).toString('hex')}`;
    const { width, height } = dimensionsFor(settings.aspectRatio as AspectRatio, 1080);
    const [club, rivalClub] = await Promise.all([s.clubId, s.rivalClubId].map((c) => (c ? this.prisma.club.findUnique({ where: { id: c } }) : null)));
    const brand = lookBrand(club ?? null, rivalClub ?? null, lang);
    const look = { heroNumber: settings.heroNumber, celebration: settings.celebration, banner: null, fan: await fanFor(this.prisma, userId, settings), friend: s.friend?.fan ?? null, names: s.names };
    const drawn: Prisma.ContentSceneCreateWithoutProjectInput[] = [];
    for (const [order, { part, ...words }] of scenes.entries()) {
      const simulation = { moment: 'penalty_miss' as const, beat: 1 as const, shootout: part };
      const png = scenePosterPng(simulation, { lines: null, chant: null }, width, height, brand, id, settings, look);
      const poster = await this.media.put({ ownerId: userId, kind: 'IMAGE', source: 'GENERATED', body: png, mime: 'image/png', width, height, provider: 'moment-illustrator', prompt: words.visualPrompt });
      drawn.push({ order, ...words, motion: 'still', transition: 'cut', image: { connect: { id: poster.id } }, simulation: simulation as unknown as Prisma.InputJsonValue });
    }
    const project = await this.prisma.$transaction(async (tx) => {
      // Two taps at once make one video.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      if (await tx.contentProject.count({ where: { shootoutId: s.id, ownerId: userId, deletedAt: null } })) return null;
      return tx.contentProject.create({
        data: {
          id,
          ownerId: userId,
          kind: 'VIDEO',
          title,
          idea: title,
          language: lang,
          clubId: s.clubId,
          rivalClubId: s.rivalClubId,
          videoFormat: 'football_comedy',
          durationSec: Math.min(limits.maxVideoSeconds, Math.ceil(totalMs / 15000) * 15),
          shootoutId: s.id,
          settings: settings as unknown as Prisma.InputJsonValue,
          status: 'READY',
          scenes: { create: drawn },
          ...(s.friend ? { fanInvites: { create: { token: randomBytes(18).toString('base64url'), liveProjectId: id, friendId: s.friend.id, status: 'ACCEPTED', acceptedAt: new Date(), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) } } } : {}),
        },
      });
    });
    if (!project) return this.dto(userId, (await made())!.id);
    await this.audit.log({ actorId: userId, action: 'video.created', targetType: 'project', targetId: project.id, metadata: { shootout: s.id, scenes: scenes.length, language: lang } });
    return this.dto(userId, project.id);
  }

  /** What the script may say of the match it is about, and how that went if it is over. */
  private async matchContext(fixtureId: string | null, clubId: string | null): Promise<{ facts: ContextFact[]; played: PlayedMatch | null }> {
    if (!fixtureId) return { facts: [], played: null };
    const played = await this.football.played(fixtureId, clubId);
    return { facts: await this.football.contextFacts(fixtureId), played };
  }

  /** Without an account someone makes one video. A script that never came doesn't count. */
  private async assertGuestMay(tx: Tx, userId: string) {
    const me = await tx.user.findUnique({ where: { id: userId }, select: { guest: true } });
    if (!me?.guest) return;
    // One at a time for this guest, so two requests at once can't both be the first.
    const [locked] = await tx.$queryRaw<{ deletedAt: Date | null }[]>`SELECT "deletedAt" FROM users WHERE id = ${userId} FOR UPDATE`;
    if (locked?.deletedAt || (await tx.contentProject.count({ where: { ownerId: userId, status: { not: 'FAILED' } } }))) throw signupRequired();
  }

  /** The voice a new video starts with: the one the creator chose for their fan, if they designed one. */
  private async fanVoice(userId: string, language: string): Promise<{ voiceId?: string }> {
    const fan = await fanFor(this.prisma, userId, { myFan: true });
    if (!fan) return {};
    if (fan.voice !== 'mine') return { voiceId: freeVoice(language, fan.voice) };
    // Their own saved voice, while it is there.
    return this.voices.assertUsable(userId, MY_VOICE).then(() => ({ voiceId: MY_VOICE }), () => ({}));
  }

  /**
   * What the fan thinks of a script the AI wrote for this video (null takes it back). Kept with
   * the job that wrote it, so a rewrite is rated on its own, and the models can be compared.
   */
  async rateScript(userId: string, projectId: string, jobId: string, rating: RateScriptInput | null): Promise<ProjectScriptDto> {
    await this.ownedVideo(userId, projectId);
    const job = await this.prisma.generationJob.findFirst({ where: { id: jobId, projectId, type: 'STORYBOARD', status: 'SUCCEEDED' }, select: { id: true } });
    if (!job) throw notFound('That script');
    if (rating) await this.prisma.scriptRating.upsert({ where: { jobId }, create: { jobId, ...rating }, update: rating });
    else await this.prisma.scriptRating.deleteMany({ where: { jobId } });
    return { jobId, rating };
  }

  /** Rewrites the script and storyboard for an existing project (replaces scenes). */
  async regenerateStoryboard(userId: string, projectId: string, idempotencyKey: string): Promise<JobDto> {
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) return jobDto(existing);
    const p = await this.ownedVideo(userId, projectId);
    if (p.shootoutId) throw conflict('This video shows your shootout as it was. Change its words scene by scene.', 'shootout_script');
    await this.assertNoActiveAssetJob(projectId);
    const tease = p.teaseFriendId ? await this.predictions.tease(userId, { leagueId: p.teaseLeagueId ?? '', week: p.teaseWeek!, friendId: p.teaseFriendId }, { anyTime: true }) : null;
    const { facts, played } = tease ? { facts: tease.facts, played: null } : await this.matchContext(p.fixtureId, p.clubId);
    const input = {
      idea: p.idea ?? p.title,
      format: p.videoFormat ?? 'football_comedy',
      durationSec: p.durationSec ?? 30,
      language: p.language,
      humorStyle: p.humorStyle ?? 'funny',
      aspectRatio: videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language)).aspectRatio,
      clubId: p.clubId,
      rivalClubId: p.rivalClubId,
      fixtureId: p.fixtureId,
      facts,
      played,
      answering: await answeredPost(this.prisma, p.replyToId),
      teased: tease?.friend ?? null,
    };
    const cost = await this.plans.cost('video_storyboard');
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.generationJob.create({
        data: { userId, projectId, type: 'STORYBOARD', status: 'QUEUED', idempotencyKey, input: input as unknown as Prisma.InputJsonValue, creditsCharged: cost, stage: 'queued', message: 'Back to the writers’ room…' },
      });
      await this.credits.charge(userId, cost, `gen:${j.id}`, 'Video script rewrite', { type: 'generation', id: j.id }, tx);
      await tx.contentProject.update({ where: { id: projectId }, data: { status: 'GENERATING' } });
      return j;
    });
    await this.jobs.enqueueMedia(job.id);
    return jobDto(job);
  }

  async updateProject(userId: string, id: string, input: { title?: string; settings?: Partial<VideoSettings> }) {
    const p = await this.ownedVideo(userId, id);
    const limits = await this.plans.limits(userId);
    if (input.title) await this.moderation.assertAllowed(input.title, { surface: 'post' });
    // A banner must be the fan's own picture, uploaded as a banner (JPEG or PNG, which the frames can draw).
    if (input.settings?.bannerAssetId) {
      const banner = await this.media.usable(input.settings.bannerAssetId, userId);
      if (banner.kind !== 'IMAGE' || !['image/png', 'image/jpeg'].includes(banner.mime)) throw badRequest('Upload the picture as a banner (Video settings → Your banner).');
    }
    await this.prisma.$transaction(async (tx) => {
      // Read the settings under a row lock: two changes saved at the same moment (a number,
      // then a celebration) apply one after the other instead of the second undoing the first.
      const [row] = await tx.$queryRaw<{ settings: unknown }[]>`SELECT settings FROM content_projects WHERE id = ${id} FOR UPDATE`;
      const current = videoSettingsSchema.parse(row?.settings ?? defaultVideoSettings(p.language));
      const next = videoSettingsSchema.parse({ ...current, ...(input.settings ?? {}) });
      if (next.voiceId === MY_VOICE && current.voiceId !== MY_VOICE) await this.voices.assertUsable(userId, next.voiceId);
      if (VOICES[next.voiceId as VoiceId]?.premium && !limits.premiumVoices && next.voiceId !== current.voiceId) {
        throw new AppError(402, 'plan_limit', 'That voice is part of Creator Pro.');
      }
      if (VOICES[next.rivalVoiceId as VoiceId]?.premium && !limits.premiumVoices && next.rivalVoiceId !== current.rivalVoiceId) {
        throw new AppError(402, 'plan_limit', 'That voice is part of Creator Pro.');
      }
      if (!next.watermark && !limits.watermarkRemoval) throw new AppError(402, 'plan_limit', 'Removing the watermark needs the Creator plan or higher.');
      await tx.contentProject.update({ where: { id }, data: { title: input.title, settings: next as unknown as Prisma.InputJsonValue } });
      // A new voice makes the generated voice-overs stale; the fan's own recordings stay.
      if (next.voiceId !== current.voiceId) await tx.contentScene.updateMany({ where: { projectId: id, voice: { is: { source: { not: 'UPLOAD' } } } }, data: { voiceAssetId: null } });
      // A new voice for the rival: only the conversations are spoken in it.
      else if (rivalVoice(next, p.language) !== rivalVoice(current, p.language)) await tx.contentScene.updateMany({ where: { projectId: id, lines: { not: Prisma.DbNull }, voice: { is: { source: { not: 'UPLOAD' } } } }, data: { voiceAssetId: null } });
    });
    return this.dto(userId, id);
  }

  private async assertEditable(projectId: string) {
    const busy = await this.prisma.generationJob.findFirst({ where: { projectId, status: { in: ACTIVE }, type: 'STORYBOARD' } });
    if (busy) throw conflict('The storyboard is still being written — give it a few seconds.', 'project_busy');
  }

  async updateScene(userId: string, projectId: string, sceneId: string, input: UpdateSceneInput) {
    const p = await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scene = await this.prisma.contentScene.findUnique({ where: { id: sceneId }, include: { voice: { select: { source: true } } } });
    if (!scene || scene.projectId !== projectId) throw notFound('That scene');
    const text = [input.lines?.map((l) => l.text).join('\n'), input.chant?.lines.map((l) => l.text).join('\n'), input.narration, input.caption, input.visualPrompt].filter(Boolean).join('\n');
    if (text) await this.moderation.assertAllowed(text, { surface: 'post' });
    if (input.imageAssetId) {
      const asset = await this.media.usable(input.imageAssetId, userId);
      if (asset.kind !== 'IMAGE') throw badRequest('Scene backgrounds must be images.');
    }
    const { camera, lines: newLines, chant: newChant, ...fields } = input;
    if (newLines && newChant) throw badRequest('A scene has a conversation or a chant, not both.');
    // A conversation, or a chant, is what the scene says: the narration follows it. A narration written over one replaces it, and one replaces the other.
    const before = linesOf(scene);
    const beforeChant = chantOf(scene);
    const rewritten = input.narration !== undefined && input.narration !== scene.narration;
    const lines = newLines !== undefined ? newLines : rewritten || newChant ? null : before;
    const chant = newChant !== undefined ? newChant : rewritten || newLines ? null : beforeChant;
    if (lines) fields.narration = linesText(lines);
    else if (chant) fields.narration = chantText(chant);
    // A chant keeps to its drum: the scene is as long as it takes, unless the creator set a length.
    if (chant && newChant !== undefined && fields.durationMs === undefined) {
      const needed = chantMs(chant);
      fields.durationMs = beforeChant && scene.durationMs === chantMs(beforeChant) ? needed : Math.max(scene.durationMs, needed);
    }
    // New words (or someone else saying them) make a generated voice-over stale; the fan's own recording stays (they said it).
    const spoken = (l: SceneLine[] | null, c: Chant | null, narration: string) => (l ? JSON.stringify(l.map((x) => [x.speaker, x.text])) : c ? JSON.stringify([c.pace, c.times, ...c.lines.map((x) => [x.by, x.text])]) : narration);
    const staleVoice = spoken(lines, chant, fields.narration ?? scene.narration) !== spoken(before, beforeChant, scene.narration) && scene.voice?.source !== 'UPLOAD';
    const sim = sceneSimulationSchema.nullable().catch(null).parse(scene.simulation ?? null);
    // The scene's still shows whether the two are talking, or the crowd is chanting.
    const acts = (l: unknown, c: unknown) => !!sim && ((!!l && isTalkScene(sim.moment)) || (!!c && isChantScene(sim.moment)));
    const poster = sim && acts(lines, chant) !== acts(before, beforeChant) && !input.imageAssetId ? await this.saidPoster(p, sim, { lines, chant }) : null;
    if (camera && !sim) throw badRequest('Only animated scenes have a camera.');
    await this.prisma.contentScene.update({
      where: { id: sceneId },
      data: {
        ...fields,
        ...(camera && sim && !input.imageAssetId ? { simulation: { ...sim, camera } } : {}),
        ...(staleVoice ? { voiceAssetId: null } : {}),
        ...(newLines !== undefined || !lines !== !before ? { lines: lines ?? Prisma.DbNull } : {}),
        ...(newChant !== undefined || !chant !== !beforeChant ? { chant: chant ?? Prisma.DbNull } : {}),
        ...(poster ? { imageAssetId: poster.id } : {}),
        // A fan's own picture replaces an animation or an AI clip: the scene becomes a picture scene.
        ...(input.imageAssetId ? { simulation: Prisma.DbNull, clipAssetId: null } : {}),
      },
    });
    await this.touch(projectId);
    return this.dto(userId, projectId);
  }

  /** The still of an animated scene with what is said in it: two in conversation, a crowd chanting, or the scene itself. */
  private async saidPoster(p: Awaited<ReturnType<StudioService['owned']>>, sim: SimChoice, said: { lines: SceneLine[] | null; chant: Chant | null }) {
    const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
    const { width, height } = dimensionsFor(settings.aspectRatio as AspectRatio, 1080);
    const brand = lookBrand(p.club, p.rivalClub, p.language === 'am' ? 'am' : 'en');
    const look = await frameLook({ prisma: this.prisma, media: this.media }, p, settings);
    const body = scenePosterPng(sim, said, width, height, brand, p.id, settings, look);
    return this.media.put({ ownerId: p.ownerId, kind: 'IMAGE', source: 'GENERATED', body, mime: 'image/png', width, height, provider: 'moment-illustrator', prompt: animatedBeats(sim.moment)[sim.beat]!.visualPrompt });
  }

  private async touch(projectId: string) {
    await this.prisma.contentProject.update({ where: { id: projectId }, data: { status: 'READY' } });
  }

  async reorder(userId: string, projectId: string, sceneIds: string[]) {
    await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId } });
    if (scenes.length !== sceneIds.length || !scenes.every((s) => sceneIds.includes(s.id))) throw badRequest('Scene list is out of date — refresh and try again.');
    await this.prisma.$transaction(sceneIds.map((id, order) => this.prisma.contentScene.update({ where: { id }, data: { order } })));
    await this.touch(projectId);
    return this.dto(userId, projectId);
  }

  async addScene(userId: string, projectId: string, afterSceneId: string | null) {
    const p = await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId }, orderBy: { order: 'asc' } });
    if (scenes.length >= MAX_SCENES) throw badRequest(`Videos can have up to ${MAX_SCENES} scenes.`);
    const idx = afterSceneId ? scenes.findIndex((s) => s.id === afterSceneId) : scenes.length - 1;
    if (afterSceneId && idx < 0) throw notFound('That scene');
    const after = scenes[idx];
    await this.prisma.$transaction(async (tx) => {
      for (const s of scenes.slice(idx + 1)) await tx.contentScene.update({ where: { id: s.id }, data: { order: s.order + 1 } });
      await tx.contentScene.create({
        data: {
          projectId,
          order: idx + 1,
          durationMs: 3000,
          narration: '',
          caption: p.language === 'am' ? 'አዲስ ትዕይንት' : 'NEW SCENE',
          visualPrompt: after?.visualPrompt ?? 'Football stadium under floodlights, wide shot',
          motion: 'zoom_in',
          transition: 'fade',
        },
      });
    });
    await this.touch(projectId);
    return this.dto(userId, projectId);
  }

  /**
   * Adds an animated scene: a pitch moment's three scenes (set-up, the moment, the
   * reaction) or a fan scene off the pitch (one), drawn with original cartoon people
   * in the video's club and rival colours, each picture badged SIMULATION. Drawn
   * here, free: no AI service is involved. With `talk`, the fan and a rival have a
   * conversation there (one of ours, to edit), in place of the narrator; with `chant`,
   * the crowd shouts one of our chants.
   */
  async addMoment(userId: string, projectId: string, moment: AnimatedScene, afterSceneId: string | null, talk = false, chant = false) {
    const p = await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId }, orderBy: { order: 'asc' } });
    const beats = animatedBeats(moment);
    const n = beats.length;
    if (scenes.length + n > MAX_SCENES)
      throw badRequest(n === 1 ? `Videos can have up to ${MAX_SCENES} scenes. Remove a scene first.` : `A pitch moment adds ${n} scenes, and videos can have up to ${MAX_SCENES}. Remove a scene first.`);
    const idx = afterSceneId ? scenes.findIndex((s) => s.id === afterSceneId) : scenes.length - 1;
    if (afterSceneId && idx < 0) throw notFound('That scene');
    const lang = p.language === 'am' ? 'am' : 'en';
    if (talk && !isTalkScene(moment)) throw badRequest('Those scenes have nobody to talk to. Pick a place where two fans meet.');
    if (talk && isTalkScene(moment)) return this.addSaid(userId, p, moment, scenes, idx, lang);
    if (chant && !isChantScene(moment)) throw badRequest('There is no crowd to chant there. Pick the stand or the street.');
    if (chant && isChantScene(moment)) return this.addSaid(userId, p, moment, scenes, idx, lang);
    const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
    const { width, height } = dimensionsFor(settings.aspectRatio as AspectRatio, 1080);
    const brand = lookBrand(p.club, p.rivalClub, lang);
    const look = await frameLook({ prisma: this.prisma, media: this.media }, p, settings);
    const images: MediaAsset[] = [];
    for (const [b, beat] of beats.entries()) {
      const png = momentPosterPng(moment, b as 0 | 1 | 2, width, height, brand, projectId, look);
      images.push(await this.media.put({ ownerId: userId, kind: 'IMAGE', source: 'GENERATED', body: png, mime: 'image/png', width, height, provider: 'moment-illustrator', prompt: beat.visualPrompt }));
    }
    await this.prisma.$transaction(async (tx) => {
      for (const s of [...scenes.slice(idx + 1)].reverse()) await tx.contentScene.update({ where: { id: s.id }, data: { order: s.order + n } });
      for (const [b, beat] of beats.entries()) {
        await tx.contentScene.create({
          data: {
            projectId,
            order: idx + 1 + b,
            durationMs: beatDurationMs(moment, b as 0 | 1 | 2),
            narration: beat.narration[lang],
            caption: beat.caption[lang],
            visualPrompt: beat.visualPrompt,
            motion: beat.motion,
            transition: b === 0 ? 'fade' : 'cut',
            imageAssetId: images[b]!.id,
            simulation: { moment, beat: b },
          },
        });
      }
    });
    await this.touch(projectId);
    await this.audit.log({ actorId: userId, action: 'video.moment_added', targetType: 'project', targetId: projectId, metadata: { moment } });
    return this.dto(userId, projectId);
  }

  /** Adds a conversation, or a chant, in `place` after scene `idx`; each one added starts with different words. */
  private async addSaid(userId: string, p: Awaited<ReturnType<StudioService['owned']>>, place: TalkScene | ChantScene, scenes: ContentScene[], idx: number, lang: 'en' | 'am') {
    const name = (c: { name: string; nameAm: string | null } | null) => (c ? (lang === 'am' ? (c.nameAm ?? c.name) : c.name) : null);
    const clubs = { club: name(p.club), rival: name(p.rivalClub) };
    const used = new Set(scenes.map((s) => s.narration));
    const options = isTalkScene(place)
      ? Array.from({ length: CONVERSATIONS_EACH }, (_, i) => conversationFor(place, lang, clubs, i)).map((c) => ({ caption: c.caption, narration: linesText(c.lines), durationMs: talkMs(c.lines), lines: c.lines, chant: null }))
      : Array.from({ length: CHANTS_EACH }, (_, i) => chantFor(lang, clubs, i)).map((c) => ({ caption: c.caption, narration: chantText(c.chant), durationMs: chantMs(c.chant), lines: null, chant: c.chant }));
    const said = options.find((o) => !used.has(o.narration)) ?? options[0]!;
    const sim = { moment: place, beat: 0 as const };
    const poster = await this.saidPoster(p, sim, said);
    await this.prisma.$transaction(async (tx) => {
      for (const s of [...scenes.slice(idx + 1)].reverse()) await tx.contentScene.update({ where: { id: s.id }, data: { order: s.order + 1 } });
      await tx.contentScene.create({
        data: {
          projectId: p.id,
          order: idx + 1,
          durationMs: said.durationMs,
          narration: said.narration,
          caption: said.caption,
          visualPrompt: animatedBeats(place)[0]!.visualPrompt,
          motion: 'still',
          transition: 'fade',
          imageAssetId: poster.id,
          simulation: sim,
          ...(said.lines ? { lines: said.lines } : {}),
          ...(said.chant ? { chant: said.chant } : {}),
        },
      });
    });
    await this.touch(p.id);
    await this.audit.log({ actorId: userId, action: said.chant ? 'video.chant_added' : 'video.conversation_added', targetType: 'project', targetId: p.id, metadata: { place } });
    return this.dto(userId, p.id);
  }

  /**
   * Turns a scene into an animation, in place: the one named, or the one that shows what
   * the scene's words are about (a shot plays the shot, keeper and crowd reacting). Its
   * words stay; its picture becomes the animation's poster; it runs at least as long as
   * the animation. Drawn here with original cartoon people, badged SIMULATION: free.
   */
  async animateScene(userId: string, projectId: string, sceneId: string, choice: { moment?: AnimatedScene; beat?: 0 | 1 | 2 }) {
    const p = await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scene = await this.prisma.contentScene.findUnique({ where: { id: sceneId } });
    if (!scene || scene.projectId !== projectId) throw notFound('That scene');
    const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
    const { picked } = await animateSceneInPlace({ prisma: this.prisma, media: this.media }, p, scene, settings, choice);
    await this.touch(projectId);
    await this.audit.log({ actorId: userId, action: 'video.scene_animated', targetType: 'project', targetId: projectId, metadata: { sceneId, ...picked, chosen: Boolean(choice.moment) } });
    return this.dto(userId, projectId);
  }

  /**
   * The fan's own voice-over for a scene: their recording (or an audio file), confirmed as
   * their own voice, cleaned (silence trimmed, levelled to the generated voices) and stored.
   * The scene grows to fit it where the video's length allows. Free.
   */
  async setOwnVoice(userId: string, projectId: string, sceneId: string, audio: Buffer | undefined, ownVoice: boolean) {
    const p = await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scene = await this.prisma.contentScene.findUnique({ where: { id: sceneId } });
    if (!scene || scene.projectId !== projectId) throw notFound('That scene');
    if (!ownVoice) throw new AppError(400, 'voice_consent', 'Confirm that the recording is your own voice.');
    if (!audio?.length) throw new AppError(400, 'voice_missing', 'Record your voice or choose a recording first.');
    const { wav, durationMs } = await cleanVoice(audio);
    const asset = await this.media.put({ ownerId: userId, kind: 'AUDIO', source: 'UPLOAD', body: wav, mime: 'audio/wav', durationMs, provider: 'own-voice', prompt: 'The fan confirmed this is their own voice.', speech: await speechOf(wav) });
    const length = await (linesOf(scene) || chantOf(scene) ? lengthForTalk : lengthForVoice)(this.prisma, p, scene, durationMs);
    await this.prisma.contentScene.update({ where: { id: sceneId }, data: { voiceAssetId: asset.id, durationMs: length } });
    await this.touch(projectId);
    await this.audit.log({ actorId: userId, action: 'video.own_voice', targetType: 'project', targetId: projectId, metadata: { sceneId, durationMs, ownVoiceConfirmed: true } });
    return this.dto(userId, projectId);
  }

  /** Takes a scene's voice-over off (a recording or a generated one). */
  async removeVoice(userId: string, projectId: string, sceneId: string) {
    await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scene = await this.prisma.contentScene.findUnique({ where: { id: sceneId } });
    if (!scene || scene.projectId !== projectId) throw notFound('That scene');
    await this.prisma.contentScene.update({ where: { id: sceneId }, data: { voiceAssetId: null } });
    await this.touch(projectId);
    return this.dto(userId, projectId);
  }

  async duplicateScene(userId: string, projectId: string, sceneId: string) {
    await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId }, orderBy: { order: 'asc' } });
    if (scenes.length >= MAX_SCENES) throw badRequest(`Videos can have up to ${MAX_SCENES} scenes.`);
    const src = scenes.find((s) => s.id === sceneId);
    if (!src) throw notFound('That scene');
    await this.prisma.$transaction(async (tx) => {
      for (const s of scenes.filter((x) => x.order > src.order)) await tx.contentScene.update({ where: { id: s.id }, data: { order: s.order + 1 } });
      const { id: _id, createdAt: _c, updatedAt: _u, simulation, lines, chant, ...rest } = src;
      await tx.contentScene.create({ data: { ...rest, order: src.order + 1, ...(simulation ? { simulation: simulation as Prisma.InputJsonValue } : {}), ...(lines ? { lines: lines as Prisma.InputJsonValue } : {}), ...(chant ? { chant: chant as Prisma.InputJsonValue } : {}) } });
    });
    return this.dto(userId, projectId);
  }

  async deleteScene(userId: string, projectId: string, sceneId: string) {
    await this.ownedVideo(userId, projectId);
    await this.assertEditable(projectId);
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId }, orderBy: { order: 'asc' } });
    if (scenes.length <= MIN_SCENES) throw badRequest(`A video needs at least ${MIN_SCENES} scenes.`);
    if (!scenes.some((s) => s.id === sceneId)) throw notFound('That scene');
    await this.prisma.$transaction(async (tx) => {
      await tx.contentScene.delete({ where: { id: sceneId } });
      const rest = scenes.filter((s) => s.id !== sceneId);
      for (const [order, s] of rest.entries()) await tx.contentScene.update({ where: { id: s.id }, data: { order } });
    });
    await this.touch(projectId);
    return this.dto(userId, projectId);
  }

  /** What a full build would cost now, given which assets already exist. */
  async estimate(userId: string, projectId: string) {
    const p = await this.ownedVideo(userId, projectId);
    const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId } });
    const costs = await this.plans.costs();
    const missingImages = scenes.filter((s) => !s.imageAssetId).length;
    const missingVoices = settings.voiceEnabled ? scenes.filter((s) => !s.voiceAssetId && s.narration.trim()).length : 0;
    const durationMs = totalDurationMs(scenes.map((s) => ({ id: s.id, durationMs: s.durationMs, transition: s.transition as Scene['transition'] })));
    const render = Math.ceil(durationMs / 15000) * costs.video_render_per_15s;
    // Scenes without a picture are animated from their words (free) unless the fan chose AI pictures.
    const pictures = settings.visuals === 'pictures';
    const assets = missingImages * (pictures ? costs.scene_image : 0) + missingVoices * costs.scene_voiceover;
    return {
      missingImages,
      missingVoices,
      voiceId: settings.voiceId,
      durationMs,
      assetCredits: assets,
      renderCredits: render,
      totalCredits: assets + render,
      balance: await this.credits.balance(userId),
      fullBuildEstimate: estimateVideoCredits(scenes.length, Math.round(durationMs / 1000), costs, { pictures }).total,
    };
  }

  private async assertNoActiveAssetJob(projectId: string) {
    const busy = await this.prisma.generationJob.findFirst({ where: { projectId, status: { in: ACTIVE } } });
    if (busy) throw conflict('This project is already generating — wait for it to finish.', 'project_busy');
  }

  async generateAssets(userId: string, projectId: string, idempotencyKey: string): Promise<JobDto> {
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) return jobDto(existing);
    await this.ownedVideo(userId, projectId);
    await this.assertNoActiveAssetJob(projectId);
    const est = await this.estimate(userId, projectId);
    if (!est.missingImages && !est.missingVoices) throw badRequest('Every scene already has its visuals and voiceover.');
    if (est.missingVoices) await this.voices.assertUsable(userId, est.voiceId);
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.generationJob.create({
        data: {
          userId,
          projectId,
          type: 'VIDEO_ASSETS',
          status: 'QUEUED',
          idempotencyKey,
          input: { missingImages: est.missingImages, missingVoices: est.missingVoices },
          creditsCharged: est.assetCredits,
          stage: 'queued',
          message: 'Queued for the illustrators and voice booth…',
        },
      });
      await this.credits.charge(userId, est.assetCredits, `gen:${j.id}`, `Video assets (${est.missingImages} visuals, ${est.missingVoices} voiceovers)`, { type: 'generation', id: j.id }, tx);
      return j;
    });
    await this.jobs.enqueueMedia(job.id);
    return jobDto(job);
  }

  async regenerateScene(userId: string, projectId: string, sceneId: string, what: 'image' | 'voice' | 'clip', idempotencyKey: string): Promise<JobDto> {
    const existing = await this.prisma.generationJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) return jobDto(existing);
    const p = await this.ownedVideo(userId, projectId);
    await this.assertNoActiveAssetJob(projectId);
    const scene = await this.prisma.contentScene.findUnique({ where: { id: sceneId } });
    if (!scene || scene.projectId !== projectId) throw notFound('That scene');
    if (what === 'voice') {
      const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
      if (!scene.narration.trim()) throw badRequest('Write some narration for this scene first.');
      if (!settings.voiceEnabled) throw badRequest('Voiceover is switched off for this project.');
      await this.voices.assertUsable(userId, settings.voiceId);
    }
    if (what === 'clip' && !this.clips.available) throw new AppError(400, 'clips_unavailable', 'AI video clips are not available yet.');
    // A clip is priced by its length: the shortest the service makes that covers the scene.
    const seconds = clipSecondsFor(scene.durationMs);
    const cost = what === 'clip' ? seconds * (await this.plans.cost('scene_clip_second')) : await this.plans.cost(what === 'image' ? 'scene_image' : 'scene_voiceover');
    const type = { image: 'SCENE_IMAGE', voice: 'SCENE_VOICE', clip: 'SCENE_CLIP' }[what];
    const label = { image: 'Scene illustration', voice: 'Scene voiceover', clip: `AI video clip (${seconds}s)` }[what];
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.generationJob.create({
        data: { userId, projectId, sceneId, type, status: 'QUEUED', idempotencyKey, input: what === 'clip' ? { sceneId, seconds } : { sceneId }, creditsCharged: cost, stage: 'queued' },
      });
      await this.credits.charge(userId, cost, `gen:${j.id}`, label, { type: 'generation', id: j.id }, tx);
      return j;
    });
    await this.jobs.enqueueMedia(job.id);
    return jobDto(job);
  }

  async render(userId: string, projectId: string, idempotencyKey: string) {
    const existing = await this.prisma.renderJob.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } }, include: { output: true } });
    if (existing) return this.jobs.renderDto(existing);
    const p = await this.ownedVideo(userId, projectId);
    await this.assertNoActiveAssetJob(projectId);
    const active = await this.prisma.renderJob.findFirst({ where: { projectId, status: { in: ACTIVE } } });
    if (active) throw conflict('A render is already in progress for this project.', 'render_in_progress');
    const limits = await this.plans.limits(userId);
    const settings = videoSettingsSchema.parse(p.settings ?? defaultVideoSettings(p.language));
    const scenes = await this.prisma.contentScene.findMany({ where: { projectId }, orderBy: { order: 'asc' } });
    if (scenes.length < MIN_SCENES) throw badRequest(`A video needs at least ${MIN_SCENES} scenes.`);
    const est = await this.estimate(userId, projectId);
    if (est.durationMs > (limits.maxVideoSeconds + 2) * 1000) {
      throw new AppError(402, 'plan_limit', `This cut runs ${Math.round(est.durationMs / 1000)}s; your plan renders up to ${limits.maxVideoSeconds}s. Trim scenes or upgrade.`);
    }
    if (est.missingVoices) await this.voices.assertUsable(userId, settings.voiceId);
    if (!settings.watermark && !limits.watermarkRemoval) settings.watermark = true;
    const snapshot = { settings, scenes: scenes.map((s) => ({ id: s.id, order: s.order, durationMs: s.durationMs, caption: s.caption, narration: s.narration, motion: s.motion, transition: s.transition, visualPrompt: s.visualPrompt })) };
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.renderJob.create({
        data: { userId, projectId, status: 'QUEUED', idempotencyKey, resolution: limits.exportResolution, snapshot: snapshot as unknown as Prisma.InputJsonValue, creditsCharged: est.totalCredits, stage: 'queued', message: 'In the queue for the edit suite…' },
        include: { output: true },
      });
      await this.credits.charge(userId, est.totalCredits, `render:${j.id}`, `Video render (${Math.round(est.durationMs / 1000)}s${est.assetCredits ? ', incl. missing assets' : ''})`, { type: 'render', id: j.id }, tx);
      await tx.contentProject.update({ where: { id: projectId }, data: { status: 'RENDERING' } });
      return j;
    });
    await this.jobs.enqueueRender(job.id);
    await this.audit.log({ actorId: userId, action: 'video.render_requested', targetType: 'render', targetId: job.id, metadata: { credits: est.totalCredits } });
    return this.jobs.renderDto(job);
  }

  async renders(userId: string, projectId: string) {
    await this.ownedVideo(userId, projectId);
    const rows = await this.prisma.renderJob.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, take: 10, include: { output: true } });
    return Promise.all(rows.map((r) => this.jobs.renderDto(r)));
  }
}

export { projectInclude };
