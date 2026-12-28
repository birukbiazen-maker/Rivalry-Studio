import { Controller, Get, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { RateLimit } from '../../common/rate-limit';
import { AllowGuest, type AuthUser, CurrentUser, Public } from '../auth/auth.decorators';
import { GuestsService } from '../auth/guests.service';
import { MediaService } from './media.service';
import { LocalStorage, verifyMediaSignature } from './storage';

const MAX_UPLOAD = 8 * 1024 * 1024;

@Controller('media')
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly prisma: PrismaService,
    private readonly guests: GuestsService,
  ) {}

  @AllowGuest()
  @RateLimit({ key: 'upload', limit: 30, windowSec: 3600 })
  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1, fields: 4 } }))
  async upload(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined, @Query('purpose') purpose: string) {
    if (!file) throw badRequest('Choose an image to upload (max 8 MB).');
    await this.guests.assertUpload(user);
    const asset =
      purpose === 'avatar'
        ? await this.media.ingestImageUpload(user.id, file.buffer, { maxEdge: 512, square: true })
        : purpose === 'banner'
          ? await this.media.ingestBannerUpload(user.id, file.buffer)
          : await this.media.ingestImageUpload(user.id, file.buffer, { maxEdge: 2048 });
    return this.media.ref(asset);
  }

  /** Serves local-driver media behind an HMAC signature. S3 deployments use presigned URLs instead. */
  @Public()
  @Get(':id')
  async serve(@Param('id') id: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    if (this.media.storage.name !== 'local') throw notFound('Media');
    if (!sig || !verifyMediaSignature(id, Number(exp), sig)) throw notFound('Media');
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset || asset.deletedAt) throw notFound('Media');
    const storage = this.media.storage as LocalStorage;
    // sendFile handles Range requests, which video seeking relies on.
    res.sendFile(storage.file(asset.storageKey), {
      headers: {
        'Content-Type': asset.mime,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="sceneai-${asset.id}.${asset.mime.split('/')[1]}"`,
      },
    });
  }
}
