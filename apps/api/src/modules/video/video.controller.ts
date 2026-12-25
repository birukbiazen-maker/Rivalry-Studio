import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  addMomentSchema,
  animateSceneSchema,
  addSceneSchema,
  createVideoProjectSchema,
  type CreateVideoProjectInput,
  rateScriptSchema,
  type RateScriptInput,
  reorderScenesSchema,
  shootoutVideoSchema,
  type ShootoutVideoInput,
  updateSceneSchema,
  type UpdateSceneInput,
  updateVideoProjectSchema,
} from '@sceneai/shared';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { AllowGuest, type AuthUser, CurrentUser, Public } from '../auth/auth.decorators';
import { GuestsService } from '../auth/guests.service';
import { musicFile } from '../render/music';
import { MUSIC_TRACK_KEYS, type MusicTrack } from '@sceneai/shared';
import { notFound } from '../../common/errors';
import { idemKey } from '../studio/studio.controller';
import { VideoService } from './video.service';

const regenSchema = z.object({ what: z.enum(['image', 'voice', 'clip']) });

/** Open to guests, whose one video this is; publishing and downloading it are not (community, studio). */
@AllowGuest()
@Controller('video')
export class VideoController {
  constructor(
    private readonly video: VideoService,
    private readonly guests: GuestsService,
  ) {}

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

  /** The video of a finished shootout, for one of its two. */
  @AllowGuest(false)
  @RateLimit({ key: 'video-create', limit: 10, windowSec: 600 })
  @Post('shootouts/:token')
  fromShootout(@CurrentUser() user: AuthUser, @Param('token') token: string, @Body(zod(shootoutVideoSchema)) body: ShootoutVideoInput) {
    return this.video.fromShootout(user.id, token, body);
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

  /** Adds an animated scene after a scene, or at the end: a pitch moment (three cartoon scenes) a fan scene (one), a conversation between two fans (`talk`) or a crowd's chant (`chant`). */
  @Post('projects/:id/moments')
  addMoment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(addMomentSchema)) body: z.infer<typeof addMomentSchema>) {
    return this.video.addMoment(user.id, id, body.moment, body.afterSceneId, body.talk, body.chant);
  }

  /** Turns a scene into the animation that shows it (or the one named): drawn here, free. */
  @Post('projects/:id/scenes/:sceneId/animate')
  animate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @Body(zod(animateSceneSchema)) body: z.infer<typeof animateSceneSchema>) {
    return this.video.animateScene(user.id, id, sceneId, body);
  }

  /**
   * The fan's own voice-over for a scene (multipart: `file`, and `ownVoice=true` confirming
   * it is their own voice): a browser recording (WebM, MP4) or MP3, M4A, WAV or OGG, up to 20 s.
   */
  @RateLimit({ key: 'own-voice', limit: 60, windowSec: 3600 })
  @Post('projects/:id/scenes/:sceneId/voice')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4 } }))
  async ownVoice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: { ownVoice?: string }) {
    await this.guests.assertUpload(user);
    return this.video.setOwnVoice(user.id, id, sceneId, file?.buffer, body?.ownVoice === 'true');
  }

  @Delete('projects/:id/scenes/:sceneId/voice')
  removeVoice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string) {
    return this.video.removeVoice(user.id, id, sceneId);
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

  /** The fan's verdict on a script the AI wrote for this video. */
  @RateLimit({ key: 'script-rating', limit: 60, windowSec: 600 })
  @Put('projects/:id/scripts/:jobId/rating')
  rateScript(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('jobId') jobId: string, @Body(zod(rateScriptSchema)) body: RateScriptInput) {
    return this.video.rateScript(user.id, id, jobId, body);
  }

  @Delete('projects/:id/scripts/:jobId/rating')
  unrateScript(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('jobId') jobId: string) {
    return this.video.rateScript(user.id, id, jobId, null);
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
