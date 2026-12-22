import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser } from '../auth/auth.decorators';
import { MediaService } from '../media/media.service';
import { NotificationsService } from './notifications.service';

const markSchema = z.object({ ids: z.union([z.array(z.string().max(64)).max(100), z.literal('all')]) });

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly media: MediaService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('cursor') cursor?: string) {
    return this.notifications.list(user.id, this.media, cursor);
  }

  @Get('unread-count')
  async unread(@CurrentUser() user: AuthUser) {
    return { count: await this.notifications.unreadCount(user.id) };
  }

  @HttpCode(200)
  @Post('read')
  read(@CurrentUser() user: AuthUser, @Body(zod(markSchema)) body: z.infer<typeof markSchema>) {
    return this.notifications.markRead(user.id, body.ids);
  }
}
