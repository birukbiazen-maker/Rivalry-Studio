import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { type LinkPostInput, linkPostSchema, type MakeCoverInput, makeCoverSchema, PLATFORMS, type RecordExportInput, recordExportSchema, type SavePostInput, savePostSchema } from '@sceneai/shared';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { idemKey } from '../studio/studio.controller';
import { DashboardService } from './dashboard.service';
import { ExportsService } from './exports.service';
import { PostingService } from './posting.service';

const unlinkSchema = z.object({ renderId: z.string().max(64), to: z.enum(PLATFORMS) }).strict();
const pageSchema = z.object({ cursor: z.string().max(64).optional() });

/** A finished video on its way to other platforms. Accounts only: a guest has nothing to take along yet. */
@Controller('posting')
export class PostingController {
  constructor(
    private readonly posting: PostingService,
    private readonly exports: ExportsService,
    private readonly dashboard: DashboardService,
  ) {}

  @RateLimit({ key: 'dashboard', limit: 60, windowSec: 600 })
  @Get('dashboard')
  overview(@CurrentUser() user: AuthUser) {
    return this.dashboard.dto(user.id);
  }

  @RateLimit({ key: 'dashboard', limit: 60, windowSec: 600 })
  @Get('history')
  history(@CurrentUser() user: AuthUser, @Query(zod(pageSchema)) { cursor }: z.infer<typeof pageSchema>) {
    return this.exports.history(user.id, cursor);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.posting.dto(user.id, id);
  }

  @RateLimit({ key: 'posting-write', limit: 30, windowSec: 600 })
  @HttpCode(200)
  @Post(':id/write')
  write(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key: string | undefined) {
    return this.posting.write(user.id, id, idemKey(key));
  }

  @RateLimit({ key: 'posting-save', limit: 120, windowSec: 600 })
  @Put(':id')
  save(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(savePostSchema)) body: SavePostInput) {
    return this.posting.save(user.id, id, body);
  }

  @RateLimit({ key: 'posting-cover', limit: 30, windowSec: 600 })
  @HttpCode(200)
  @Post(':id/cover')
  cover(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(makeCoverSchema)) body: MakeCoverInput) {
    return this.posting.makeCover(user.id, id, body);
  }

  @Delete(':id/cover')
  removeCover(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.posting.removeCover(user.id, id);
  }

  @RateLimit({ key: 'posting-export', limit: 120, windowSec: 600 })
  @HttpCode(200)
  @Post(':id/exports')
  record(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(recordExportSchema)) body: RecordExportInput) {
    return this.exports.record(user.id, id, body);
  }

  @RateLimit({ key: 'posting-link', limit: 60, windowSec: 600 })
  @Put(':id/link')
  link(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(linkPostSchema)) body: LinkPostInput) {
    return this.exports.link(user.id, id, body);
  }

  @HttpCode(200)
  @Post(':id/unlink')
  unlink(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(unlinkSchema)) body: z.infer<typeof unlinkSchema>) {
    return this.exports.unlink(user.id, id, body);
  }
}
