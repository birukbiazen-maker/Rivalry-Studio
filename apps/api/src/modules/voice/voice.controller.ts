import { Body, Controller, Delete, Get, Post, Query, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { RateLimit } from '../../common/rate-limit';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { VoiceProfilesService } from './voice-profiles.service';

const lang = (v: unknown) => (v === 'am' ? 'am' : 'en');

/** The signed-in creator's own saved voice. There is no route to anyone else's. */
@Controller('me/voice')
export class VoiceController {
  constructor(private readonly voices: VoiceProfilesService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.voices.dto(user.id);
  }

  /** Multipart: `consent` and `sample` recordings, `speakerName`, `language` (en, am) and `ownVoice=true`. */
  @RateLimit({ key: 'my-voice', limit: 10, windowSec: 86400 })
  @Post()
  @UseInterceptors(FileFieldsInterceptor([{ name: 'consent', maxCount: 1 }, { name: 'sample', maxCount: 1 }], { limits: { fileSize: 20 * 1024 * 1024, files: 2, fields: 6 } }))
  create(@CurrentUser() user: AuthUser, @UploadedFiles() files: { consent?: Express.Multer.File[]; sample?: Express.Multer.File[] } | undefined, @Body() body: { speakerName?: string; language?: string; ownVoice?: string }) {
    return this.voices.create(user.id, { speakerName: String(body?.speakerName ?? ''), language: lang(body?.language), agreed: body?.ownVoice === 'true', consent: files?.consent?.[0]?.buffer, sample: files?.sample?.[0]?.buffer });
  }

  @Delete()
  remove(@CurrentUser() user: AuthUser) {
    return this.voices.remove(user.id);
  }

  @RateLimit({ key: 'my-voice-test', limit: 30, windowSec: 3600 })
  @Get('test')
  async test(@CurrentUser() user: AuthUser, @Query('language') language: string, @Res() res: Response) {
    const audio = await this.voices.test(user.id, lang(language));
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(audio);
  }
}
