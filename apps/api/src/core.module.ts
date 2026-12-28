import { Global, Module } from '@nestjs/common';
import { AuditService } from './common/audit.service';
import { PrismaService } from './common/prisma.service';
import { RedisService } from './common/redis.service';
import { GuestsService } from './modules/auth/guests.service';
import { AiModule } from './modules/ai/ai.module';
import { CreditsService } from './modules/billing/credits.service';
import { PlansService } from './modules/billing/plans.service';
import { FootballService } from './modules/football/football.service';
import { MatchNoticesService } from './modules/football/match-notices.service';
import { GamificationService } from './modules/gamification/gamification.service';
import { JobsService } from './modules/jobs/jobs.service';
import { MediaService } from './modules/media/media.service';
import { ModerationService } from './modules/moderation/moderation.service';
import { NotificationsService } from './modules/notifications/notifications.service';
import { PushService } from './modules/notifications/push.service';
import { TelegramService } from './modules/telegram/telegram.service';
import { PredictionNoticesService } from './modules/predictions/prediction-notices.service';
import { PredictionsService } from './modules/predictions/predictions.service';
import { ShootoutsService } from './modules/shootouts/shootouts.service';
import { PostsService } from './modules/community/posts.service';
import { ChallengesService } from './modules/challenges/challenges.service';
import { StudioService } from './modules/studio/studio.service';
import { Mailer } from './modules/mail/mailer';
import { FanInvitesService } from './modules/fans/fan-invites.service';
import { DiscoveryService } from './modules/discovery/discovery.service';
import { FormatsService } from './modules/mashup/formats.service';
import { CopilotService } from './modules/mashup/copilot.service';
import { MashupsService } from './modules/mashup/mashups.service';
import { SourcesService } from './modules/mashup/sources.service';
import { DashboardService } from './modules/posting/dashboard.service';
import { ExportsService } from './modules/posting/exports.service';
import { PostingService } from './modules/posting/posting.service';
import { YoutubeService } from './modules/mashup/youtube.service';
import { VoiceProfilesService } from './modules/voice/voice-profiles.service';

const shared = [
  PrismaService,
  RedisService,
  AuditService,
  MediaService,
  ModerationService,
  NotificationsService,
  PushService,
  TelegramService,
  GamificationService,
  PlansService,
  CreditsService,
  JobsService,
  FootballService,
  MatchNoticesService,
  PostsService,
  ChallengesService,
  StudioService,
  Mailer,
  VoiceProfilesService,
  FanInvitesService,
  GuestsService,
  PredictionsService,
  PredictionNoticesService,
  ShootoutsService,
  YoutubeService,
  SourcesService,
  MashupsService,
  CopilotService,
  FormatsService,
  ExportsService,
  PostingService,
  DashboardService,
  DiscoveryService,
];

/** Services shared by the HTTP app and the media worker. */
@Global()
@Module({ imports: [AiModule], providers: shared, exports: shared })
export class CoreModule {}
