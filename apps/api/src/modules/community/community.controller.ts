import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  createCommentSchema,
  createCommunitySchema,
  createPostSchema,
  type CreatePostInput,
  reactSchema,
  type ReactionKind,
  reportSchema,
  type ReportInput,
} from '@sceneai/shared';
import { z } from 'zod';
import { RateLimit } from '../../common/rate-limit';
import { zod } from '../../common/zod.pipe';
import { type AuthUser, CurrentUser, OptionalUser, Public } from '../auth/auth.decorators';
import { CommunitiesService } from './communities.service';
import { PostsService } from './posts.service';

const roleSchema = z.object({ userId: z.string().min(1).max(64), role: z.enum(['ADMIN', 'MEMBER']) });

@Controller()
export class CommunityController {
  constructor(
    private readonly posts: PostsService,
    private readonly communities: CommunitiesService,
  ) {}

  @Public()
  @Get('feed')
  feed(@OptionalUser() user: AuthUser | null, @Query('tab') tab?: string, @Query('cursor') cursor?: string) {
    const t = (['for_you', 'following', 'latest', 'trending'] as const).find((x) => x === tab) ?? 'for_you';
    return this.posts.feed(user?.id ?? null, t, cursor);
  }

  @RateLimit({ key: 'post', limit: 20, windowSec: 600 })
  @Post('posts')
  create(@CurrentUser() user: AuthUser, @Body(zod(createPostSchema)) body: CreatePostInput) {
    return this.posts.create(user.id, body);
  }

  @Public()
  @Get('posts/search')
  search(@OptionalUser() user: AuthUser | null, @Query('q') q = '') {
    return this.posts.search(String(q), user?.id ?? null);
  }

  /** What friends made for the signed-in fan that they haven't answered yet. */
  @Get('posts/turns')
  turns(@CurrentUser() user: AuthUser) {
    return this.posts.turns(user.id);
  }

  /** The back-and-forth a post is part of. */
  @Public()
  @Get('posts/:id/banter')
  banter(@OptionalUser() user: AuthUser | null, @Param('id') id: string) {
    return this.posts.banter(id, user?.id ?? null);
  }

  @HttpCode(200)
  @Post('posts/:id/pass')
  pass(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.posts.pass(user.id, id);
  }

  @Public()
  @Get('posts/:id')
  get(@OptionalUser() user: AuthUser | null, @Param('id') id: string) {
    return this.posts.get(id, user?.id ?? null);
  }

  /** What a link to the post shows in other apps; read by the post page for its meta tags. */
  @Public()
  @Get('posts/:id/preview')
  preview(@Param('id') id: string) {
    return this.posts.preview(id);
  }

  /** The preview's picture: a permanent address (unlike signed media links), refused once the post is gone. */
  @Public()
  @RateLimit({ key: 'post-preview', limit: 300, windowSec: 60, by: 'ip' })
  @Get('posts/:id/preview.jpg')
  async previewImage(@Param('id') id: string, @Res() res: Response) {
    const jpeg = await this.posts.previewImage(id);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.end(jpeg);
  }

  @Delete('posts/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.posts.remove(user.id, user.role, id);
  }

  @Public()
  @RateLimit({ key: 'share', limit: 60, windowSec: 600, by: 'ip' })
  @Post('posts/:id/share')
  share(@Param('id') id: string) {
    return this.posts.share(id);
  }

  @RateLimit({ key: 'react', limit: 120, windowSec: 600 })
  @Post('posts/:id/reactions')
  react(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(reactSchema)) body: { kind: ReactionKind }) {
    return this.posts.react(user.id, id, body.kind);
  }

  @Delete('posts/:id/reactions')
  unreact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.posts.unreact(user.id, id);
  }

  @Public()
  @Get('posts/:id/comments')
  comments(@OptionalUser() user: AuthUser | null, @Param('id') id: string) {
    return this.posts.comments(id, user?.id ?? null);
  }

  @RateLimit({ key: 'comment', limit: 30, windowSec: 300 })
  @Post('posts/:id/comments')
  comment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(createCommentSchema)) body: z.infer<typeof createCommentSchema>) {
    return this.posts.comment(user.id, id, body.body, body.parentId ?? null);
  }

  @Delete('comments/:id')
  deleteComment(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.posts.deleteComment(user.id, user.role, id);
  }

  @RateLimit({ key: 'report', limit: 20, windowSec: 3600 })
  @Post('reports')
  report(@CurrentUser() user: AuthUser, @Body(zod(reportSchema)) body: ReportInput) {
    return this.posts.report(user.id, body);
  }

  @Public()
  @Get('users/:username/posts')
  userPosts(@OptionalUser() user: AuthUser | null, @Param('username') username: string, @Query('cursor') cursor?: string) {
    return this.posts.byUser(username, user?.id ?? null, cursor);
  }

  @Public()
  @Get('communities')
  listCommunities(@OptionalUser() user: AuthUser | null, @Query('clubId') clubId?: string, @Query('q') q?: string, @Query('mine') mine?: string) {
    return this.communities.list(user?.id ?? null, { clubId, search: q, mine: mine === 'true' });
  }

  @RateLimit({ key: 'community-create', limit: 3, windowSec: 3600 })
  @Post('communities')
  createCommunity(@CurrentUser() user: AuthUser, @Body(zod(createCommunitySchema)) body: z.infer<typeof createCommunitySchema>) {
    return this.communities.create(user.id, body);
  }

  @Public()
  @Get('communities/:slug')
  community(@OptionalUser() user: AuthUser | null, @Param('slug') slug: string) {
    return this.communities.bySlug(slug, user?.id ?? null);
  }

  @Public()
  @Get('communities/:slug/posts')
  async communityPosts(@OptionalUser() user: AuthUser | null, @Param('slug') slug: string, @Query('cursor') cursor?: string) {
    const c = await this.communities.bySlug(slug, user?.id ?? null);
    return this.posts.byCommunity(c.id, user?.id ?? null, cursor);
  }

  @Public()
  @Get('communities/:slug/members')
  members(@OptionalUser() user: AuthUser | null, @Param('slug') slug: string) {
    return this.communities.members(slug, user?.id ?? null);
  }

  @Post('communities/:slug/join')
  join(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.communities.join(user.id, slug);
  }

  @Post('communities/:slug/leave')
  leave(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.communities.leave(user.id, slug);
  }

  @Post('communities/:slug/roles')
  setRole(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(roleSchema)) body: z.infer<typeof roleSchema>) {
    return this.communities.setRole(user.id, slug, body.userId, body.role);
  }
}
