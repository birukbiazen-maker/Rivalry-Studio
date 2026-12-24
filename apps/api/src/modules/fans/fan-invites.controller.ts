import { Controller, Delete, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RateLimit } from '../../common/rate-limit';
import { type AuthUser, CurrentUser, OptionalUser, Public } from '../auth/auth.decorators';
import { FanInvitesService } from './fan-invites.service';

@Controller()
export class FanInvitesController {
  constructor(private readonly invites: FanInvitesService) {}

  /** The video's invitation link for a friend's fan, made if there is none. */
  @RateLimit({ key: 'fan-invite', limit: 40, windowSec: 3600 })
  @HttpCode(200)
  @Post('video/projects/:id/friend')
  invite(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.invites.invite(user.id, id);
  }

  @Delete('video/projects/:id/friend')
  withdraw(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.invites.withdraw(user.id, id);
  }

  @Get('me/fan/parts')
  parts(@CurrentUser() user: AuthUser) {
    return this.invites.partsOf(user.id);
  }

  @Public()
  @RateLimit({ key: 'fan-invite-view', limit: 120, windowSec: 60, by: 'ip' })
  @Get('fan-invites/:token')
  view(@OptionalUser() user: AuthUser | null, @Param('token') token: string) {
    return this.invites.view(token, user?.id ?? null);
  }

  @RateLimit({ key: 'fan-invite-answer', limit: 40, windowSec: 3600 })
  @HttpCode(200)
  @Post('fan-invites/:token/accept')
  accept(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    return this.invites.accept(user.id, token);
  }

  @HttpCode(200)
  @Post('fan-invites/:token/leave')
  leave(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    return this.invites.leave(user.id, token);
  }

  /** What a link to the invitation shows in other apps; read by its page for the meta tags. */
  @Public()
  @RateLimit({ key: 'fan-invite-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get('fan-invites/:token/preview')
  preview(@Param('token') token: string) {
    return this.invites.preview(token);
  }

  @Public()
  @RateLimit({ key: 'fan-invite-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get('fan-invites/:token/preview.jpg')
  async previewImage(@Param('token') token: string, @Res() res: Response) {
    const jpeg = await this.invites.previewImage(token);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(jpeg);
  }
}
