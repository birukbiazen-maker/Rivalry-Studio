import { Inject, Injectable } from '@nestjs/common';
import { appLanguage, type Delivery, type Language, MY_VOICE, type MyVoiceDto, type VideoLanguage, VOICE_CONSENT_MS, VOICE_SAMPLE_MS, VOICE_TEST_TEXT, voiceConsentText } from '@sceneai/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest } from '../../common/errors';
import { logger } from '../../common/logger';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { env } from '../../config/env';
import { ProviderError, type SpeechResult, VOICE_CLONE_PROVIDER, type VoiceCloneProvider } from '../ai/types';
import { JobsService } from '../jobs/jobs.service';
import { getQueues } from '../jobs/queues';
import { cleanVoice } from '../media/voice-intake';
import { MediaService } from '../media/media.service';

/** A person's name in any script: letters, marks, spaces and . ' - only. */
const NAME = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]{1,59}$/u;
const NOT_READY = 'Your saved voice is not ready. Record it in Settings → My voice, or pick another narrator.';

/**
 * A creator's own voice, saved once and used to speak their scripts. The rules it keeps:
 * the voice is only ever its owner's to use; nothing is made without the recorded consent
 * sentence; the sample is deleted once the voice exists; and deleting a voice (or the
 * account) deletes the recordings at once and the service's copy, retried until it is gone.
 */
