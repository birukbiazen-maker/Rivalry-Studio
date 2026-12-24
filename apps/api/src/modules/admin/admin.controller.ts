import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { adminGrantCreditsSchema, adminResolveReportSchema, adminUpdateCostSchema, adminUpdatePlanSchema, adminUpdateUserSchema } from '@sceneai/shared';
import type { z } from 'zod';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { BillingService } from '../billing/billing.service';
import { AdminService } from './admin.service';

@Controller('admin')
@Roles('ADMIN', 'MODERATOR')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly billing: BillingService,
  ) {}

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  @Get('reports')
  reports(@Query('status') status?: string) {
    return this.admin.reports(status === 'ACTIONED' || status === 'DISMISSED' ? status : 'OPEN');
  }

  @Post('reports/:id/resolve')
  resolve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(adminResolveReportSchema)) body: z.infer<typeof adminResolveReportSchema>) {
    return this.admin.resolveReport(user.id, id, body.action, body.note);
  }

  @Get('users')
  users(@Query('q') q?: string, @Query('cursor') cursor?: string) {
    return this.admin.users(q, cursor);
  }

  @Roles('ADMIN')
  @Patch('users/:id')
  updateUser(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(adminUpdateUserSchema)) body: z.infer<typeof adminUpdateUserSchema>) {
    return this.admin.updateUser(user.id, id, body);
  }

  @Roles('ADMIN')
  @Post('credits')
  grant(@CurrentUser() user: AuthUser, @Body(zod(adminGrantCreditsSchema)) body: z.infer<typeof adminGrantCreditsSchema>) {
    return this.admin.grantCredits(user.id, body);
  }

  @Roles('ADMIN')
  @Get('pricing')
  pricing() {
    return this.admin.plans();
  }

  @Roles('ADMIN')
  @Patch('plans/:code')
  updatePlan(@CurrentUser() user: AuthUser, @Param('code') code: string, @Body(zod(adminUpdatePlanSchema)) body: z.infer<typeof adminUpdatePlanSchema>) {
    return this.admin.updatePlan(user.id, code, body);
  }

  @Roles('ADMIN')
  @Patch('costs/:action')
  updateCost(@CurrentUser() user: AuthUser, @Param('action') action: string, @Body(zod(adminUpdateCostSchema)) body: { credits: number }) {
    return this.admin.updateCost(user.id, action, body.credits);
  }

  @Roles('ADMIN')
  @Get('jobs')
  jobs() {
    return this.admin.jobs();
  }

  @Roles('ADMIN')
  @Get('payments')
  payments() {
    return this.admin.payments();
  }

  @Roles('ADMIN')
  @Post('payments/:id/refund')
  refund(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.billing.refund(user.id, id);
  }

  @Roles('ADMIN')
  @Get('audit')
  audit(@Query('action') action?: string) {
    return this.admin.auditLog(action);
  }
}
