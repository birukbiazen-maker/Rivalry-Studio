import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import {
  deleteAccountSchema,
  type MyFan,
  myFanSchema,
  onboardingSchema,
  type OnboardingInput,
  updatePreferencesSchema,
  type UpdatePreferencesInput,
  updateProfileSchema,
  type UpdateProfileInput,
} from '@sceneai/shared';
import type { Response } from 'express';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { clearAuthCookies } from '../auth/auth.controller';
import { AllowGuest, type AuthUser, CurrentUser, OptionalUser, Public } from '../auth/auth.decorators';
import { UsersService } from './users.service';

@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @AllowGuest()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Post('me/onboarding')
  onboard(@CurrentUser() user: AuthUser, @Body(zod(onboardingSchema)) body: OnboardingInput) {
    return this.users.onboard(user.id, body);
  }

  @Patch('me/profile')
  updateProfile(@CurrentUser() user: AuthUser, @Body(zod(updateProfileSchema)) body: UpdateProfileInput) {
    return this.users.updateProfile(user.id, body);
  }

  @Patch('me/preferences')
  updatePreferences(@CurrentUser() user: AuthUser, @Body(zod(updatePreferencesSchema)) body: UpdatePreferencesInput) {
    return this.users.updatePreferences(user.id, body);
  }

  /** Who the signed-in fan can send something to: the people who follow them. */
  @Get('me/followers')
  myFollowers(@CurrentUser() user: AuthUser, @Query('q') q = '') {
    return this.users.myFollowers(user.id, String(q));
  }

  /** The signed-in person's own cartoon fan. Someone else's design is shown only to a friend whose video they joined (FanInvitesController). */
  @RateLimit({ key: 'my-fan', limit: 120, windowSec: 3600 })
  @Put('me/fan')
  saveFan(@CurrentUser() user: AuthUser, @Body(zod(myFanSchema)) body: MyFan) {
    return this.users.saveFan(user.id, body);
  }

  @Delete('me/fan')
  removeFan(@CurrentUser() user: AuthUser) {
    return this.users.removeFan(user.id);
  }

  @RateLimit({ key: 'my-fan-photo', limit: 30, windowSec: 3600 })
  @HttpCode(200)
  @Post('me/fan/photo')
  fanAsPhoto(@CurrentUser() user: AuthUser) {
    return this.users.fanAsPhoto(user.id);
  }

  @RateLimit({ key: 'export', limit: 3, windowSec: 3600 })
  @Get('me/export')
  export(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Content-Disposition', 'attachment; filename="sceneai-data-export.json"');
    return this.users.exportData(user.id);
  }

  @RateLimit({ key: 'delete-account', limit: 5, windowSec: 3600 })
  @HttpCode(200)
  @Delete('me')
  async deleteMe(@CurrentUser() user: AuthUser, @Body(zod(deleteAccountSchema)) body: { password?: string }, @Res({ passthrough: true }) res: Response) {
    const result = await this.users.deleteAccount(user.id, user.sessionId, body.password);
    clearAuthCookies(res);
    return result;
  }

  @Public()
  @Get('users/search')
  search(@Query('q') q = '') {
    return this.users.search(String(q));
  }

  @Public()
  @Get('users/:username')
  profile(@Param('username') username: string, @OptionalUser() viewer: AuthUser | null) {
    return this.users.profile(username, viewer?.id ?? null);
  }

  @Public()
  @Get('users/:username/followers')
  followers(@Param('username') username: string) {
    return this.users.connections(username, 'followers');
  }

  @Public()
  @Get('users/:username/following')
  following(@Param('username') username: string) {
    return this.users.connections(username, 'following');
  }

  @RateLimit({ key: 'follow', limit: 60, windowSec: 3600 })
  @Post('users/:username/follow')
  follow(@CurrentUser() user: AuthUser, @Param('username') username: string) {
    return this.users.follow(user.id, username);
  }

  @Delete('users/:username/follow')
  unfollow(@CurrentUser() user: AuthUser, @Param('username') username: string) {
    return this.users.unfollow(user.id, username);
  }
}
