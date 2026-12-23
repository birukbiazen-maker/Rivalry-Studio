import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { createChallengeSchema, type CreateChallengeInput, submitEntrySchema, type SubmitEntryInput, voteSchema } from '@sceneai/shared';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, OptionalUser, Public, Roles } from '../auth/auth.decorators';
import { GamificationService, type Period } from '../gamification/gamification.service';
import { MediaService } from '../media/media.service';
import { ChallengesService } from './challenges.service';

@Controller()
export class ChallengesController {
  constructor(
    private readonly challenges: ChallengesService,
    private readonly gamification: GamificationService,
    private readonly media: MediaService,
  ) {}

  @Public()
  @Get('challenges')
  list(@OptionalUser() user: AuthUser | null, @Query('phase') phase?: string, @Query('communityId') communityId?: string) {
    return this.challenges.list(user?.id ?? null, { phase, communityId });
  }

  @RateLimit({ key: 'challenge-create', limit: 10, windowSec: 3600 })
  @Post('challenges')
  create(@CurrentUser() user: AuthUser, @Body(zod(createChallengeSchema)) body: CreateChallengeInput) {
    return this.challenges.create(user, body);
  }

  @Public()
  @Get('challenges/:slug')
  get(@OptionalUser() user: AuthUser | null, @Param('slug') slug: string) {
    return this.challenges.get(slug, user?.id ?? null);
  }

  @Public()
  @Get('challenges/:slug/entries')
  entries(@OptionalUser() user: AuthUser | null, @Param('slug') slug: string) {
    return this.challenges.entries(slug, user?.id ?? null);
  }

  @RateLimit({ key: 'challenge-enter', limit: 20, windowSec: 600 })
  @Post('challenges/:slug/entries')
  submit(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(submitEntrySchema)) body: SubmitEntryInput) {
    return this.challenges.submit(user.id, slug, body);
  }

  @RateLimit({ key: 'vote', limit: 30, windowSec: 600 })
  @Post('challenges/:slug/votes')
  vote(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(voteSchema)) body: { entryId: string }) {
    return this.challenges.vote(user.id, slug, body.entryId);
  }

  @Roles('ADMIN', 'MODERATOR')
  @Post('challenges/:slug/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.challenges.cancel(user.id, slug);
  }

  @Public()
  @Get('leaderboards')
  async leaderboard(@OptionalUser() user: AuthUser | null, @Query('period') period?: string, @Query('clubId') clubId?: string) {
    const p: Period = period === 'month' ? 'MONTH' : period === 'all' ? 'ALL_TIME' : 'WEEK';
    const scope = clubId ? `club:${clubId}` : 'global';
    const [board, me] = await Promise.all([this.gamification.leaderboard(p, scope, this.media), user ? this.gamification.myRank(user.id, p, scope) : null]);
    return { ...board, period: p, scope, me };
  }
}
