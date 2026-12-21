import { Body, Controller, Delete, Get, Headers, Param, Patch, Post } from '@nestjs/common';
import {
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
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { idemKey } from '../studio/studio.controller';
import { VideoService } from './video.service';

const regenSchema = z.object({ what: z.enum(['image', 'voice']) });

@Controller('video/projects')
export class VideoController {
  constructor(private readonly video: VideoService) {}

  @RateLimit({ key: 'video-create', limit: 10, windowSec: 600 })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(createVideoProjectSchema)) body: CreateVideoProjectInput, @Headers('idempotency-key') key?: string) {
    return this.video.create(user.id, body, idemKey(key));
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.video.dto(user.id, id);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(updateVideoProjectSchema)) body: z.infer<typeof updateVideoProjectSchema>) {
    return this.video.updateProject(user.id, id, body);
  }

  @Get(':id/estimate')
  estimate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.video.estimate(user.id, id);
  }

  @Patch(':id/scenes/:sceneId')
  updateScene(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @Body(zod(updateSceneSchema)) body: UpdateSceneInput) {
    return this.video.updateScene(user.id, id, sceneId, body);
  }

  @Post(':id/scenes/reorder')
  reorder(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(reorderScenesSchema)) body: { sceneIds: string[] }) {
    return this.video.reorder(user.id, id, body.sceneIds);
  }

  @Post(':id/scenes')
  addScene(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(addSceneSchema)) body: { afterSceneId: string | null }) {
    return this.video.addScene(user.id, id, body.afterSceneId);
  }

  @Post(':id/scenes/:sceneId/duplicate')
  duplicate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string) {
    return this.video.duplicateScene(user.id, id, sceneId);
  }

  @Delete(':id/scenes/:sceneId')
  deleteScene(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string) {
    return this.video.deleteScene(user.id, id, sceneId);
  }

  @RateLimit({ key: 'video-assets', limit: 20, windowSec: 600 })
  @Post(':id/assets')
  assets(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.video.generateAssets(user.id, id, idemKey(key));
  }

  @RateLimit({ key: 'video-regen', limit: 40, windowSec: 600 })
  @Post(':id/scenes/:sceneId/regenerate')
  regenerate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sceneId') sceneId: string, @Body(zod(regenSchema)) body: z.infer<typeof regenSchema>, @Headers('idempotency-key') key?: string) {
    return this.video.regenerateScene(user.id, id, sceneId, body.what, idemKey(key));
  }

  @RateLimit({ key: 'video-render', limit: 10, windowSec: 600 })
  @Post(':id/render')
  render(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.video.render(user.id, id, idemKey(key));
  }

  @Get(':id/renders')
  renders(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.video.renders(user.id, id);
  }
}
