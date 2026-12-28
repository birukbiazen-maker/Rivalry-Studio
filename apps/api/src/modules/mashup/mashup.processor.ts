import { Inject, Injectable } from '@nestjs/common';
import { appLanguage, isLanguage, type Language, MAX_RECORDING_SECONDS, MIN_CLIPS, type RecordingRole } from '@sceneai/shared';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { logger } from '../../common/logger';
import { PrismaService } from '../../common/prisma.service';
import type { GenerationJob, Prisma, VideoSource } from '../../generated/prisma/client';
import { ProviderError, TEXT_PROVIDER, type TextProvider, TRANSCRIBE_PROVIDER, type TranscribeProvider, type Usage } from '../ai/types';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { CancelledError } from '../jobs/cancelled';
import { JobsService } from '../jobs/jobs.service';
import { FfmpegStopped } from '../media/ffmpeg';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { isHeard, prepareVideo, speechMp3, stillAt, unusable } from './analysis/prepare';
import { findMoments, measure, recordingMoments } from './analysis/signals';
import { type KnownMoment, watchMoments } from './analysis/watch';
import type { AssetGenerator } from '../render/media.processor';
import type { SpokenLine } from './commentary';
import { CopilotService } from './copilot.service';
import { MashupsService } from './mashups.service';
import { writePlan } from './plan-writer';
import { signalsRow } from './rows';
import { deleteParts, partKey } from './source-files';

/** Runs `work` on every item, a few at a time. */
async function eachOf<T, R>(items: T[], atOnce: number, work: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  const queue = items.map((_, i) => i);
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) out[i] = await work(items[i]!, i);
    }),
  );
  return out;
}

