import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { type SearchOwnInput, searchOwnSchema, type SearchYoutubeInput, searchYoutubeSchema } from '@sceneai/shared';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { DiscoveryService } from './discovery.service';

/** Finding videos for a mashup: among one's own, and on YouTube. */
@Controller('discovery')
export class DiscoveryController {
  constructor(private readonly discovery: DiscoveryService) {}

  @RateLimit({ key: 'search-own', limit: 200, windowSec: 600 })
  @Get('mine')
  mine(@CurrentUser() user: AuthUser, @Query(zod(searchOwnSchema)) query: SearchOwnInput) {
    return this.discovery.own(user.id, query);
  }

  /** Not a GET: it takes one of the day's searches. */
  @RateLimit({ key: 'search-youtube', limit: 40, windowSec: 600 })
  @HttpCode(200)
  @Post('youtube')
  youtube(@CurrentUser() user: AuthUser, @Body(zod(searchYoutubeSchema)) body: SearchYoutubeInput) {
    return this.discovery.onYoutube(user.id, body);
  }
}