@Injectable()
export class VoiceProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    @Inject(VOICE_CLONE_PROVIDER) private readonly clone: VoiceCloneProvider,
  ) {}

  async dto(userId: string): Promise<MyVoiceDto> {
    const v = await this.prisma.voiceProfile.findUnique({ where: { activeUserId: userId } });
    return {
      available: this.clone.available,
      development: this.clone.available && this.clone.info.isDevelopment,
      company: env.AI_VOICE_COMPANY,
      voice: v ? { status: v.status as 'PENDING' | 'READY' | 'FAILED', language: appLanguage(v.language), speakerName: v.speakerName, error: v.error, createdAt: v.createdAt.toISOString() } : null,
    };
  }

  /** Saves a new voice from the two recordings, replacing the one there was. The voice is made by a job. */
  async create(userId: string, input: { speakerName: string; language: Language; agreed: boolean; consent?: Buffer; sample?: Buffer }): Promise<MyVoiceDto> {
    if (!this.clone.available) throw new AppError(400, 'my_voice_unavailable', 'Saved voices are not available yet.');
    if (!input.agreed) throw new AppError(400, 'voice_consent', 'Confirm that the recording is your own voice.');
    const speakerName = input.speakerName.trim().replace(/\s+/g, ' ');
    if (!NAME.test(speakerName)) throw new AppError(400, 'my_voice_name', 'Write your first and last name, as you say it in the recording.');
    if (!input.consent?.length || !input.sample?.length) throw new AppError(400, 'voice_missing', 'Record your voice or choose a recording first.');
    const consent = await cleanVoice(input.consent, { ...VOICE_CONSENT_MS, error: ['my_voice_consent_length', 'Read the whole consent sentence, and only that.'] });
    const sample = await cleanVoice(input.sample, { ...VOICE_SAMPLE_MS, error: ['my_voice_sample_length', 'Read the whole text: we need 10 to 90 seconds of your voice.'] });
    const store = (body: Buffer, durationMs: number, prompt: string) => this.media.put({ ownerId: userId, kind: 'AUDIO', source: 'UPLOAD', body, mime: 'audio/wav', durationMs, provider: 'voice-profile', prompt });
    const consentAsset = await store(consent.wav, consent.durationMs, 'Consent to make a synthetic version of their own voice.');
    const sampleAsset = await store(sample.wav, sample.durationMs, 'Voice sample; deleted once the voice is made.');
    const { jobId, old } = await this.prisma.$transaction(async (tx) => {
      const old = await this.retire(tx, userId);
      const profile = await tx.voiceProfile.create({
        data: { userId, activeUserId: userId, provider: this.clone.info.name, language: input.language, speakerName, companyName: env.AI_VOICE_COMPANY, consentText: voiceConsentText(input.language, speakerName, env.AI_VOICE_COMPANY), consentAssetId: consentAsset.id, sampleAssetId: sampleAsset.id },
      });
      const job = await tx.generationJob.create({ data: { userId, type: 'VOICE_PROFILE', status: 'QUEUED', idempotencyKey: `voice-${randomUUID()}`, input: { voiceProfileId: profile.id }, creditsCharged: 0, stage: 'queued' } });
      await this.audit.log({ actorId: userId, action: 'voice.saved', targetType: 'voice_profile', targetId: profile.id, metadata: { language: input.language, ownVoiceConfirmed: true, consentMs: consent.durationMs, sampleMs: sample.durationMs } }, tx);
      return { jobId: job.id, old };
    });
    await this.dropFiles(old);
    await this.jobs.enqueueMedia(jobId);
    return this.dto(userId);
  }

  /** The job: hands the recordings to the voice service, then deletes the sample. */
  async build(profileId: string) {
    const p = await this.prisma.voiceProfile.findUnique({ where: { id: profileId }, include: { consent: true, sample: true } });
    if (!p || p.status !== 'PENDING') return;
    if (!p.consent || !p.sample) throw new ProviderError('voice recordings missing', 'worker', false, 'Your recording is missing. Please record it again.');
    const { externalId } = await this.clone.create({ id: p.id, speakerName: p.speakerName, companyName: p.companyName, language: appLanguage(p.language), consent: await this.media.read(p.consent), sample: await this.media.read(p.sample) });
    const kept = await this.prisma.voiceProfile.updateMany({ where: { id: p.id, status: 'PENDING' }, data: { status: 'READY', externalVoiceId: externalId, provider: this.clone.info.name, sampleAssetId: null, error: null } });
    // Deleted while it was being made: the service's copy goes too.
    if (!kept.count) await this.clone.remove(p.id);
    await this.media.softDelete(p.sample.id);
  }

  /** The voice could not be made: say why, and keep none of the recordings. */
  async failed(profileId: string, message: string) {
    const p = await this.prisma.voiceProfile.findUnique({ where: { id: profileId } });
    if (!p || p.status !== 'PENDING') return;
    await this.prisma.voiceProfile.update({ where: { id: p.id }, data: { status: 'FAILED', error: message, consentAssetId: null, sampleAssetId: null } });
    await this.dropFiles([p.consentAssetId, p.sampleAssetId]);
  }

  async remove(userId: string) {
    const files = await this.prisma.$transaction(async (tx) => {
      const files = await this.retire(tx, userId);
      await this.audit.log({ actorId: userId, action: 'voice.deleted', targetType: 'user', targetId: userId }, tx);
      return files;
    });
    await this.dropFiles(files);
    await this.requestCleanup();
    return this.dto(userId);
  }

  /** Takes a user's voice out of use and forgets their name; the service's copy is deleted by `cleanup`. Returns its files. */
  async retire(tx: Tx, userId: string): Promise<(string | null)[]> {
    const p = await tx.voiceProfile.findUnique({ where: { activeUserId: userId } });
    if (!p) return [];
    await tx.voiceProfile.update({ where: { id: p.id }, data: { status: 'REMOVING', activeUserId: null, speakerName: '', consentText: '', consentAssetId: null, sampleAssetId: null, error: null } });
    return [p.consentAssetId, p.sampleAssetId];
  }

  private async dropFiles(ids: (string | null)[]) {
    for (const id of ids) if (id) await this.media.softDelete(id);
  }

  /** Asks the worker to delete the service's copies now, not at its next round. */
  async requestCleanup() {
    await getQueues().maintenance.add('voice-cleanup', {}).catch((err) => logger.warn({ err }, 'voice clean-up not queued; the next round will do it'));
  }

  /** Deletes removed voices from the voice service. What fails stays listed and is tried again next round. */
  async cleanup() {
    const rows = await this.prisma.voiceProfile.findMany({ where: { status: 'REMOVING' }, take: 100, orderBy: { updatedAt: 'asc' } });
    let removed = 0;
    for (const p of rows) {
      try {
        if (p.provider === this.clone.info.name) await this.clone.remove(p.id);
        else if (p.provider !== 'dev-voice-stand-in') throw new Error(`voice is held by ${p.provider}, but AI_VOICE_PROVIDER is ${this.clone.info.name}: set it back to delete the voice there`);
        await this.prisma.voiceProfile.delete({ where: { id: p.id } });
        removed++;
      } catch (err) {
        logger.error({ err, voice: p.id }, 'a deleted voice is still held by the voice service; will retry');
      }
    }
    return { removed, left: rows.length - removed };
  }

  /** Refuses to start work that needs a saved voice the owner doesn't have. */
  async assertUsable(userId: string, voiceId: string) {
    if (voiceId !== MY_VOICE) return;
    const p = await this.prisma.voiceProfile.findUnique({ where: { activeUserId: userId } });
    if (p?.status !== 'READY' || p.provider !== this.clone.info.name) throw new AppError(409, 'my_voice_not_ready', NOT_READY);
  }

  /** Speaks in the owner's saved voice. `ownerId` is always the project's owner: nobody else's voice can be asked for. */
  async speak(ownerId: string, text: string, language: VideoLanguage, signal?: AbortSignal, delivery?: Delivery): Promise<SpeechResult> {
    const p = await this.prisma.voiceProfile.findUnique({ where: { activeUserId: ownerId } });
    if (p?.status !== 'READY' || !p.externalVoiceId || p.provider !== this.clone.info.name) throw new ProviderError('no saved voice', 'worker', false, NOT_READY);
    return this.clone.synthesize({ externalId: p.externalVoiceId, text, language, delivery, signal });
  }

  /** A fixed line in the saved voice, for its owner to hear in Settings. */
  async test(userId: string, language: Language): Promise<Buffer> {
    await this.assertUsable(userId, MY_VOICE);
    try {
      return (await this.speak(userId, VOICE_TEST_TEXT[language], language)).audio;
    } catch (err) {
      if (err instanceof ProviderError) throw badRequest(err.userMessage);
      throw err;
    }
  }
}
