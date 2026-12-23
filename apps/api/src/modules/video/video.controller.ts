import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  addMomentSchema,
  animateSceneSchema,
  addSceneSchema,
  createVideoProjectSchema,
  type CreateVideoProjectInput,
  reorderScenesSchema,
  updateSceneSchema,
  type UpdateSceneInput,
  updateVideoProjectSchema,
} from '@rivalry/shared';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, Public } from '../auth/auth.decorators';
import { musicFile } from '../render/music';
import { MUSIC_TRACK_KEYS, type MusicTrack } from '@rivalry/shared';
import { notFound } from '../../common/errors';
import { idemKey } from '../studio/studio.controller';
import { VideoService } from './video.service';

const regenSchema = z.object({ what: z.enum(['image', 'voice']) });

@Controller('video')
export class VideoController {
  constructor(private readonly video: VideoService) {}

  /** Preview of the original, procedurally synthesised music beds. */
  @Public()
  @Get('music/:track')
  async music(@Param('track') track: string, @Res() res: Response) {
    if (!MUSIC_TRACK_KEYS.includes(track as MusicTrack) || track === 'none') throw notFound('That track');
    const file = await musicFile(track as MusicTrack);
    res.sendFile(file!, { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'public, max-age=86400' } });
  }

  @RateLimit({ key: 'video-create', limit: 10, windowSec: 600 })
  @Post('projects')
  create(@CurrentUser() user: AuthUser, @Body(zod(createVideoProjectSchema)) body: CreateVideoProjectInput, @Headers('idempotency-key') key?: string) {
    return this.video.create(user.id, body, idemKey(key));
  }

  @Get('projects/:id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.video.dto(user.id, id);
  }

  @Patch('projects/:id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(updateVideoProjectSchema)) body: z.infer<typeof updateVideoProjectSchema>) {
    return this.video.updateProject(user.id, id, body);
  }

  @Get('projects/:id/estimate')
  estimate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.video.estimate(user.id, id);
  }

  @Patch('projects/:id/scenes/:sceneId')
  updateScene(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @Body(zod(updateSceneSchema)) body: UpdateSceneInput) {
    return this.video.updateScene(user.id, id, sceneId, body);
  }

  @Post('projects/:id/scenes/reorder')
  reorder(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(reorderScenesSchema)) body: { sceneIds: string[] }) {
    return this.video.reorder(user.id, id, body.sceneIds);
  }

  /** Adds an animated scene after a scene, or at the end: a pitch moment (three cartoon scenes) or a fan scene (one). */
  @Post('projects/:id/moments')
  addMoment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(addMomentSchema)) body: z.infer<typeof addMomentSchema>) {
    return this.video.addMoment(user.id, id, body.moment, body.afterSceneId);
  }

  /** Turns a scene into the animation that shows it (or the one named): drawn here, free. */
  @Post('projects/:id/scenes/:sceneId/animate')
  animate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @Body(zod(animateSceneSchema)) body: z.infer<typeof animateSceneSchema>) {
    return this.video.animateScene(user.id, id, sceneId, body);
  }

  @Post('projects/:id/scenes')
  addScene(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(addSceneSchema)) body: { afterSceneId: string | null }) {
    return this.video.addScene(user.id, id, body.afterSceneId);
  }

  @Post('projects/:id/scenes/:sceneId/duplicate')
  duplicate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string) {
    return this.video.duplicateScene(user.id, id, sceneId);
  }

  @Delete('projects/:id/scenes/:sceneId')
  deleteScene(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string) {
    return this.video.deleteScene(user.id, id, sceneId);
  }

  @RateLimit({ key: 'video-storyboard', limit: 10, windowSec: 600 })
  @Post('projects/:id/storyboard')
  storyboard(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.video.regenerateStoryboard(user.id, id, idemKey(key));
  }

  @RateLimit({ key: 'video-assets', limit: 20, windowSec: 600 })
  @Post('projects/:id/assets')
  assets(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.video.generateAssets(user.id, id, idemKey(key));
  }

  @RateLimit({ key: 'video-regen', limit: 40, windowSec: 600 })
  @Post('projects/:id/scenes/:sceneId/regenerate')
  regenerate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @Body(zod(regenSchema)) body: z.infer<typeof regenSchema>, @Headers('idempotency-key') key?: string) {
    return this.video.regenerateScene(user.id, id, sceneId, body.what, idemKey(key));
  }

  @RateLimit({ key: 'video-render', limit: 10, windowSec: 600 })
  @Post('projects/:id/render')
  render(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.video.render(user.id, id, idemKey(key));
  }

  @Get('projects/:id/renders')
  renders(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.video.renders(user.id, id);
  }
}
