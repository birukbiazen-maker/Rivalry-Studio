import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { TELEGRAM_CONFIRMS, type TelegramConfirm, telegramSignUpSchema, telegramStartSchema } from '@sceneai/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { TelegramService } from '../telegram/telegram.service';
import { base, clearNewcomer, newcomerCookie, refreshCookie, requestMeta, setAuthCookies, setNewcomer } from './auth.controller';
import { type AuthUser, CurrentUser, OptionalUser, Public } from './auth.decorators';
import { TelegramAuthService, TRIP_SEC } from './telegram-auth.service';

/** Ties a trip to Telegram to the browser that began it. */
const TRIP_COOKIE = 'rv_tg';
const tripCookie = { ...base, path: '/api/auth/telegram' };

@Controller('auth/telegram')
export class TelegramAuthController {
  constructor(
    private readonly auth: TelegramAuthService,
    private readonly telegram: TelegramService,
  ) {}

  private leave(res: Response, trip: { state: string; url: string }) {
    res.cookie(TRIP_COOKIE, trip.state, { ...tripCookie, maxAge: TRIP_SEC * 1000 });
    return { url: trip.url };
  }

  @Public()
  @Get('config')
  config(@OptionalUser() user: AuthUser | null) {
    return this.telegram.config(!!user);
  }

  /** "Continue with Telegram": signs in, or begins a new account. Answers with the address to go to. */
  @Public()
  @RateLimit({ key: 'telegram-start', limit: 30, windowSec: 300, by: 'ip' })
  @HttpCode(200)
  @Post('start')
  async start(@Body(zod(telegramStartSchema)) body: { next?: string }, @Res({ passthrough: true }) res: Response) {
    return this.leave(res, await this.auth.startLogin(body.next));
  }

  /** Connects Telegram to the account signed in here. */
  @HttpCode(200)
  @Post('connect')
  async connect(@CurrentUser() user: AuthUser, @Body(zod(z.object({ password: z.string().min(1).max(128) }))) body: { password: string }, @Res({ passthrough: true }) res: Response) {
    return this.leave(res, await this.auth.startConnect(user.id, user.sessionId, body.password));
  }

  /** What others confirm with a password, for someone who has none. */
  @RateLimit({ key: 'telegram-confirm', limit: 20, windowSec: 3600 })
  @HttpCode(200)
  @Post('confirm')
  async confirm(@CurrentUser() user: AuthUser, @Body(zod(z.object({ for: z.enum(TELEGRAM_CONFIRMS) }))) body: { for: TelegramConfirm }, @Res({ passthrough: true }) res: Response) {
    return this.leave(res, await this.auth.startConfirm(user.id, body.for));
  }

  /** Telegram sends the browser back here. Always ends on a page of the site. */
  @Public()
  @Get('callback')
  async callback(@Query('code') code: unknown, @Query('state') state: unknown, @Req() req: Request, @Res() res: Response) {
    const text = (v: unknown) => (typeof v === 'string' && v.length <= 4000 ? v : undefined);
    const result = await this.auth.finish({ code: text(code), state: text(state) }, req.cookies?.[TRIP_COOKIE] as string | undefined, requestMeta(req), refreshCookie(req));
    res.clearCookie(TRIP_COOKIE, tripCookie);
    if (result.tokens) setAuthCookies(res, result.tokens);
    if (result.newcomer) setNewcomer(res, result.newcomer);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, `${env.APP_URL}${result.to}`);
  }

  @Public()
  @Get('newcomer')
  newcomer(@Req() req: Request) {
    return this.auth.newcomer(newcomerCookie(req));
  }

  /** The newcomer chose their name: makes the account and signs them in. */
  @Public()
  @RateLimit({ key: 'telegram-sign-up', limit: 20, windowSec: 300, by: 'ip' })
  @HttpCode(201)
  @Post('sign-up')
  async signUp(@Body(zod(telegramSignUpSchema)) body: ReturnType<typeof telegramSignUpSchema.parse>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { next, ...tokens } = await this.auth.signUp(newcomerCookie(req), body, requestMeta(req), refreshCookie(req));
    setAuthCookies(res, tokens);
    clearNewcomer(res);
    return { ok: true as const, next };
  }

  @RateLimit({ key: 'telegram-messages', limit: 20, windowSec: 3600 })
  @HttpCode(200)
  @Post('messages')
  messages(@CurrentUser() user: AuthUser, @Body(zod(z.object({ on: z.boolean() }))) body: { on: boolean }) {
    return this.telegram.setMessages(user.id, body.on);
  }

  @HttpCode(200)
  @Post('disconnect')
  disconnect(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.auth.disconnect(user.id, requestMeta(req));
  }
}
