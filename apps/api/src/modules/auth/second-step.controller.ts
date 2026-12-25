import { Body, Controller, Get, Header, HttpCode, Post, Req } from '@nestjs/common';
import { secondStepSchema, secondStepSetupSchema } from '@sceneai/shared';
import type { Request } from 'express';
import type { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { requestMeta } from './auth.controller';
import { type AuthUser, CurrentUser } from './auth.decorators';
import { SecondStepService } from './second-step.service';

type Code = z.infer<typeof secondStepSchema>;

/**
 * The second sign-in step. Reached by someone on the team who has not given it yet, so none of
 * this is behind @Roles: the service checks that they are on the team.
 */
@Controller('auth/second-step')
@RateLimit({ key: 'second-step', limit: 60, windowSec: 900 })
export class SecondStepController {
  constructor(private readonly steps: SecondStepService) {}

  @Get()
  status(@CurrentUser() user: AuthUser) {
    return this.steps.status(user);
  }

  /** Asks for the password: as few tries as elsewhere. */
  @RateLimit({ key: 'second-step-setup', limit: 10, windowSec: 3600 })
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Post('setup')
  setup(@CurrentUser() user: AuthUser, @Body(zod(secondStepSetupSchema)) body: z.infer<typeof secondStepSetupSchema>, @Req() req: Request) {
    return this.steps.setup(user, body, requestMeta(req));
  }

  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Post('confirm')
  confirm(@CurrentUser() user: AuthUser, @Body(zod(secondStepSchema)) body: Code, @Req() req: Request) {
    return this.steps.confirm(user, body.code, requestMeta(req));
  }

  @HttpCode(200)
  @Post('open')
  open(@CurrentUser() user: AuthUser, @Body(zod(secondStepSchema)) body: Code, @Req() req: Request) {
    return this.steps.open(user, body.code, requestMeta(req));
  }

  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Post('backup-codes')
  backupCodes(@CurrentUser() user: AuthUser, @Body(zod(secondStepSchema)) body: Code, @Req() req: Request) {
    return this.steps.renewBackupCodes(user, body.code, requestMeta(req));
  }
}
