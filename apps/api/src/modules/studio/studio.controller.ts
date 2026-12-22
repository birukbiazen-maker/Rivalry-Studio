import { Body, Controller, Delete, Get, Headers, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  generateIdeasSchema,
  type GenerateIdeasInput,
  generateImageSchema,
  type GenerateImageInput,
  memeSpecSchema,
  type MemeSpec,
  saveTextProjectSchema,
  type SaveTextProjectInput,
} from '@rivalry/shared';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { badRequest } from '../../common/errors';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { StudioService } from './studio.service';

export function idemKey(header: string | undefined): string {
  if (!header) return randomUUID();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(header)) throw badRequest('Invalid Idempotency-Key header.');
  return header;
}

@Controller('studio')
export class StudioController {
  constructor(private readonly studio: StudioService) {}

  @RateLimit({ key: 'ideas', limit: 20, windowSec: 60 })
  @Post('ideas')
  ideas(@CurrentUser() user: AuthUser, @Body(zod(generateIdeasSchema)) body: GenerateIdeasInput, @Headers('idempotency-key') key?: string) {
    return this.studio.generateIdeas(user.id, body, idemKey(key));
  }

  @RateLimit({ key: 'images', limit: 20, windowSec: 300 })
  @Post('images')
  image(@CurrentUser() user: AuthUser, @Body(zod(generateImageSchema)) body: GenerateImageInput, @Headers('idempotency-key') key?: string) {
    return this.studio.requestImage(user.id, body, idemKey(key));
  }

  @Get('images/:id')
  imageJob(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studio.imageJob(user.id, id);
  }

  /** Server-side render of an unsaved meme (exact export preview). */
  @RateLimit({ key: 'meme-render', limit: 60, windowSec: 60 })
  @Post('memes/render')
  async renderMeme(@CurrentUser() user: AuthUser, @Body(zod(memeSpecSchema)) spec: MemeSpec, @Res() res: Response) {
    const { png } = await this.studio.renderMemePng(user.id, spec);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', 'attachment; filename="chewie-ai-meme.png"');
    res.send(png);
  }

  @Get('projects')
  list(@CurrentUser() user: AuthUser, @Query('kind') kind?: string, @Query('cursor') cursor?: string) {
    return this.studio.list(user.id, kind, cursor);
  }

  @Post('projects')
  create(@CurrentUser() user: AuthUser, @Body(zod(saveTextProjectSchema)) body: SaveTextProjectInput) {
    return this.studio.saveProject(user.id, body);
  }

  @Get('projects/:id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studio.get(user.id, id);
  }

  @Put('projects/:id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(saveTextProjectSchema)) body: SaveTextProjectInput) {
    return this.studio.saveProject(user.id, body, id);
  }

  @Delete('projects/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.studio.remove(user.id, id);
  }

  @Get('projects/:id/export')
  async export(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const file = await this.studio.exportProject(user.id, id);
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  }
}
