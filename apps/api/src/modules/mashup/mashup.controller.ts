import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Req } from '@nestjs/common';
import {
  type AskCopilotInput,
  askCopilotSchema,
  type AttachFileInput,
  addYoutubeSchema,
  type CopySourceInput,
  copySourceSchema,
  attachFileSchema,
  type CreateMashupInput,
  createMashupSchema,
  type SaveFormatInput,
  saveFormatSchema,
  type SaveTimelineInput,
  saveTimelineSchema,
  type StartUploadInput,
  startUploadSchema,
  type UpdateMashupInput,
  updateMashupSchema,
  type UpdateMomentInput,
  UPLOAD_PART_BYTES,
  updateMomentSchema,
  updateSourceSchema,
} from '@sceneai/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { AppError, badRequest } from '../../common/errors';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { idemKey } from '../studio/studio.controller';
import { CopilotService } from './copilot.service';
import { FormatsService } from './formats.service';
import { MashupsService } from './mashups.service';
import { SourcesService } from './sources.service';

const speakSchema = z.object({ clipIds: z.array(z.string().max(64)).min(1).max(30).optional() }).strict();
const orderSchema = z.object({ sourceIds: z.array(z.string().max(64)).max(20) });

/** The bytes of one part. Read here, once we know who is sending them, and never more than a part holds. */
async function partBody(req: Request): Promise<Buffer> {
  if (!req.is('application/octet-stream')) throw badRequest('Send the part itself, as application/octet-stream.');
  const tooBig = () => new AppError(413, 'part_too_big', 'That part is too big.');
  if (Number(req.headers['content-length'] ?? 0) > UPLOAD_PART_BYTES) throw tooBig();
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > UPLOAD_PART_BYTES) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Smart clip mashups. Accounts only: people's own footage isn't kept for passers-by. */
@Controller('mashups')
export class MashupController {
  constructor(
    private readonly mashups: MashupsService,
    private readonly sources: SourcesService,
    private readonly assistant: CopilotService,
  ) {}

