import { Injectable } from '@nestjs/common';
import { logger } from '../../common/logger';
import { PrismaService } from '../../common/prisma.service';
import { GuestsService } from '../auth/guests.service';
import { ShootoutsService } from '../shootouts/shootouts.service';
import { CreditsService } from '../billing/credits.service';
import { ChallengesService } from '../challenges/challenges.service';
import { FootballService } from '../football/football.service';
import { MatchNoticesService } from '../football/match-notices.service';
import { JobsService } from '../jobs/jobs.service';
import { getQueues, type MaintenanceJobName } from '../jobs/queues';
import { EmailOutboxService } from '../notifications/email-outbox.service';
import { PushService } from '../notifications/push.service';
import { TelegramService } from '../telegram/telegram.service';
import { PredictionNoticesService } from '../predictions/prediction-notices.service';
import { MashupProcessor } from '../mashup/mashup.processor';
import { SourcesService } from '../mashup/sources.service';
import { PostingService } from '../posting/posting.service';
import { VoiceProfilesService } from '../voice/voice-profiles.service';

const STALE_MS = 20 * 60 * 1000;
/** Written while the request waits: no queue knows them. */
const INLINE = ['IDEAS', 'POSTING'];

@Injectable()
export class MaintenanceProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly football: FootballService,
    private readonly matches: MatchNoticesService,
    private readonly predictions: PredictionNoticesService,
    private readonly challenges: ChallengesService,
    private readonly credits: CreditsService,
    private readonly jobs: JobsService,
    private readonly emails: EmailOutboxService,
    private readonly push: PushService,
    private readonly voices: VoiceProfilesService,
    private readonly guests: GuestsService,
    private readonly shootouts: ShootoutsService,
    private readonly telegram: TelegramService,
    private readonly mashups: MashupProcessor,
    private readonly sources: SourcesService,
    private readonly posting: PostingService,
  ) {}

  async process(name: MaintenanceJobName) {
    switch (name) {
      case 'football-sync':
        return this.football.sync();
      case 'live-scores':
        return this.football.syncLive();
      case 'match-notices':
        return this.matches.tick();
      case 'prediction-notices':
        return this.predictions.tick();
      case 'challenge-tick':
        return this.challenges.tick();
      case 'reap-stale-jobs':
        return this.reap();
      case 'send-emails':
        return this.emails.drain();
      case 'send-push':
        return this.push.drain();
      case 'send-telegram':
        return this.telegram.drain();
      case 'voice-cleanup':
        return this.voices.cleanup();
      case 'guest-sweep':
        await this.shootouts.sweep();
        await this.sources.sweep();
        await this.sources.refreshYoutube();
        await this.posting.sweep();
        return this.guests.sweep();
    }
  }

  /** Fails and refunds jobs orphaned by a crashed worker (no live BullMQ job behind them). */
  async reap() {
    const cutoff = new Date(Date.now() - STALE_MS);
    const q = getQueues();
    let reaped = 0;
    const gens = await this.prisma.generationJob.findMany({ where: { status: { in: ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'] }, updatedAt: { lt: cutoff }, type: { notIn: INLINE } } });
    for (const g of gens) {
      const live = (await q.media.getJob(g.id)) ?? (await q.render.getJob(g.id));
      if (live && ((await live.isActive()) || (await live.isWaiting()) || (await live.isDelayed()))) continue;
      await this.credits.refundCharge(`gen:${g.id}`, 'job interrupted');
      await this.jobs.updateGeneration(g.id, { status: 'FAILED', error: 'This job was interrupted. Your credits have been refunded — please try again.', finishedAt: new Date() });
      if (g.type === 'VOICE_PROFILE') await this.voices.failed((g.input as { voiceProfileId: string }).voiceProfileId, 'Making your voice was interrupted. Please record it again.');
      if (g.type === 'SOURCE_PREPARE') await this.mashups.sourceFailed(g, 'Something went wrong on our side while preparing this video. Try again.', false);
      if (g.type === 'STORYBOARD' && g.projectId) await this.prisma.contentProject.update({ where: { id: g.projectId }, data: { status: 'FAILED' } });
      reaped++;
    }
    const renders = await this.prisma.renderJob.findMany({ where: { status: { in: ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'] }, updatedAt: { lt: cutoff } } });
    for (const r of renders) {
      const live = await q.render.getJob(r.id);
      if (live && ((await live.isActive()) || (await live.isWaiting()) || (await live.isDelayed()))) continue;
      await this.credits.refundCharge(`render:${r.id}`, 'render interrupted');
      await this.jobs.updateRender(r.id, { status: 'FAILED', error: 'This render was interrupted. Your credits have been refunded — please try again.', finishedAt: new Date() });
      await this.prisma.contentProject.update({ where: { id: r.projectId }, data: { status: 'READY' } });
      reaped++;
    }
    // These run inline in the request; a stuck row only needs closing.
    await this.prisma.generationJob.updateMany({ where: { type: { in: INLINE }, status: 'RUNNING', updatedAt: { lt: cutoff } }, data: { status: 'FAILED', error: 'Interrupted' } });
    if (reaped) logger.warn({ reaped }, 'reaped stale jobs');
    return { reaped };
  }
}