/** The background work of a mashup: getting a video ready and finding its moments, and putting the clips together. */
@Injectable()
export class MashupProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly media: MediaService,
    private readonly credits: CreditsService,
    private readonly plans: PlansService,
    private readonly moderation: ModerationService,
    private readonly mashups: MashupsService,
    private readonly assistant: CopilotService,
    @Inject(TEXT_PROVIDER) private readonly text: TextProvider,
    @Inject(TRANSCRIBE_PROVIDER) private readonly transcriber: TranscribeProvider,
  ) {}

  private async cancelled(jobId: string) {
    return (await this.prisma.generationJob.findUnique({ where: { id: jobId }, select: { status: true } }))?.status === 'CANCEL_REQUESTED';
  }

  private async checkCancelled(jobId: string) {
    if (await this.cancelled(jobId)) throw new CancelledError('cancelled');
  }

  /** The file, put back together from its parts. */
  private async assemble(s: VideoSource, file: string) {
    const out = createWriteStream(file);
    for (const n of [...s.parts].sort((a, b) => a - b)) if (!out.write(await this.media.storage.get(partKey(s.uploadId!, n)))) await once(out, 'drain');
    out.end();
    await once(out, 'finish');
  }

  /** SOURCE_PREPARE: one ordinary video of whatever came in, the moments worth cutting out, and what they show. */
  async prepareSource(job: GenerationJob) {
    const { sourceId } = job.input as { sourceId: string };
    const s = await this.prisma.videoSource.findUnique({ where: { id: sourceId }, include: { project: true } });
    // Removed, or its file was replaced, while this waited.
    if (!s || s.jobId !== job.id || s.status !== 'PREPARING' || s.project.deletedAt) throw new CancelledError('source gone');
    if (!s.uploadId) throw unusable('The file is no longer here. Add it again.', 'parts missing');
    const { sourceMinutes } = await this.plans.limits(job.userId);
    const dir = await mkdtemp(path.join(os.tmpdir(), `sceneai-source-${job.id}-`));
    try {
      await this.jobs.updateGeneration(job.id, { stage: 'read', progress: 3, message: 'Reading your video…' });
      const input = path.join(dir, 'input');
      await this.assemble(s, input);

      let told = 0;
      const video = await prepareVideo(input, dir, {
        ...(s.type === 'RECORDING'
          ? { maxMs: MAX_RECORDING_SECONDS * 1000, tooLong: `A recording of yourself can be up to ${MAX_RECORDING_SECONDS} seconds long. Record a shorter one.` }
          : { maxMs: sourceMinutes * 60_000, tooLong: `Your plan takes videos up to ${sourceMinutes} minutes long. Cut a shorter piece, or upgrade.` }),
        onProgress: (f) => {
          if (Date.now() - told < 1000) return;
          told = Date.now();
          void this.jobs.updateGeneration(job.id, { stage: 'prepare', progress: 5 + Math.round(f * 50), message: 'Getting it ready to cut…' }).catch(() => undefined);
        },
        stop: () => this.cancelled(job.id),
      });

      await this.checkCancelled(job.id);
      await this.jobs.updateGeneration(job.id, { stage: 'moments', progress: 58, message: 'Looking for the good moments…' });
      const tracks = measure(video.frames, video.sound, video.durationMs);
      const found = s.type === 'RECORDING' ? recordingMoments(tracks, video.durationMs, (s.role ?? 'reaction') as RecordingRole) : findMoments(tracks, video.durationMs);
      let moments: KnownMoment[] = found.map((m) => ({ ...m, description: '', tags: [], participants: [], transcript: '' }));

      const said = await this.listen(job, video, moments, dir);
      moments = said.moments;
      const transcribed = moments.some((m) => m.transcript);

      const seen = await this.watch(job, { video: video.file, dir, title: s.title, language: await this.appLanguageOf(s.project), moments });
      if (seen) moments = seen.moments;

      await this.checkCancelled(job.id);
      await this.jobs.updateGeneration(job.id, { stage: 'store', progress: 92, message: 'Saving what we found…' });
      await this.store(job, s, { video, moments, cuts: tracks.cuts, transcribed, watched: !!seen, dir });
      await this.jobs.updateGeneration(job.id, {
        status: 'SUCCEEDED',
        progress: 100,
        stage: 'done',
        message: 'Found the moments',
        output: { moments: moments.length, watched: !!seen, transcribed },
        ...(seen ? { provider: this.text.info.name, model: seen.model, inputTokens: seen.usage.inputTokens, outputTokens: seen.usage.outputTokens } : {}),
        costMicrosUsd: (seen?.usage.costMicrosUsd ?? 0) + said.cost,
        finishedAt: new Date(),
      });
    } catch (err) {
      throw err instanceof FfmpegStopped ? new CancelledError('stopped') : err;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** What is said, when a service writes it down. Without one, or when it fails, the moments simply have no words. */
  private async listen(job: GenerationJob, video: Awaited<ReturnType<typeof prepareVideo>>, moments: KnownMoment[], dir: string): Promise<{ moments: KnownMoment[]; cost: number }> {
    // Nothing is asked about silence: it costs money, and some models hear words in it.
    const heard = moments.filter((m) => isHeard(video.sound, m));
    if (!this.transcriber.available || !heard.length) return { moments, cost: 0 };
    await this.jobs.updateGeneration(job.id, { stage: 'listen', progress: 62, message: 'Listening to what is said…' });
    try {
      const { words, usage } = await this.transcriber.transcribe({
        stretches: heard,
        durationMs: video.durationMs,
        sound: (part) => speechMp3(video.file, path.join(dir, part ? `speech-${part.startMs}-${part.endMs}.mp3` : 'speech.mp3'), part),
      });
      return { moments: moments.map((m) => ({ ...m, transcript: words[heard.indexOf(m)] ?? '' })), cost: usage.costMicrosUsd };
    } catch (err) {
      logger.warn({ err, jobId: job.id }, 'transcription failed; carrying on without words');
      return { moments, cost: 0 };
    }
  }

  /** What a moment shows is read by its creator, in the app: in the video's language where the app has it, otherwise in theirs. */
  private async appLanguageOf(p: { language: string; ownerId: string }): Promise<Language> {
    if (isLanguage(p.language)) return p.language;
    return appLanguage((await this.prisma.userPreference.findUnique({ where: { userId: p.ownerId }, select: { language: true } }))?.language ?? 'en');
  }

  /** Lets the AI look at the moments. If it can't, its credits go back and what was measured has to do. */
  private async watch(job: GenerationJob, o: Omit<Parameters<typeof watchMoments>[1], 'onProgress'>): Promise<{ moments: KnownMoment[]; usage: Usage; model: string } | null> {
    if (!this.text.sees || !o.moments.length) return null;
    const progress = (f: number) => this.jobs.updateGeneration(job.id, { stage: 'watch', progress: 66 + Math.round(f * 24), message: 'Watching the moments…' });
    await progress(0);
    try {
      return await watchMoments(this.text, {
        ...o,
        onProgress: async (f) => {
          await this.checkCancelled(job.id);
          await progress(f);
        },
      });
    } catch (err) {
      if (err instanceof CancelledError) throw err;
      logger.warn({ err, jobId: job.id }, 'watching failed; keeping the measured moments');
      await this.credits.refundCharge(`gen:${job.id}`, 'the AI could not watch this video');
      return null;
    }
  }

  private async store(job: GenerationJob, s: VideoSource, r: { video: Awaited<ReturnType<typeof prepareVideo>>; moments: KnownMoment[]; cuts: number[]; transcribed: boolean; watched: boolean; dir: string }) {
    const { video, moments } = r;
    const own = { ownerId: job.userId, source: 'UPLOAD', provider: 'mashup' } as const;
    const picture = async (ms: number, edge: number, name: string) => {
      const file = path.join(r.dir, `${name}.jpg`);
      await stillAt(video.file, Math.min(ms, video.durationMs - 100), edge, file);
      const webp = await sharp(await readFile(file)).webp({ quality: 78 }).toBuffer({ resolveWithObject: true });
      return this.media.put({ ...own, kind: 'IMAGE', body: webp.data, mime: 'image/webp', width: webp.info.width, height: webp.info.height });
    };
    const stored: string[] = [];
    const keep = async <T extends { id: string }>(asset: Promise<T>) => {
      const a = await asset;
      stored.push(a.id);
      return a.id;
    };
    try {
      const best = moments.reduce<KnownMoment | null>((a, b) => (!a || b.comedy > a.comedy ? b : a), null);
      const videoId = await keep(this.media.putFile({ ...own, kind: 'VIDEO', file: video.file, mime: 'video/mp4', width: video.width, height: video.height, durationMs: video.durationMs }));
      const cover = await keep(picture(best?.peakMs ?? video.durationMs / 2, 640, 'cover'));
      const pictures = await eachOf(moments, 3, (m, i) => keep(picture(m.peakMs, 320, `moment-${i}`)));
      const analysis = { cuts: r.cuts, watched: r.watched, transcribed: r.transcribed } satisfies Prisma.InputJsonValue;
      await this.prisma.$transaction(async (tx) => {
        const mine = await tx.videoSource.updateMany({
          where: { id: s.id, jobId: job.id, status: 'PREPARING', project: { deletedAt: null } },
          data: { status: 'READY', error: null, videoAssetId: videoId, thumbnailAssetId: cover, durationMs: video.durationMs, width: video.width, height: video.height, hasSound: video.hasSound, analysis, uploadId: null, parts: [] },
        });
        if (!mine.count) throw new CancelledError('source gone');
        await tx.sourceMoment.deleteMany({ where: { sourceId: s.id } });
        await tx.sourceMoment.createMany({ data: moments.map(({ focus, ...m }, i) => ({ ...m, signals: signalsRow({ signals: m.signals, focus }), sourceId: s.id, thumbnailAssetId: pictures[i]! })) });
      });
    } catch (err) {
      for (const id of stored) await this.media.softDelete(id).catch(() => undefined);
      throw err;
    }
    await deleteParts(this.media.storage, s);
  }

  /** What a source looks like after its job ended without a result. A file that can't be used goes; anything else can be tried again. */
  async sourceFailed(job: GenerationJob, message: string, unusableFile: boolean) {
    const { sourceId } = job.input as { sourceId: string };
    const s = await this.prisma.videoSource.findFirst({ where: { id: sourceId, jobId: job.id, status: 'PREPARING' } });
    if (!s) return;
    await this.prisma.videoSource.update({ where: { id: s.id }, data: { status: 'FAILED', error: message, ...(unusableFile ? { uploadId: null, parts: [] } : {}) } });
    if (unusableFile) await deleteParts(this.media.storage, s);
  }

  /** MASHUP_VOICES: the commentators' lines, spoken. Each is kept as it is made, so another try makes only what is missing. */
  async speak(job: GenerationJob, assets: AssetGenerator) {
    const { lines } = job.input as unknown as { lines: SpokenLine[] };
    const project = await this.prisma.contentProject.findUniqueOrThrow({ where: { id: job.projectId! } });
    const { made, cost, provider } = await assets.commentary(project, lines, async (i, count) => {
      await this.checkCancelled(job.id);
      await this.jobs.updateGeneration(job.id, { stage: 'voiceover', progress: 10 + Math.round((i / count) * 85), message: `Recording line ${i + 1} of ${count}…` });
    });
    await this.jobs.updateGeneration(job.id, { status: 'SUCCEEDED', progress: 100, stage: 'done', message: 'The commentary is ready', output: { lines: made }, ...(provider ? { provider } : {}), costMicrosUsd: cost, finishedAt: new Date() });
  }

  /** MASHUP_EDIT: a request to the copilot. Only an AI's work that changed something is paid for. */
  async copilot(job: GenerationJob) {
    const { info, usage, changed } = await this.assistant.work(
      job,
      (progress, message) => this.jobs.updateGeneration(job.id, { stage: 'edit', progress, message }).then(() => undefined),
      () => this.checkCancelled(job.id),
    );
    if (!info || !changed) await this.credits.refundCharge(`gen:${job.id}`, info ? 'nothing was changed' : 'no AI was needed');
    await this.jobs.updateGeneration(job.id, {
      status: 'SUCCEEDED',
      progress: 100,
      stage: 'done',
      message: 'Done',
      output: { changed, writer: info ? 'ai' : 'rules' },
      ...(info ? { provider: info.name, model: info.model } : {}),
      ...usage,
      finishedAt: new Date(),
    });
  }

  /** MASHUP_PLAN: the clips, their order and their words, in place of the timeline. */
  async plan(job: GenerationJob) {
    const { seed } = job.input as { seed: number };
    const projectId = job.projectId!;
    await this.jobs.updateGeneration(job.id, { stage: 'plan', progress: 25, message: 'Working out the joke…' });
    const given = await this.mashups.planInput(projectId, seed);
    const written = given && (await writePlan(this.text, this.moderation, given.input, given.titles));
    if (!written || written.clips.length < MIN_CLIPS) throw new ProviderError('too few clips', 'mashup', false, 'There is not enough in your videos for a mashup yet. Add another video, or show hidden moments again.');
    await this.checkCancelled(job.id);
    await this.jobs.updateGeneration(job.id, { stage: 'timeline', progress: 85, message: 'Laying out the clips…' });
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM content_projects WHERE id = ${projectId} FOR UPDATE`;
      await this.mashups.replaceTimeline(tx, projectId, written.clips, { logline: written.storyline });
    });
    await this.jobs.updateGeneration(job.id, {
      status: 'SUCCEEDED',
      progress: 100,
      stage: 'done',
      message: 'Your mashup is ready to watch',
      output: { clips: written.clips.length, writer: written.info ? 'ai' : 'rules' },
      ...(written.info ? { provider: written.info.name, model: written.info.model } : {}),
      inputTokens: written.usage.inputTokens,
      outputTokens: written.usage.outputTokens,
      costMicrosUsd: written.usage.costMicrosUsd,
      finishedAt: new Date(),
    });
  }
}