  @RateLimit({ key: 'mashup-create', limit: 20, windowSec: 3600 })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(createMashupSchema)) body: CreateMashupInput) {
    return this.mashups.create(user.id, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.mashups.dto(user.id, id);
  }

  @RateLimit({ key: 'mashup-edit', limit: 240, windowSec: 600 })
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(updateMashupSchema)) body: UpdateMashupInput) {
    return this.mashups.update(user.id, id, body);
  }

  /* ------------------------------------------------------- its videos */

  @RateLimit({ key: 'youtube-lookup', limit: 30, windowSec: 600 })
  @Post(':id/sources/youtube')
  async youtube(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(addYoutubeSchema)) body: { url: string }) {
    await this.mashups.owned(user.id, id);
    await this.sources.addYoutube(user.id, id, body.url);
    return this.mashups.dto(user.id, id);
  }

  /** A video from another of the creator's mashups, as it is there. */
  @RateLimit({ key: 'video-upload', limit: 40, windowSec: 3600 })
  @Post(':id/sources/copy')
  async copy(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(copySourceSchema)) body: CopySourceInput) {
    await this.mashups.owned(user.id, id);
    await this.sources.copy(user.id, id, body.sourceId);
    return this.mashups.dto(user.id, id);
  }

  /** Says a file is coming, and answers with where its parts go. */
  @RateLimit({ key: 'video-upload', limit: 40, windowSec: 3600 })
  @Post(':id/sources')
  async start(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(startUploadSchema)) body: StartUploadInput) {
    await this.mashups.owned(user.id, id);
    const sourceId = await this.sources.startUpload(user.id, id, body);
    return { sourceId, mashup: await this.mashups.dto(user.id, id) };
  }

  @RateLimit({ key: 'video-upload', limit: 40, windowSec: 3600 })
  @Post(':id/sources/:sid/file')
  async attach(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sid') sid: string, @Body(zod(attachFileSchema)) body: AttachFileInput) {
    await this.mashups.owned(user.id, id);
    await this.sources.attachFile(user.id, id, sid, body);
    return { sourceId: sid, mashup: await this.mashups.dto(user.id, id) };
  }

  @RateLimit({ key: 'video-upload-part', limit: 1500, windowSec: 3600 })
  @Put(':id/sources/:sid/parts/:n')
  async part(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sid') sid: string, @Param('n', ParseIntPipe) n: number, @Req() req: Request) {
    await this.mashups.owned(user.id, id);
    return this.sources.putPart(id, sid, n, await partBody(req));
  }

  @HttpCode(200)
  @Post(':id/sources/:sid/complete')
  async complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sid') sid: string) {
    await this.mashups.owned(user.id, id);
    await this.sources.complete(user.id, id, sid);
    return this.mashups.dto(user.id, id);
  }

  @HttpCode(200)
  @RateLimit({ key: 'video-upload', limit: 40, windowSec: 3600 })
  @Post(':id/sources/:sid/retry')
  async retry(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sid') sid: string) {
    await this.mashups.owned(user.id, id);
    await this.sources.retry(user.id, id, sid);
    return this.mashups.dto(user.id, id);
  }

  @Patch(':id/sources/:sid')
  async updateSource(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sid') sid: string, @Body(zod(updateSourceSchema)) body: z.infer<typeof updateSourceSchema>) {
    await this.mashups.owned(user.id, id);
    await this.sources.update(id, sid, body);
    return this.mashups.dto(user.id, id);
  }

  @Put(':id/sources/order')
  async order(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(orderSchema)) body: { sourceIds: string[] }) {
    await this.mashups.owned(user.id, id);
    await this.sources.reorder(id, body.sourceIds);
    return this.mashups.dto(user.id, id);
  }

  @Delete(':id/sources/:sid')
  async removeSource(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('sid') sid: string) {
    await this.mashups.owned(user.id, id);
    await this.sources.remove(user.id, id, sid);
    return this.mashups.dto(user.id, id);
  }

  @RateLimit({ key: 'mashup-edit', limit: 240, windowSec: 600 })
  @Patch(':id/moments/:mid')
  moment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('mid') mid: string, @Body(zod(updateMomentSchema)) body: UpdateMomentInput) {
    return this.mashups.updateMoment(user.id, id, mid, body);
  }

  /* ----------------------------------------- plan, timeline and render */

  @RateLimit({ key: 'mashup-plan', limit: 40, windowSec: 600 })
  @Post(':id/plan')
  plan(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.mashups.plan(user.id, id, idemKey(key));
  }

  /** Asks the copilot for a change, in words or with one of its buttons. */
  @HttpCode(200)
  @RateLimit({ key: 'mashup-copilot', limit: 60, windowSec: 600 })
  @Post(':id/copilot')
  ask(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(askCopilotSchema)) body: AskCopilotInput, @Headers('idempotency-key') key?: string) {
    return this.assistant.ask(user.id, id, body, idemKey(key));
  }

  /** Takes the copilot's last change back. */
  @HttpCode(200)
  @RateLimit({ key: 'mashup-copilot', limit: 60, windowSec: 600 })
  @Post(':id/copilot/:messageId/undo')
  undo(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('messageId') messageId: string) {
    return this.assistant.undo(user.id, id, messageId);
  }

  @RateLimit({ key: 'mashup-timeline', limit: 400, windowSec: 600 })
  @Put(':id/timeline')
  timeline(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(saveTimelineSchema)) body: SaveTimelineInput) {
    return this.mashups.saveTimeline(user.id, id, body);
  }

  /** Has the commentators' lines spoken: all that aren't yet, or only those of the clips named. */
  @RateLimit({ key: 'mashup-voices', limit: 60, windowSec: 600 })
  @Post(':id/voices')
  speak(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(speakSchema)) body: z.infer<typeof speakSchema>, @Headers('idempotency-key') key?: string) {
    return this.mashups.speak(user.id, id, idemKey(key), body.clipIds);
  }

  @RateLimit({ key: 'video-render', limit: 10, windowSec: 600 })
  @Post(':id/render')
  render(@CurrentUser() user: AuthUser, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.mashups.render(user.id, id, idemKey(key));
  }
}

/** A creator's own comedy formats. */
@Controller('mashup-formats')
export class MashupFormatsController {
  constructor(private readonly formats: FormatsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.formats.list(user.id);
  }

  @RateLimit({ key: 'mashup-formats', limit: 60, windowSec: 600 })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(saveFormatSchema)) body: SaveFormatInput) {
    return this.formats.create(user.id, body);
  }

  @RateLimit({ key: 'mashup-formats', limit: 60, windowSec: 600 })
  @Put(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(saveFormatSchema)) body: SaveFormatInput) {
    return this.formats.update(user.id, id, body);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.formats.remove(user.id, id);
  }
}
