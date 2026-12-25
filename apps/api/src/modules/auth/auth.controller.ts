import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { changePasswordSchema, emailChangeSchema, loginSchema, passwordSchema, registerSchema } from '@sceneai/shared';
import { z } from 'zod';
import type { CookieOptions, Request, Response } from 'express';
import { env } from '../../config/env';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, Public } from './auth.decorators';
import { AuthService, type IssuedTokens, type SessionMeta } from './auth.service';
import { ACCESS_COOKIE, ACCESS_TTL_SEC, REFRESH_COOKIE, REFRESH_TTL_SEC, SESSION_HINT_COOKIE } from './tokens';
import { NEWCOMER_SEC, TelegramAuthService } from './telegram-auth.service';
import { requestLanguage } from '../mail/auth-emails';

export const base: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE };

export function setAuthCookies(res: Response, tokens: IssuedTokens) {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...base, path: '/', maxAge: ACCESS_TTL_SEC * 1000 });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...base, path: '/api/auth', maxAge: REFRESH_TTL_SEC * 1000 });
  res.cookie(SESSION_HINT_COOKIE, '1', { ...base, path: '/', maxAge: REFRESH_TTL_SEC * 1000 });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base, path: '/api/auth' });
  res.clearCookie(SESSION_HINT_COOKIE, { ...base, path: '/' });
}

export const refreshCookie = (req: Request) => req.cookies?.[REFRESH_COOKIE] as string | undefined;

export const requestMeta = (req: Request): SessionMeta => ({
  ip: req.ip ?? null,
  userAgent: req.headers['user-agent'] ?? null,
  language: requestLanguage(req.cookies?.rv_lang, req.headers['accept-language']),
});

