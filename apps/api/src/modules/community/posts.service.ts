import { Injectable } from '@nestjs/common';
import {
  type CommentDto,
  type CreatePostInput,
  type MemeSpec,
  type Paginated,
  type PostDto,
  REACTION_KINDS,
  type ReactionKind,
  type ReportInput,
} from '@rivalry/shared';
import { AuditService } from '../../common/audit.service';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import type { Language, Prisma } from '../../generated/prisma/client';
import { GamificationService, POINTS } from '../gamification/gamification.service';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';

export const postInclude = {
  author: { include: userSummaryInclude },
  project: { include: { thumbnail: true, output: true } },
  community: { select: { id: true, slug: true, name: true } },
  fixture: { select: { id: true, homeName: true, awayName: true, kickoffAt: true, status: true, homeClubId: true, awayClubId: true } },
} satisfies Prisma.PostInclude;
export type PostRow = Prisma.PostGetPayload<{ include: typeof postInclude }>;

const AUTO_HIDE_REPORTS = 3;

interface Viewer {
  id: string;
  clubId: string | null;
  rivalIds: Set<string>;
  following: Set<string>;
  communities: Set<string>;
}

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
    private readonly gamification: GamificationService,
    private readonly audit: AuditService,
  ) {}

  async dto(p: PostRow, viewerId: string | null, reason: string | null = null): Promise<PostDto> {
    const grouped = await this.prisma.reaction.groupBy({ by: ['kind'], where: { postId: p.id }, _count: true });
    const reactions = Object.fromEntries(REACTION_KINDS.map((k) => [k, 0])) as Record<ReactionKind, number>;
    for (const g of grouped) if (g.kind in reactions) reactions[g.kind as ReactionKind] = g._count;
    const mine = viewerId ? await this.prisma.reaction.findUnique({ where: { postId_userId: { postId: p.id, userId: viewerId } } }) : null;
    return {
      id: p.id,
      author: await userSummary(p.author, this.media),
      body: p.body,
      language: p.language,
      project:
        p.project && !p.project.deletedAt
          ? {
              id: p.project.id,
              kind: p.project.kind,
              title: p.project.title,
              thumbnail: await this.media.ref(p.project.thumbnail),
              output: await this.media.ref(p.project.output),
              isFictional: p.project.isFictional,
              meme: (p.project.memeSpec as MemeSpec | null) ?? null,
              durationSec: p.project.durationSec,
            }
          : null,
      community: p.community,
      fixture: p.fixture ? { id: p.fixture.id, homeName: p.fixture.homeName, awayName: p.fixture.awayName, kickoffAt: p.fixture.kickoffAt.toISOString(), status: p.fixture.status } : null,
      reactions,
      myReaction: (mine?.kind as ReactionKind | undefined) ?? null,
      commentCount: p.commentCount,
      shareCount: p.shareCount,
      createdAt: p.createdAt.toISOString(),
      isMine: viewerId === p.authorId,
      reason,
    };
  }

  private visible(): Prisma.PostWhereInput {
    return { deletedAt: null, status: 'PUBLISHED', author: { deletedAt: null, suspendedAt: null } };
  }

  async create(userId: string, input: CreatePostInput): Promise<PostDto> {
    const mod = await this.moderation.assertAllowed(input.body, { surface: 'post' });
    let projectClubId: string | null = null;
    if (input.projectId) {
      const project = await this.prisma.contentProject.findUnique({ where: { id: input.projectId } });
      if (!project || project.deletedAt || project.ownerId !== userId) throw notFound('That creation');
      if (project.kind === 'VIDEO' && project.status !== 'RENDERED') throw badRequest('Render your video before publishing it.');
      if (project.status === 'DRAFT' || project.status === 'GENERATING' || project.status === 'FAILED') throw badRequest('That creation is not ready to publish yet.');
      projectClubId = project.clubId;
    }
    if (input.communityId) {
      const member = await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: input.communityId, userId } } });
      if (!member) throw forbidden('Join the community before posting in it.');
    }
    if (input.fixtureId && !(await this.prisma.fixture.findUnique({ where: { id: input.fixtureId } }))) throw badRequest('Unknown match.');

    const post = await this.prisma.$transaction(async (tx) => {
      const p = await tx.post.create({
        data: { authorId: userId, body: input.body, language: input.language as Language, projectId: input.projectId ?? null, communityId: input.communityId ?? null, fixtureId: input.fixtureId ?? null },
        include: postInclude,
      });
      if (input.communityId) await tx.community.update({ where: { id: input.communityId }, data: { postCount: { increment: 1 } } });
      if (mod.action === 'review') {
        await tx.moderationReport.create({
          data: { reporterId: null, source: 'automated', targetType: 'post', targetId: p.id, postId: p.id, targetUserId: userId, reason: mod.categories[0] ?? 'other', details: `Automated flag (${mod.layer}): ${mod.reason}` },
        });
      }
      await this.gamification.award({ userId, kind: 'post_published', points: POINTS.post_published, refType: 'post', refId: p.id, clubId: projectClubId }, tx);
      return p;
    });
    await this.gamification.afterPublish(userId);
    await this.audit.log({ actorId: userId, action: 'post.created', targetType: 'post', targetId: post.id });
    return this.dto(post, userId);
  }

  async get(id: string, viewerId: string | null) {
    const p = await this.prisma.post.findFirst({ where: { id, ...this.visible() }, include: postInclude });
    if (!p) throw notFound('That post');
    return this.dto(p, viewerId);
  }

  async remove(userId: string, role: string, id: string) {
    const p = await this.prisma.post.findUnique({ where: { id } });
    if (!p || p.deletedAt) throw notFound('That post');
    if (p.authorId !== userId && role === 'USER') throw forbidden();
    await this.prisma.$transaction(async (tx) => {
      await tx.post.update({ where: { id }, data: { deletedAt: new Date() } });
      if (p.communityId) await tx.community.update({ where: { id: p.communityId }, data: { postCount: { decrement: 1 } } });
    });
    await this.audit.log({ actorId: userId, action: p.authorId === userId ? 'post.deleted' : 'post.removed_by_staff', targetType: 'post', targetId: id });
    return { ok: true };
  }

  async share(id: string) {
    const p = await this.prisma.post.update({ where: { id }, data: { shareCount: { increment: 1 } } }).catch(() => null);
    if (!p) throw notFound('That post');
    return { shareCount: p.shareCount, path: `/p/${p.id}` };
  }

  /* ----------------------------------------------------------- reactions */

  async react(userId: string, postId: string, kind: ReactionKind) {
    const post = await this.prisma.post.findFirst({ where: { id: postId, ...this.visible() } });
    if (!post) throw notFound('That post');
    const created = await this.prisma.$transaction(async (tx) => {
      const prev = await tx.reaction.findUnique({ where: { postId_userId: { postId, userId } } });
      if (prev) {
        await tx.reaction.update({ where: { postId_userId: { postId, userId } }, data: { kind } });
        return false;
      }
      await tx.reaction.create({ data: { postId, userId, kind } });
      await tx.post.update({ where: { id: postId }, data: { reactionCount: { increment: 1 } } });
      if (post.authorId !== userId) {
        await this.gamification.award({ userId: post.authorId, kind: 'reaction_received', points: POINTS.reaction_received, refType: 'reaction', refId: `${postId}:${userId}` }, tx);
      }
      return true;
    });
    if (created && post.authorId !== userId) {
      const actor = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await this.notifications.create({ userId: post.authorId, type: 'reaction', title: `${actor.displayName} reacted to your post`, href: `/p/${postId}`, actorId: userId, dedupeKey: `reaction:${postId}:${userId}` });
      const total = await this.prisma.reaction.count({ where: { postId } });
      if (total >= 25) await this.gamification.awardBadge(post.authorId, 'crowd_pleaser', postId);
    }
    return this.get(postId, userId);
  }

  async unreact(userId: string, postId: string) {
    const deleted = await this.prisma.reaction.deleteMany({ where: { postId, userId } });
    if (deleted.count) await this.prisma.post.update({ where: { id: postId }, data: { reactionCount: { decrement: 1 } } });
    return this.get(postId, userId);
  }

  /* ------------------------------------------------------------ comments */

  async comments(postId: string, viewerId: string | null): Promise<CommentDto[]> {
    const rows = await this.prisma.comment.findMany({
      where: { postId, deletedAt: null, status: 'PUBLISHED', author: { deletedAt: null } },
      include: { author: { include: userSummaryInclude } },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return Promise.all(
      rows.map(async (c) => ({ id: c.id, author: await userSummary(c.author, this.media), body: c.body, parentId: c.parentId, createdAt: c.createdAt.toISOString(), isMine: c.authorId === viewerId })),
    );
  }

  async comment(userId: string, postId: string, body: string, parentId: string | null) {
    const post = await this.prisma.post.findFirst({ where: { id: postId, ...this.visible() } });
    if (!post) throw notFound('That post');
    const mod = await this.moderation.assertAllowed(body, { surface: 'comment' });
    if (parentId) {
      const parent = await this.prisma.comment.findUnique({ where: { id: parentId } });
      if (!parent || parent.postId !== postId) throw badRequest('You can only reply within the same post.');
    }
    const c = await this.prisma.$transaction(async (tx) => {
      const created = await tx.comment.create({ data: { postId, authorId: userId, body, parentId }, include: { author: { include: userSummaryInclude } } });
      await tx.post.update({ where: { id: postId }, data: { commentCount: { increment: 1 } } });
      if (mod.action === 'review') {
        await tx.moderationReport.create({
          data: { source: 'automated', targetType: 'comment', targetId: created.id, commentId: created.id, targetUserId: userId, reason: mod.categories[0] ?? 'other', details: `Automated flag (${mod.layer}): ${mod.reason}` },
        });
      }
      return created;
    });
    if (post.authorId !== userId) {
      await this.notifications.create({ userId: post.authorId, type: 'comment', title: `${c.author.displayName} commented on your post`, body: body.slice(0, 120), href: `/p/${postId}`, actorId: userId });
    }
    return { id: c.id, author: await userSummary(c.author, this.media), body: c.body, parentId: c.parentId, createdAt: c.createdAt.toISOString(), isMine: true } satisfies CommentDto;
  }

  async deleteComment(userId: string, role: string, commentId: string) {
    const c = await this.prisma.comment.findUnique({ where: { id: commentId } });
    if (!c || c.deletedAt) throw notFound('That comment');
    const post = await this.prisma.post.findUniqueOrThrow({ where: { id: c.postId } });
    if (c.authorId !== userId && post.authorId !== userId && role === 'USER') throw forbidden();
    await this.prisma.$transaction([
      this.prisma.comment.update({ where: { id: commentId }, data: { deletedAt: new Date() } }),
      this.prisma.post.update({ where: { id: c.postId }, data: { commentCount: { decrement: 1 } } }),
    ]);
    return { ok: true };
  }

  /* ------------------------------------------------------------- reports */

  async report(userId: string, input: ReportInput) {
    let postId: string | null = null;
    let commentId: string | null = null;
    let targetUserId: string | null = null;
    if (input.targetType === 'post') {
      const p = await this.prisma.post.findUnique({ where: { id: input.targetId } });
      if (!p) throw notFound('That post');
      postId = p.id;
      targetUserId = p.authorId;
    } else if (input.targetType === 'comment') {
      const c = await this.prisma.comment.findUnique({ where: { id: input.targetId } });
      if (!c) throw notFound('That comment');
      commentId = c.id;
      targetUserId = c.authorId;
    } else {
      const u = await this.prisma.user.findUnique({ where: { id: input.targetId } });
      if (!u) throw notFound('That fan');
      targetUserId = u.id;
    }
    if (targetUserId === userId) throw badRequest("You can't report yourself.");
    try {
      await this.prisma.moderationReport.create({
        data: { reporterId: userId, targetType: input.targetType, targetId: input.targetId, postId, commentId, targetUserId, reason: input.reason, details: input.details },
      });
    } catch {
      throw conflict("You've already reported this. Our moderators will take a look.", 'already_reported');
    }
    // Community safety valve: enough independent reports hide a post pending review.
    if (postId) {
      const open = await this.prisma.moderationReport.count({ where: { postId, status: 'OPEN', reporterId: { not: null } } });
      if (open >= AUTO_HIDE_REPORTS) {
        await this.prisma.post.update({ where: { id: postId }, data: { status: 'HIDDEN' } });
        await this.audit.log({ actorId: null, action: 'moderation.auto_hidden', targetType: 'post', targetId: postId, metadata: { reports: open } });
      }
    }
    return { ok: true };
  }

  /* ---------------------------------------------------------------- feed */

  private async viewer(userId: string): Promise<Viewer> {
    const [pref, rivals, follows, memberships] = await Promise.all([
      this.prisma.userPreference.findUnique({ where: { userId } }),
      this.prisma.userRivalClub.findMany({ where: { userId } }),
      this.prisma.follow.findMany({ where: { followerId: userId } }),
      this.prisma.communityMember.findMany({ where: { userId } }),
    ]);
    return {
      id: userId,
      clubId: pref?.favoriteClubId ?? null,
      rivalIds: new Set(rivals.map((r) => r.clubId)),
      following: new Set(follows.map((f) => f.followingId)),
      communities: new Set(memberships.map((m) => m.communityId)),
    };
  }

  /** Scores a post for a viewer; returns the score and the main reason it was picked. */
  score(p: PostRow, v: Viewer | null, now = Date.now()): { score: number; reason: string | null } {
    const ageH = Math.max(0, (now - p.createdAt.getTime()) / 3600000);
    const engagement = Math.log1p(p.reactionCount + p.commentCount * 2 + p.shareCount * 3);
    let affinity = 0;
    let reason: string | null = engagement > 2.5 ? 'Trending' : null;
    const bump = (n: number, r: string) => {
      affinity += n;
      if (n >= 1.5 && (!reason || reason === 'Trending')) reason = r;
    };
    if (v) {
      const authorClub = p.author.preference?.favoriteClubId ?? null;
      const projectClubs = [p.project?.clubId, p.project?.rivalClubId].filter(Boolean) as string[];
      const fixtureClubs = [p.fixture?.homeClubId, p.fixture?.awayClubId].filter(Boolean) as string[];
      if (v.following.has(p.authorId)) bump(2.5, `You follow ${p.author.displayName}`);
      if (p.communityId && v.communities.has(p.communityId)) bump(1.6, `From ${p.community?.name}`);
      if (v.clubId && authorClub === v.clubId) bump(2, 'From fans of your club');
      if (v.clubId && projectClubs.includes(v.clubId)) bump(1.6, 'About your club');
      if ([...projectClubs, authorClub].some((c) => c && v.rivalIds.has(c))) bump(1.5, 'Rivalry banter');
      if (v.clubId && fixtureClubs.includes(v.clubId)) bump(1.2, 'Your matchday');
    }
    if (p.fixture && Math.abs(p.fixture.kickoffAt.getTime() - now) < 36 * 3600000) bump(1.2, 'Derby day');
    const freshness = 1 / (1 + ageH / 10) ** 1.3;
    return { score: (1 + engagement + affinity) * freshness, reason };
  }

  async feed(viewerId: string | null, tab: 'for_you' | 'following' | 'latest' | 'trending', cursor: string | undefined): Promise<Paginated<PostDto>> {
    const offset = Math.max(0, Number(cursor ?? 0) || 0);
    const pageSize = 15;
    const v = viewerId ? await this.viewer(viewerId) : null;
    const where: Prisma.PostWhereInput = { ...this.visible(), createdAt: { gte: new Date(Date.now() - 21 * 86400000) } };
    if (tab === 'following') {
      if (!v) return { items: [], nextCursor: null };
      where.authorId = { in: [...v.following] };
    }
    if (tab === 'latest' || tab === 'following') {
      const rows = await this.prisma.post.findMany({ where, include: postInclude, orderBy: { createdAt: 'desc' }, skip: offset, take: pageSize + 1 });
      const items = await Promise.all(rows.slice(0, pageSize).map((p) => this.dto(p, viewerId)));
      return { items, nextCursor: rows.length > pageSize ? String(offset + pageSize) : null };
    }
    const candidates = await this.prisma.post.findMany({ where, include: { ...postInclude, project: { include: { thumbnail: true, output: true } } }, orderBy: { createdAt: 'desc' }, take: 400 });
    const now = Date.now();
    const scored = candidates
      .map((p) => {
        const s = tab === 'trending' ? { score: Math.log1p(p.reactionCount + p.commentCount * 2 + p.shareCount * 3) / (1 + (now - p.createdAt.getTime()) / 3600000 / 24), reason: 'Trending' } : this.score(p, v, now);
        return { p, ...s };
      })
      .sort((a, b) => b.score - a.score);
    // Diversity: avoid the same author twice in a row.
    const ordered: typeof scored = [];
    const pool = [...scored];
    while (pool.length) {
      const prev = ordered[ordered.length - 1];
      const idx = pool.findIndex((x) => !prev || x.p.authorId !== prev.p.authorId);
      ordered.push(pool.splice(idx < 0 ? 0 : idx, 1)[0]!);
    }
    const page = ordered.slice(offset, offset + pageSize);
    return {
      items: await Promise.all(page.map((x) => this.dto(x.p, viewerId, x.reason))),
      nextCursor: offset + pageSize < ordered.length ? String(offset + pageSize) : null,
    };
  }

  async byUser(username: string, viewerId: string | null, cursor?: string): Promise<Paginated<PostDto>> {
    const u = await this.prisma.user.findUnique({ where: { username: username.toLowerCase() }, include: { preference: true } });
    if (!u || u.deletedAt) throw notFound('That fan');
    if (u.preference?.profileVisibility === 'followers' && viewerId !== u.id) {
      const f = viewerId ? await this.prisma.follow.findUnique({ where: { followerId_followingId: { followerId: viewerId, followingId: u.id } } }) : null;
      if (!f) return { items: [], nextCursor: null };
    }
    const rows = await this.prisma.post.findMany({
      where: { authorId: u.id, ...this.visible() },
      include: postInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 13,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { items: await Promise.all(rows.slice(0, 12).map((p) => this.dto(p, viewerId))), nextCursor: rows.length > 12 ? rows[11]!.id : null };
  }

  async byCommunity(communityId: string, viewerId: string | null, cursor?: string): Promise<Paginated<PostDto>> {
    const rows = await this.prisma.post.findMany({
      where: { communityId, ...this.visible() },
      include: postInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 16,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { items: await Promise.all(rows.slice(0, 15).map((p) => this.dto(p, viewerId))), nextCursor: rows.length > 15 ? rows[14]!.id : null };
  }

  async search(q: string, viewerId: string | null): Promise<PostDto[]> {
    const term = q.trim().slice(0, 60);
    if (term.length < 2) return [];
    const rows = await this.prisma.post.findMany({
      where: { ...this.visible(), OR: [{ body: { contains: term, mode: 'insensitive' } }, { project: { title: { contains: term, mode: 'insensitive' } } }] },
      include: postInclude,
      orderBy: { reactionCount: 'desc' },
      take: 20,
    });
    return Promise.all(rows.map((p) => this.dto(p, viewerId)));
  }
}
