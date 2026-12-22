import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { checkoutSchema, type CheckoutInput } from '@rivalry/shared';
import type { Request } from 'express';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, Public, SkipCsrf } from '../auth/auth.decorators';
import { BillingService } from './billing.service';
import { PlansService } from './plans.service';

@Controller('billing')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly plans: PlansService,
  ) {}

  @Public()
  @Get('plans')
  async listPlans() {
    const [plans, costs] = await Promise.all([this.plans.list(), this.plans.costs()]);
    return { plans, costs, providers: { chapa: this.billing.providers.chapa.enabled, stripe: this.billing.providers.stripe.enabled } };
  }

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.billing.overview(user.id);
  }

  @RateLimit({ key: 'checkout', limit: 10, windowSec: 600 })
  @Post('checkout')
  checkout(@CurrentUser() user: AuthUser, @Body(zod(checkoutSchema)) body: CheckoutInput) {
    return this.billing.checkout(user.id, body);
  }

  @HttpCode(200)
  @Post('confirm')
  confirm(@CurrentUser() user: AuthUser, @Query('ref') ref: string) {
    return this.billing.confirmReturn(user.id, String(ref ?? ''));
  }

  @HttpCode(200)
  @Post('cancel')
  cancel(@CurrentUser() user: AuthUser) {
    return this.billing.cancel(user.id);
  }

  /** Signature-authenticated; exempt from session auth and CSRF. */
  @Public()
  @SkipCsrf()
  @HttpCode(200)
  @Post('webhooks/:provider')
  webhook(@Param('provider') provider: string, @Req() req: Request & { rawBody?: Buffer }, @Headers() headers: Record<string, string>) {
    return this.billing.handleWebhook(provider, req.rawBody, headers);
  }
}
