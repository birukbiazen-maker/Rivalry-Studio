import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { AuditService } from '../../common/audit.service';
import { type AuthUser, CurrentUser, Public, Roles } from '../auth/auth.decorators';
import { FootballService } from './football.service';

@Controller('football')
export class FootballController {
  constructor(
    private readonly football: FootballService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get('leagues')
  leagues() {
    return this.football.leagues();
  }

  @Public()
  @Get('clubs')
  clubs(@Query('leagueId') leagueId?: string) {
    return this.football.clubs(leagueId);
  }

  @Public()
  @Get('clubs/:slug')
  club(@Param('slug') slug: string) {
    return this.football.club(slug);
  }

  @Public()
  @Get('fixtures')
  fixtures(@Query('clubId') clubId?: string, @Query('leagueId') leagueId?: string, @Query('window') window?: string, @Query('limit') limit?: string) {
    const w = (['upcoming', 'recent', 'live', 'all'] as const).find((x) => x === window) ?? 'upcoming';
    return this.football.fixtures({ clubId, leagueId, window: w, limit: limit ? Number(limit) || 20 : 20 });
  }

  @Public()
  @Get('fixtures/:id')
  fixture(@Param('id') id: string) {
    return this.football.fixture(id);
  }

  @Public()
  @Get('leagues/:id/standings')
  standings(@Param('id') id: string) {
    return this.football.standings(id);
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Post('sync')
  async sync(@CurrentUser() user: AuthUser) {
    const result = await this.football.sync();
    await this.audit.log({ actorId: user.id, action: 'football.manual_sync', metadata: { ...result } });
    return result;
  }
}
