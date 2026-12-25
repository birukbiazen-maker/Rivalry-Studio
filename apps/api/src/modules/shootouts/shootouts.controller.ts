import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { createShootoutSchema, type CreateShootoutInput, joinShootoutSchema, type JoinShootoutInput, type SealedPicks, sealedPicksSchema, SHOOTOUT_KICKS, type ShootoutKickInput, shootoutKickSchema } from '@sceneai/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { base } from '../auth/auth.controller';
import { type AuthUser, CurrentUser, OptionalUser, Public } from '../auth/auth.decorators';
import { type Asker, ShootoutsService } from './shootouts.service';

/** What lets a visitor without an account go on with the shootout they took up: sent to that shootout's own routes only. */
const KEY_COOKIE = 'rv_so';
const KEY_DAYS = 90;
const seenSchema = z.object({ n: z.number().int().min(0).max(SHOOTOUT_KICKS * 4) });
const keyOf = (req: Request) => (req.cookies?.[KEY_COOKIE] as string | undefined) ?? null;
const asker = (user: AuthUser | null, req: Request): Asker => ({ userId: user?.id ?? null, key: keyOf(req) });

@Controller('shootouts')
export class ShootoutsController {
  constructor(private readonly shootouts: ShootoutsService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser) {
    return this.shootouts.mine(user.id);
  }

  @RateLimit({ key: 'shootout-create', limit: 30, windowSec: 3600 })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(createShootoutSchema)) body: CreateShootoutInput) {
    return this.shootouts.create(user.id, body);
  }

  // The token is the key: whoever has the link may see it and take it up, once.
  @Public()
  @RateLimit({ key: 'shootout-view', limit: 120, windowSec: 60, by: 'ip' })
  @Get(':token')
  view(@OptionalUser() user: AuthUser | null, @Param('token') token: string, @Req() req: Request) {
    return this.shootouts.view(token, asker(user, req));
  }

  @Public()
  @RateLimit({ key: 'shootout-join', limit: 60, windowSec: 3600, by: 'ip' })
  @HttpCode(200)
  @Post(':token/join')
  async join(@OptionalUser() user: AuthUser | null, @Param('token') token: string, @Body(zod(joinShootoutSchema)) body: JoinShootoutInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { shootout, key } = await this.shootouts.join(token, asker(user, req), body);
    const cookie = { ...base, path: `/api/shootouts/${token}` };
    if (key) res.cookie(KEY_COOKIE, key, { ...cookie, maxAge: KEY_DAYS * 86_400_000 });
    else if (user && keyOf(req) && !shootout.claimable) res.clearCookie(KEY_COOKIE, cookie);
    return shootout;
  }

  @Public()
  @RateLimit({ key: 'shootout-play', limit: 240, windowSec: 600 })
  @HttpCode(200)
  @Post(':token/kicks')
  kick(@OptionalUser() user: AuthUser | null, @Param('token') token: string, @Body(zod(shootoutKickSchema)) body: ShootoutKickInput, @Req() req: Request) {
    return this.shootouts.kick(token, asker(user, req), body);
  }

  @Public()
  @RateLimit({ key: 'shootout-play', limit: 240, windowSec: 600 })
  @HttpCode(200)
  @Post(':token/seal')
  seal(@OptionalUser() user: AuthUser | null, @Param('token') token: string, @Body(zod(sealedPicksSchema)) body: SealedPicks, @Req() req: Request) {
    return this.shootouts.seal(token, asker(user, req), body);
  }

  @Public()
  @RateLimit({ key: 'shootout-play', limit: 240, windowSec: 600 })
  @HttpCode(200)
  @Post(':token/seen')
  seen(@OptionalUser() user: AuthUser | null, @Param('token') token: string, @Body(zod(seenSchema)) body: { n: number }, @Req() req: Request) {
    return this.shootouts.seen(token, asker(user, req), body.n);
  }

  @Public()
  @RateLimit({ key: 'shootout-play', limit: 240, windowSec: 600 })
  @Delete(':token')
  callOff(@OptionalUser() user: AuthUser | null, @Param('token') token: string, @Req() req: Request) {
    return this.shootouts.callOff(token, asker(user, req));
  }

  /** What the link shows in other apps; read by its page for the meta tags. */
  @Public()
  @RateLimit({ key: 'shootout-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get(':token/preview')
  preview(@Param('token') token: string) {
    return this.shootouts.preview(token);
  }

  @Public()
  @RateLimit({ key: 'shootout-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get(':token/preview.jpg')
  async previewImage(@Param('token') token: string, @Res() res: Response) {
    const jpeg = await this.shootouts.previewImage(token);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(jpeg);
  }
}
