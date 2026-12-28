import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { createPredictionLeagueSchema, type CreatePredictionLeagueInput, guessSchema, leagueNameSchema, type ScoreGuess, weekSchema } from '@sceneai/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, OptionalUser, Public } from '../auth/auth.decorators';
import { PredictionsService } from './predictions.service';

const weekQuery = z.object({ week: weekSchema.optional() });
const teaseQuery = z.object({ week: weekSchema, friendId: z.string().min(1).max(64) });
const renameSchema = z.object({ name: leagueNameSchema });
const teasingSchema = z.object({ teasing: z.boolean() });

@Controller()
export class PredictionsController {
  constructor(private readonly predictions: PredictionsService) {}

  @Get('predictions')
  overview(@CurrentUser() user: AuthUser) {
    return this.predictions.overview(user.id);
  }

  @Get('predictions/matches')
  matches(@CurrentUser() user: AuthUser, @Query(zod(weekQuery)) q: { week?: string }) {
    return this.predictions.matches(user.id, q.week);
  }

  /** The steppers save by themselves, so this is called often. */
  @RateLimit({ key: 'prediction-guess', limit: 300, windowSec: 600 })
  @Put('predictions/matches/:fixtureId')
  guess(@CurrentUser() user: AuthUser, @Param('fixtureId') fixtureId: string, @Body(zod(guessSchema)) body: ScoreGuess) {
    return this.predictions.guess(user.id, fixtureId, body);
  }

  @RateLimit({ key: 'prediction-league-create', limit: 10, windowSec: 3600 })
  @Post('predictions/leagues')
  create(@CurrentUser() user: AuthUser, @Body(zod(createPredictionLeagueSchema)) body: CreatePredictionLeagueInput) {
    return this.predictions.create(user.id, body);
  }

  @Get('predictions/leagues/:id')
  league(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query(zod(weekQuery)) q: { week?: string }) {
    return this.predictions.league(user.id, id, q.week);
  }

  @RateLimit({ key: 'prediction-league-edit', limit: 60, windowSec: 3600 })
  @Patch('predictions/leagues/:id')
  rename(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(renameSchema)) body: { name: string }) {
    return this.predictions.rename(user.id, id, body.name);
  }

  @Delete('predictions/leagues/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.predictions.remove(user.id, id);
  }

  @RateLimit({ key: 'prediction-league-edit', limit: 60, windowSec: 3600 })
  @HttpCode(200)
  @Post('predictions/leagues/:id/link')
  newLink(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.predictions.newLink(user.id, id);
  }

  @HttpCode(200)
  @Post('predictions/leagues/:id/leave')
  leave(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.predictions.leave(user.id, id);
  }

  @Delete('predictions/leagues/:id/members/:userId')
  removeMember(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('userId') userId: string) {
    return this.predictions.removeMember(user.id, id, userId);
  }

  @Put('predictions/leagues/:id/teasing')
  setTeasing(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(teasingSchema)) body: { teasing: boolean }) {
    return this.predictions.setTeasing(user.id, id, body.teasing);
  }

  /** What a video about whoever came last starts from. */
  @Get('predictions/leagues/:id/tease')
  tease(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query(zod(teaseQuery)) q: { week: string; friendId: string }) {
    return this.predictions.teaseFor(user.id, { leagueId: id, ...q });
  }

  @Public()
  @RateLimit({ key: 'prediction-invite-view', limit: 120, windowSec: 60, by: 'ip' })
  @Get('prediction-invites/:token')
  invite(@OptionalUser() user: AuthUser | null, @Param('token') token: string) {
    return this.predictions.invite(token, user?.id ?? null);
  }

  @RateLimit({ key: 'prediction-invite-join', limit: 40, windowSec: 3600 })
  @HttpCode(200)
  @Post('prediction-invites/:token/join')
  join(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    return this.predictions.join(user.id, token);
  }

  /** What the link shows in other apps; read by its page for the meta tags. */
  @Public()
  @RateLimit({ key: 'prediction-invite-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get('prediction-invites/:token/preview')
  preview(@Param('token') token: string) {
    return this.predictions.preview(token);
  }

  @Public()
  @RateLimit({ key: 'prediction-invite-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get('prediction-invites/:token/preview.jpg')
  async previewImage(@Param('token') token: string, @Res() res: Response) {
    const jpeg = await this.predictions.previewImage(token);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(jpeg);
  }
}
