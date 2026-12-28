import { Controller, Delete, Get, Param } from '@nestjs/common';
import { type AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { ScriptCheckService } from './script-check.service';

/** Runs are made on the server, with ./sceneai script-check: they cost money. */
@Roles('ADMIN')
@Controller('admin/script-check')
export class ScriptCheckController {
  constructor(private readonly checks: ScriptCheckService) {}

  @Get()
  overview() {
    return this.checks.overview();
  }

  @Get('cases')
  cases() {
    return this.checks.cases();
  }

  @Get('cases/:id')
  case(@Param('id') id: string) {
    return this.checks.case(id);
  }

  @Delete('runs/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checks.remove(user.id, id);
  }
}