/** Someone new, back from Telegram, who still has to choose a name (or sign in to the account they have). */
const NEWCOMER_COOKIE = 'rv_tg_new';
export const newcomerCookie = (req: Request) => req.cookies?.[NEWCOMER_COOKIE] as string | undefined;
export const setNewcomer = (res: Response, token: string) => res.cookie(NEWCOMER_COOKIE, token, { ...base, path: '/api/auth', maxAge: NEWCOMER_SEC * 1000 });
export const clearNewcomer = (res: Response) => res.clearCookie(NEWCOMER_COOKIE, { ...base, path: '/api/auth' });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly telegram: TelegramAuthService,
  ) {}

  @Public()
  @RateLimit({ key: 'auth-register', limit: 5, windowSec: 300, by: 'ip' })
  @HttpCode(202)
  @Post('register')
  async register(@Body(zod(registerSchema)) body: ReturnType<typeof registerSchema.parse>, @Req() req: Request) {
    await this.auth.register(body, requestMeta(req), refreshCookie(req));
    // Same answer for new and already-registered emails; the next step arrives by email.
    return { ok: true, next: 'verify_email' as const };
  }

  /** Starts a visitor's one video without an account: a session that only reaches it. Someone already signed in stays so. */
  @Public()
  @RateLimit({ key: 'auth-guest', limit: 10, windowSec: 600, by: 'ip' })
  @HttpCode(200)
  @Post('guest')
  async guest(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    setAuthCookies(res, await this.auth.startGuest(refreshCookie(req), requestMeta(req)));
    return { ok: true };
  }

  @Public()
  @RateLimit({ key: 'auth-login', limit: 20, windowSec: 300, by: 'ip' })
  @HttpCode(200)
  @Post('login')
  async login(@Body(zod(loginSchema)) body: ReturnType<typeof loginSchema.parse>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.auth.login(body, requestMeta(req), refreshCookie(req));
    setAuthCookies(res, tokens);
    if (!body.connectTelegram) return { ok: true, userId: tokens.userId };
    const telegram = await this.telegram.connectNewcomer(newcomerCookie(req), tokens.userId, requestMeta(req));
    clearNewcomer(res);
    return { ok: true, userId: tokens.userId, telegram };
  }

  @Public()
  @RateLimit({ key: 'auth-refresh', limit: 60, windowSec: 300, by: 'ip' })
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const tokens = await this.auth.refresh(refreshCookie(req), requestMeta(req));
      setAuthCookies(res, tokens);
      return { ok: true };
    } catch (err) {
      clearAuthCookies(res);
      throw err;
    }
  }

  @Public()
  @RateLimit({ key: 'auth-forgot', limit: 5, windowSec: 900, by: 'ip' })
  @HttpCode(200)
  @Post('forgot')
  async forgot(@Body(zod(z.object({ email: z.email().transform((v) => v.toLowerCase().trim()) }))) body: { email: string }, @Req() req: Request) {
    await this.auth.requestPasswordReset(body.email, requestMeta(req));
    return { ok: true };
  }

  @Public()
  @RateLimit({ key: 'auth-reset', limit: 10, windowSec: 900, by: 'ip' })
  @HttpCode(200)
  @Post('reset')
  reset(@Body(zod(z.object({ token: z.string().min(20).max(100), password: passwordSchema }))) body: { token: string; password: string }, @Req() req: Request) {
    return this.auth.resetPassword(body.token, body.password, requestMeta(req));
  }

  @Public()
  @RateLimit({ key: 'auth-verify', limit: 20, windowSec: 900, by: 'ip' })
  @HttpCode(200)
  @Post('verify-email')
  async verifyEmail(@Body(zod(z.object({ token: z.string().min(20).max(100) }))) body: { token: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.auth.verifyEmailAndSignIn(body.token, requestMeta(req), refreshCookie(req));
    setAuthCookies(res, tokens);
    return { ok: true };
  }

  @RateLimit({ key: 'auth-email-change', limit: 5, windowSec: 3600 })
  @HttpCode(202)
  @Post('email-change')
  requestEmailChange(
    @CurrentUser() user: AuthUser,
    @Body(zod(emailChangeSchema)) body: ReturnType<typeof emailChangeSchema.parse>,
    @Req() req: Request,
  ) {
    return this.auth.requestEmailChange(user.id, user.sessionId, body.newEmail, body.password, requestMeta(req));
  }

  @HttpCode(200)
  @Post('email-change/withdraw')
  withdrawEmailChange(@CurrentUser() user: AuthUser) {
    return this.auth.withdrawEmailChange(user.id);
  }

  /** Opened from the new address. Public: the token is the proof. Signs in afterwards. */
  @Public()
  @RateLimit({ key: 'auth-email-change-confirm', limit: 20, windowSec: 900, by: 'ip' })
  @HttpCode(200)
  @Post('email-change/confirm')
  async confirmEmailChange(@Body(zod(z.object({ token: z.string().min(20).max(100) }))) body: { token: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.auth.confirmEmailChange(body.token, requestMeta(req));
    setAuthCookies(res, tokens);
    return { ok: true };
  }

  /** Opened from the old address. Public: the token is the proof. Signs out every device. */
  @Public()
  @RateLimit({ key: 'auth-email-change-cancel', limit: 20, windowSec: 900, by: 'ip' })
  @HttpCode(200)
  @Post('email-change/cancel')
  async cancelEmailChange(@Body(zod(z.object({ token: z.string().min(20).max(100) }))) body: { token: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.cancelEmailChange(body.token, requestMeta(req));
    clearAuthCookies(res);
    return result;
  }

  /** For people who can't sign in until they confirm. Always 200 so it can't reveal accounts. */
  @Public()
  @RateLimit({ key: 'auth-verify-resend-public', limit: 5, windowSec: 900, by: 'ip' })
  @HttpCode(200)
  @Post('verify-email/request')
  async requestVerification(@Body(zod(z.object({ email: z.email().transform((v) => v.toLowerCase().trim()), next: z.string().max(300).optional() }))) body: { email: string; next?: string }, @Req() req: Request) {
    await this.auth.resendVerificationByEmail(body.email, requestMeta(req), body.next);
    return { ok: true };
  }

  @RateLimit({ key: 'auth-verify-resend', limit: 3, windowSec: 3600 })
  @HttpCode(200)
  @Post('verify-email/resend')
  resendVerification(@CurrentUser() user: AuthUser) {
    return this.auth.sendVerification(user.id, { manual: true });
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(refreshCookie(req));
    clearAuthCookies(res);
    return { ok: true };
  }

  @HttpCode(200)
  @Post('logout-all')
  async logoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logoutAll(user.id);
    clearAuthCookies(res);
    return { ok: true };
  }

  @RateLimit({ key: 'auth-password', limit: 5, windowSec: 900 })
  @HttpCode(200)
  @Post('password')
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body(zod(changePasswordSchema)) body: ReturnType<typeof changePasswordSchema.parse>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.auth.changePassword(user.id, body.currentPassword, body.newPassword, requestMeta(req));
    setAuthCookies(res, tokens);
    return { ok: true };
  }
}
