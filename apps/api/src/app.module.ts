import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { RateLimitGuard } from './common/rate-limit';
import { CoreModule } from './core.module';
import { AdminController } from './modules/admin/admin.controller';
import { ScriptCheckController } from './modules/script-check/script-check.controller';
import { ScriptCheckService } from './modules/script-check/script-check.service';
import { AdminService } from './modules/admin/admin.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthService } from './modules/auth/auth.service';
import { ReauthService } from './modules/auth/reauth.service';
import { SecondStepController } from './modules/auth/second-step.controller';
import { SecondStepService } from './modules/auth/second-step.service';
import { TelegramAuthController } from './modules/auth/telegram-auth.controller';
import { TelegramAuthService } from './modules/auth/telegram-auth.service';
import { DevTelegramController } from './modules/telegram/dev-telegram.controller';
import { env, isProd } from './config/env';
import { BillingController } from './modules/billing/billing.controller';
import { BillingService } from './modules/billing/billing.service';
import { ChallengesController } from './modules/challenges/challenges.controller';
import { CommunitiesService } from './modules/community/communities.service';
import { CommunityController } from './modules/community/community.controller';
import { FanInvitesController } from './modules/fans/fan-invites.controller';
import { FootballController } from './modules/football/football.controller';
import { HealthController, MetricsController } from './modules/health/health.controller';
import { JobsController } from './modules/jobs/jobs.controller';
import { MediaController } from './modules/media/media.controller';
import { NotificationsController } from './modules/notifications/notifications.controller';
import { PushController } from './modules/notifications/push.controller';
import { PredictionsController } from './modules/predictions/predictions.controller';
import { MashupController, MashupFormatsController } from './modules/mashup/mashup.controller';
import { DiscoveryController } from './modules/discovery/discovery.controller';
import { PostingController } from './modules/posting/posting.controller';
import { ShootoutsController } from './modules/shootouts/shootouts.controller';
import { StudioController } from './modules/studio/studio.controller';
import { VoiceController } from './modules/voice/voice.controller';
import { UsersController } from './modules/users/users.controller';
import { UsersService } from './modules/users/users.service';
import { VideoController } from './modules/video/video.controller';
import { VideoService } from './modules/video/video.service';

@Module({
  imports: [CoreModule],
  controllers: [
    HealthController,
    MetricsController,
    AuthController,
    SecondStepController,
    TelegramAuthController,
    ...(env.TELEGRAM_PROVIDER === 'dev' && !isProd ? [DevTelegramController] : []),
    UsersController,
    FanInvitesController,
    PredictionsController,
    VoiceController,
    FootballController,
    MediaController,
    StudioController,
    VideoController,
    JobsController,
    CommunityController,
    ChallengesController,
    NotificationsController, PushController,
    BillingController,
    AdminController,
    ScriptCheckController,
    ShootoutsController,
    MashupController,
    PostingController,
    DiscoveryController,
    MashupFormatsController,
  ],
  providers: [
    AuthService,
    ReauthService,
    SecondStepService,
    TelegramAuthService,
    UsersService,
    VideoService,
    CommunitiesService,
    BillingService,
    AdminService,
    ScriptCheckService,
    // Order matters: authenticate first, then rate-limit per user.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
