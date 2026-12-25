import { Injectable } from '@nestjs/common';
import {
  type BanterDto,
  type CommentDto,
  type CreatePostInput,
  type MemeSpec,
  type Paginated,
  type PostDto,
  type PostPreviewDto,
  REACTION_KINDS,
  type ReactionKind,
  type ReportInput,
} from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { randomBytes } from 'node:crypto';
import { RedisService } from '../../common/redis.service';
import { type MediaAsset, Prisma, type Language } from '../../generated/prisma/client';
import { GamificationService, POINTS } from '../gamification/gamification.service';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Semaphore } from '../ai/resilience';
import { mayTease } from '../predictions/tease';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import { PREVIEW, previewJpeg } from './post-preview';
import { postRef, postRefSelect, VISIBLE_POST } from './post-refs';

export const postInclude = {
  author: { include: userSummaryInclude },
  project: {
    include: {
      thumbnail: true,
      output: true,
      // The friend whose fan is in the finished video, while they are happy to be.
      fanInvites: { where: { status: 'ACCEPTED', renderedAt: { not: null }, friend: { deletedAt: null, suspendedAt: null } }, take: 1, include: { friend: { include: userSummaryInclude } } },
    },
  },
  community: { select: { id: true, slug: true, name: true } },
  fixture: { select: { id: true, homeName: true, awayName: true, kickoffAt: true, status: true, homeClubId: true, awayClubId: true } },
  replyTo: { select: postRefSelect },
  forUser: { include: userSummaryInclude },
} satisfies Prisma.PostInclude;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
export type PostRow = Prisma.PostGetPayload<{ include: typeof postInclude }>;

/** Only what feed ranking reads; full rows are loaded for the visible page. */
const scoreSelect = {
  id: true,
  authorId: true,
  createdAt: true,
  reactionCount: true,
  commentCount: true,
  shareCount: true,
  communityId: true,
  author: { select: { displayName: true, preference: { select: { favoriteClubId: true } } } },
  project: { select: { clubId: true, rivalClubId: true } },
  community: { select: { name: true } },
  fixture: { select: { homeClubId: true, awayClubId: true, kickoffAt: true } },
} satisfies Prisma.PostSelect;
type ScoreRow = Prisma.PostGetPayload<{ select: typeof scoreSelect }>;
/** How stale the shared top-of-the-site candidates may be. New posts by this process clear it at once. */
const CANDIDATE_TTL_MS = 15_000;
/** Feed window, and how many posts each candidate source contributes. */
const FEED_WINDOW_DAYS = 21;
const GLOBAL_CANDIDATES = 300;
const PER_SOURCE = 60;
/** A ranked feed is saved for paging: opening the feed ranks it, scrolling reads the saved order. */
const SNAPSHOT_SIZE = 300;
/** Posts from people a fan follows age more slowly (score halves in ~24 h instead of ~10 h)… */
const FOLLOWED_DECAY_HOURS = 24;
const DECAY_HOURS = 10;
/** …and their latest ones, up to this many from the last 48 h, always make the ranked list. */
const FOLLOWED_RESERVE = 30;
const FOLLOWED_RESERVE_MS = 48 * 3600000;
const SNAPSHOT_TTL_SEC = 600;
const PAGE_SIZE = 15;
type RankedTab = 'for_you' | 'trending';
interface Snapshot {
  key: string;
  ids: string[];
  reasons: (string | null)[];
}

const AUTO_HIDE_REPORTS = 3;
/** A back-and-forth is shown up to this many posts before and after the one opened. */
const LINE_REACH = 30;
const OTHER_ANSWERS = 12;
/** How long a post waits under "Your turn", and how many are shown. */
const TURN_DAYS = 7;
const TURNS_SHOWN = 3;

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
    private readonly redis: RedisService,
  ) {}

  async dto(p: PostRow, viewerId: string | null, reason: string | null = null): Promise<PostDto> {
    return (await this.dtoMany([p], viewerId, reason === null ? undefined : new Map([[p.id, reason]])))[0]!;
  }

  /**
   * Builds many post DTOs with three queries in total (reaction counts, the
   * viewer's own reactions, how many answers), instead of three per post.
   */
  async dtoMany(rows: PostRow[], viewerId: string | null, reasons?: Map<string, string | null>): Promise<PostDto[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [grouped, mine, answers] = await Promise.all([
      this.prisma.reaction.groupBy({ by: ['postId', 'kind'], where: { postId: { in: ids } }, _count: true }),
      viewerId ? this.prisma.reaction.findMany({ where: { userId: viewerId, postId: { in: ids } }, select: { postId: true, kind: true } }) : Promise.resolve([]),
      this.prisma.post.groupBy({ by: ['replyToId'], where: { replyToId: { in: ids }, ...VISIBLE_POST }, _count: true }),
    ]);
    const counts = new Map<string, Record<ReactionKind, number>>();
    for (const id of ids) counts.set(id, Object.fromEntries(REACTION_KINDS.map((k) => [k, 0])) as Record<ReactionKind, number>);
    for (const g of grouped) {
      const c = counts.get(g.postId);
      if (c && g.kind in c) c[g.kind as ReactionKind] = g._count;
    }
    const answerCount = new Map(answers.map((a) => [a.replyToId, a._count]));
    const myKind = new Map(mine.map((m) => [m.postId, m.kind as ReactionKind]));
    return Promise.all(
      rows.map(async (p) => ({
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
                clubId: p.project.clubId,
                rivalClubId: p.project.rivalClubId,
                friend: p.project.fanInvites[0]?.friend ? await userSummary(p.project.fanInvites[0].friend, this.media) : null,
              }
            : null,
        community: p.community,
        fixture: p.fixture ? { id: p.fixture.id, homeName: p.fixture.homeName, awayName: p.fixture.awayName, kickoffAt: p.fixture.kickoffAt.toISOString(), status: p.fixture.status } : null,
        reactions: counts.get(p.id)!,
        myReaction: myKind.get(p.id) ?? null,
        commentCount: p.commentCount,
        shareCount: p.shareCount,
        replyTo: await postRef(p.replyTo, this.media),
        replyCount: answerCount.get(p.id) ?? 0,
        // Who it is for stays between the two of them.
        sentTo: p.forUser && !p.replyToId && !p.forUser.deletedAt && viewerId && [p.authorId, p.forUserId].includes(viewerId) ? await userSummary(p.forUser, this.media) : null,
        forYou: !!viewerId && viewerId === p.forUserId,
        createdAt: p.createdAt.toISOString(),
        isMine: viewerId === p.authorId,
        reason: reasons?.get(p.id) ?? null,
      })),
    );
  }

  /** Drawn link previews (at most 200, about 100 KB each), two drawn at a time. */
  private readonly previews = new Map<string, Buffer>();
  private readonly drawing = new Semaphore(2);

  private visible(): Prisma.PostWhereInput {
    return VISIBLE_POST;
  }

  async create(userId: string, input: CreatePostInput): Promise<PostDto> {
    const mod = await this.moderation.assertAllowed(input.body, { surface: 'post' });
    let projectClubId: string | null = null;
    let answersId: string | null = null;
    let teasedId: string | null = null;
    if (input.projectId) {
      const project = await this.prisma.contentProject.findUnique({ where: { id: input.projectId } });
      if (!project || project.deletedAt || project.ownerId !== userId) throw notFound('That creation');
      if (project.kind === 'VIDEO' && project.status !== 'RENDERED') throw badRequest('Render your video before publishing it.');
      if (project.status === 'DRAFT' || project.status === 'GENERATING' || project.status === 'FAILED') throw badRequest('That creation is not ready to publish yet.');
      projectClubId = project.clubId;
      if (input.asReply !== false) answersId = project.replyToId;
      // About a friend who came last in a prediction league: it goes to them, and only while they are fine with it.
      if (project.teaseFriendId) {
        if (!(await mayTease(this.prisma, { leagueId: project.teaseLeagueId, userId, friendId: project.teaseFriendId })))
          throw new AppError(409, 'tease_ended', 'This video is about a friend who has left the league or no longer wants videos about them, so it can’t be posted here.');
        teasedId = project.teaseFriendId;
      }
    }
    // What it answers, if that can still be seen. (Nobody answers themselves: a video made as a visitor may turn out to answer their own.)
    const answered = answersId ? await this.prisma.post.findFirst({ where: { id: answersId, ...this.visible(), authorId: { not: userId } }, select: { id: true, authorId: true } }) : null;
    if (input.sendToId && !teasedId && !answered) await this.assertMaySendTo(userId, input.sendToId);
    const sendToId = teasedId ?? input.sendToId ?? null;
    if (input.communityId) {
      const member = await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: input.communityId, userId } } });
      if (!member) throw forbidden('Join the community before posting in it.');
    }
    if (input.fixtureId && !(await this.prisma.fixture.findUnique({ where: { id: input.fixtureId } }))) throw badRequest('Unknown match.');

    const post = await this.prisma.$transaction(async (tx) => {
      // Whose turn it is: the fan it answers, the friend it is sent to, or the friend whose fan is in it.
      const star = answered || sendToId || !input.projectId ? null : await tx.fanInvite.findFirst({ where: { ...postInclude.project.include.fanInvites.where, projectId: input.projectId }, select: { friendId: true } });
      const p = await tx.post.create({
        data: {
          authorId: userId,
          body: input.body,
          language: input.language as Language,
          projectId: input.projectId ?? null,
          communityId: input.communityId ?? null,
          fixtureId: input.fixtureId ?? null,
          replyToId: answered?.id ?? null,
          forUserId: answered?.authorId ?? sendToId ?? star?.friendId ?? null,
        },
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
    this.candidateCache = null; // the author should see their post in For you straight away
    // The fan it answers, or the friend it was made for, hears of it (once for each creation, however often it is posted).
    const told = answered ? { key: 'banter_answer' as const, userId: answered.authorId } : sendToId ? { key: 'banter_sent' as const, userId: sendToId } : null;
    if (told)
      await this.notifications.create({
        userId: told.userId,
        type: 'reply',
        message: { key: told.key, actor: post.author.displayName, kind: post.project?.kind ?? 'TEXT', title: post.project?.title ?? clip(post.body, 120) },
        href: `/p/${post.id}`,
        actorId: userId,
        dedupeKey: `${told.key}:${answered?.id ?? told.userId}:${post.projectId ?? post.id}`,
      });
    // A friend whose fan is in the video hears where it went.
    const friend = post.project?.fanInvites[0]?.friend;
    if (friend && friend.id !== told?.userId) await this.notifications.create({ userId: friend.id, type: 'fan', message: { key: 'fan_posted', actor: post.author.displayName, title: post.project!.title }, href: `/p/${post.id}`, actorId: userId, dedupeKey: `fan-posted:${post.id}` });
    return this.dto(post, userId);
  }

  async get(id: string, viewerId: string | null) {
    const p = await this.prisma.post.findFirst({ where: { id, ...this.visible() }, include: postInclude });
    if (!p) throw notFound('That post');
    return this.dto(p, viewerId);
  }

  /** Only someone who follows the author can be sent something: following is how they said they want to hear from them, and unfollowing ends it. */
  private async assertMaySendTo(userId: string, friendId: string) {
    const follow = await this.prisma.follow.findFirst({ where: { followerId: friendId, followingId: userId, follower: { deletedAt: null, suspendedAt: null, guest: false } }, select: { followerId: true } });
    if (!follow) throw new AppError(403, 'not_a_follower', 'You can only send it to someone who follows you.');
  }

  /* ------------------------------------------------------- back and forth */

  /**
   * The exchange a post is part of. Upwards: what it answers, and what that answered. Downwards, one
   * answer at a time: the one from the fan whose turn it was, else the most liked. Hidden and removed
   * posts are left out, and the line stops there.
   */
  async banter(id: string, viewerId: string | null): Promise<BanterDto> {
    const seen = (p: string) => Prisma.raw(`${p}.status = 'PUBLISHED' AND ${p}."deletedAt" IS NULL AND EXISTS (SELECT 1 FROM users u WHERE u.id = ${p}."authorId" AND u."deletedAt" IS NULL AND u."suspendedAt" IS NULL)`);
    const [up, down] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; replyToId: string | null }[]>`
        WITH RECURSIVE up AS (
          SELECT p.id, p."replyToId", 0 AS depth FROM posts p WHERE p.id = ${id} AND ${seen('p')}
          UNION ALL
          SELECT q.id, q."replyToId", up.depth + 1 FROM up JOIN posts q ON q.id = up."replyToId" WHERE up.depth < ${LINE_REACH} AND ${seen('q')}
        ) SELECT id, "replyToId" FROM up ORDER BY depth DESC`,
      this.prisma.$queryRaw<{ id: string }[]>`
        WITH RECURSIVE down AS (
          SELECT p.id, p."authorId", p."forUserId" AS turn, 0 AS depth FROM posts p WHERE p.id = ${id}
          UNION ALL
          SELECT r.id, r."authorId", down."authorId", down.depth + 1 FROM down CROSS JOIN LATERAL (
            SELECT q.id, q."authorId" FROM posts q WHERE q."replyToId" = down.id AND ${seen('q')}
            ORDER BY (q."authorId" IS NOT DISTINCT FROM down.turn) DESC, q."reactionCount" DESC, q."createdAt", q.id LIMIT 1
          ) r WHERE down.depth < ${LINE_REACH}
        ) SELECT id FROM down WHERE depth > 0 ORDER BY depth`,
    ]);
    if (!up.length) throw notFound('That post');
    const ids = [...up.map((r) => r.id), ...down.map((r) => r.id)];
    const [inLine, others] = await Promise.all([
      this.prisma.post.findMany({ where: { id: { in: ids }, ...this.visible() }, include: postInclude }),
      this.prisma.post.findMany({ where: { replyToId: id, id: { notIn: ids }, ...this.visible() }, include: postInclude, orderBy: [{ reactionCount: 'desc' }, { createdAt: 'asc' }], take: OTHER_ANSWERS }),
    ]);
    const byId = new Map(inLine.map((r) => [r.id, r]));
    const line = ids.map((x) => byId.get(x)).filter((r): r is PostRow => !!r);
    const dtos = await this.dtoMany([...line, ...others], viewerId);
    return { line: dtos.slice(0, line.length), at: Math.max(0, line.findIndex((r) => r.id === id)), cut: !!up[0]!.replyToId, others: dtos.slice(line.length) };
  }

  /** What friends made for this person, or answered them with, that they haven't answered (or waved away) yet. */
  async turns(userId: string): Promise<PostDto[]> {
    const rows = await this.prisma.post.findMany({
      where: { forUserId: userId, turnPassedAt: null, createdAt: { gte: new Date(Date.now() - TURN_DAYS * 86400000) }, ...this.visible(), replies: { none: { authorId: userId, deletedAt: null } } },
      include: postInclude,
      orderBy: { createdAt: 'desc' },
      take: TURNS_SHOWN,
    });
    return this.dtoMany(rows, userId);
  }

  /** "Not now". */
  async pass(userId: string, id: string) {
    const { count } = await this.prisma.post.updateMany({ where: { id, forUserId: userId }, data: { turnPassedAt: new Date() } });
    if (!count) throw notFound('That post');
    return { ok: true };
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
    const { count } = await this.prisma.post.updateMany({ where: { id, ...this.visible() }, data: { shareCount: { increment: 1 } } });
    if (!count) throw notFound('That post');
    const p = await this.prisma.post.findUniqueOrThrow({ where: { id }, select: { shareCount: true } });
    return { shareCount: p.shareCount, path: `/p/${id}` };
  }

  /** What a link to the post shows in other apps. Same rule as the page itself: a hidden or removed post has none. */
  async preview(id: string): Promise<PostPreviewDto> {
    const p = await this.previewRow(id);
    const project = p.project && !p.project.deletedAt ? p.project : null;
    const name = p.author.displayName;
    const text = p.body.replace(/\s+/g, ' ').trim();
    const by = p.language === 'am' ? `${name} በSceneAi ላይ` : `${name} on SceneAi`;
    return {
      title: project?.title ?? by,
      description: text ? clip(text, 200) : by,
      language: p.language,
      image: `/api/posts/${p.id}/preview.jpg?v=${this.previewAsset(p)?.id ?? 'text'}`,
      ...PREVIEW,
      indexable: p.author.preference?.profileVisibility !== 'followers',
    };
  }

  private async previewRow(id: string) {
    const p = await this.prisma.post.findFirst({ where: { id, ...this.visible() }, include: { author: { select: { displayName: true, preference: { select: { profileVisibility: true } } } }, project: { include: { thumbnail: true, output: true } } } });
    if (!p) throw notFound('That post');
    return p;
  }

  private previewAsset(p: { project: { kind: string; deletedAt: Date | null; thumbnail: MediaAsset | null; output: MediaAsset | null } | null }): MediaAsset | null {
    if (!p.project || p.project.deletedAt) return null;
    return [p.project.output, p.project.thumbnail].find((a) => a && !a.deletedAt && a.kind === 'IMAGE') ?? null;
  }

  /** The preview's picture. The post is checked on every request; only the drawing is kept in memory. */
  async previewImage(id: string): Promise<Buffer> {
    const p = await this.previewRow(id);
    const asset = this.previewAsset(p);
    const text = p.body.trim() || (p.project && !p.project.deletedAt ? p.project.title : '') || 'SceneAi';
    const key = `${id}:${asset?.id ?? `${text}|${p.author.displayName}`}`;
    const kept = this.previews.get(key);
    if (kept) return kept;
    const image = asset ? await this.media.read(asset).catch(() => null) : null;
    const jpeg = await this.drawing.run(() => previewJpeg({ image, video: p.project?.kind === 'VIDEO', text, author: p.author.displayName }));
    if (this.previews.size >= 200) this.previews.delete(this.previews.keys().next().value!);
    this.previews.set(key, jpeg);
    return jpeg;
  }

  /* ----------------------------------------------------------- reactions */

  async react(userId: string, postId: string, kind: ReactionKind) {
    const post = await this.prisma.post.findFirst({ where: { id: postId, ...this.visible() } });
    if (!post) throw notFound('That post');
    const created = await this.prisma.$transaction(async (tx) => {
      // Atomic insert-or-nothing: two taps at once can't both insert (or 409).
      const inserted = await tx.reaction.createMany({ data: [{ postId, userId, kind }], skipDuplicates: true });
      if (inserted.count === 0) {
        await tx.reaction.update({ where: { postId_userId: { postId, userId } }, data: { kind } });
        return false;
      }
      await tx.post.update({ where: { id: postId }, data: { reactionCount: { increment: 1 } } });
      if (post.authorId !== userId) {
        await this.gamification.award({ userId: post.authorId, kind: 'reaction_received', points: POINTS.reaction_received, refType: 'reaction', refId: `${postId}:${userId}` }, tx);
      }
      return true;
    });
    if (created && post.authorId !== userId) {
      const actor = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await this.notifications.create({ userId: post.authorId, type: 'reaction', message: { key: 'reaction', actor: actor.displayName }, href: `/p/${postId}`, actorId: userId, dedupeKey: `reaction:${postId}:${userId}` });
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
      await this.notifications.create({ userId: post.authorId, type: 'comment', message: { key: 'comment', actor: c.author.displayName, comment: body.slice(0, 120) }, href: `/p/${postId}`, actorId: userId });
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
  score(p: ScoreRow, v: Viewer | null, now = Date.now()): { score: number; reason: string | null } {
    const ageH = Math.max(0, (now - p.createdAt.getTime()) / 3600000);
    const engagement = Math.log1p(p.reactionCount + p.commentCount * 2 + p.shareCount * 3);
    let affinity = 0;
    let reason: string | null = engagement > 2.5 ? 'Trending' : null;
    const bump = (n: number, r: string) => {
      affinity += n;
      if (n >= 1.5 && (!reason || reason === 'Trending')) reason = r;
    };
    const followed = !!v?.following.has(p.authorId);
    if (v) {
      const authorClub = p.author.preference?.favoriteClubId ?? null;
      const projectClubs = [p.project?.clubId, p.project?.rivalClubId].filter(Boolean) as string[];
      const fixtureClubs = [p.fixture?.homeClubId, p.fixture?.awayClubId].filter(Boolean) as string[];
      if (followed) bump(2.5, `You follow ${p.author.displayName}`);
      if (p.communityId && v.communities.has(p.communityId)) bump(1.6, `From ${p.community?.name}`);
      if (v.clubId && authorClub === v.clubId) bump(2, 'From fans of your club');
      if (v.clubId && projectClubs.includes(v.clubId)) bump(1.6, 'About your club');
      if ([...projectClubs, authorClub].some((c) => c && v.rivalIds.has(c))) bump(1.5, 'Rivalry banter');
      if (v.clubId && fixtureClubs.includes(v.clubId)) bump(1.2, 'Your matchday');
    }
    if (p.fixture && Math.abs(p.fixture.kickoffAt.getTime() - now) < 36 * 3600000) bump(1.2, 'Derby day');
    const freshness = 1 / (1 + ageH / (followed ? FOLLOWED_DECAY_HOURS : DECAY_HOURS)) ** 1.3;
    return { score: (1 + engagement + affinity) * freshness, reason };
  }

  private candidateCache: { at: number; rows: ScoreRow[] } | null = null;
  private candidateLoad: Promise<ScoreRow[]> | null = null;

  /**
   * The best posts site-wide by the stored hot score (an index scan), plus posts
   * tied to a match within 36 hours. Shared by every viewer and cached per
   * process for CANDIDATE_TTL_MS; concurrent misses share one query. Counts
   * here only steer ranking; DTOs read live counts.
   */
  private async globalCandidates(): Promise<ScoreRow[]> {
    if (this.candidateCache && Date.now() - this.candidateCache.at < CANDIDATE_TTL_MS) return this.candidateCache.rows;
    this.candidateLoad ??= (async () => {
      const since = new Date(Date.now() - FEED_WINDOW_DAYS * 86400000);
      const near = { gte: new Date(Date.now() - 36 * 3600000), lte: new Date(Date.now() + 36 * 3600000) };
      const [top, matchday] = await Promise.all([
        this.prisma.post.findMany({ where: { ...this.visible(), createdAt: { gte: since } }, select: scoreSelect, orderBy: { hotScore: 'desc' }, take: GLOBAL_CANDIDATES }),
        this.prisma.post.findMany({ where: { ...this.visible(), createdAt: { gte: since }, fixture: { kickoffAt: near } }, select: scoreSelect, orderBy: { createdAt: 'desc' }, take: PER_SOURCE }),
      ]);
      const seen = new Set(top.map((p) => p.id));
      const rows = [...top, ...matchday.filter((p) => !seen.has(p.id))];
      this.candidateCache = { at: Date.now(), rows };
      return rows;
    })().finally(() => {
      this.candidateLoad = null;
    });
    return this.candidateLoad;
  }

  /** Small per-process cache with one in-flight load per key (shared candidate sources, score rows). */
  private sourceCache = new Map<string, { at: number; value: Promise<string[]> }>();
  private cachedSource(key: string, load: () => Promise<string[]>): Promise<string[]> {
    const hit = this.sourceCache.get(key);
    if (hit && Date.now() - hit.at < CANDIDATE_TTL_MS) return hit.value;
    if (this.sourceCache.size > 2000) this.sourceCache.clear();
    const value = load().catch((err) => {
      this.sourceCache.delete(key);
      throw err;
    });
    this.sourceCache.set(key, { at: Date.now(), value });
    return value;
  }

  private ids(from: Prisma.Sql, where: Prisma.Sql, limit = PER_SOURCE) {
    const since = new Date(Date.now() - FEED_WINDOW_DAYS * 86400000);
    return Prisma.sql`(SELECT p.id FROM ${from} WHERE ${where} AND p.status = 'PUBLISHED' AND p."deletedAt" IS NULL AND p."createdAt" >= ${since} ORDER BY p."createdAt" DESC LIMIT ${limit})`;
  }

  private async runIds(branches: Prisma.Sql[]): Promise<string[]> {
    if (!branches.length) return [];
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT DISTINCT id FROM (${Prisma.join(branches, ' UNION ALL ')}) c`);
    return rows.map((r) => r.id);
  }

  /**
   * Per-club sources, the same for every fan of that club, so cached and shared:
   * posts by its fans and posts made about it (a club or rival in the creation).
   */
  private clubSource(clubId: string, limit: number) {
    return this.cachedSource(`club:${clubId}:${limit}`, () =>
      this.runIds([
        this.ids(Prisma.sql`posts p JOIN user_preferences up ON up."userId" = p."authorId"`, Prisma.sql`up."favoriteClubId" = ${clubId}`, limit),
        // Projects first (indexed by club), then their posts: cheap even when few posts match.
        this.ids(
          Prisma.sql`posts p`,
          Prisma.sql`p."projectId" = ANY(ARRAY(SELECT id FROM content_projects WHERE "clubId" = ${clubId} OR "rivalClubId" = ${clubId}))`,
          limit,
        ),
      ]),
    );
  }

  /**
   * Posts this viewer is likely to care about however old they are within the
   * window: their own recent posts, people they follow, their communities, and
   * posts by and about fans of their club and rivals. Each source is one indexed
   * query capped at PER_SOURCE, newest first.
   */
  private async personalCandidateIds(v: Viewer): Promise<string[]> {
    const following = [...v.following];
    const communities = [...v.communities];
    const own = this.ids(Prisma.sql`posts p`, Prisma.sql`p."authorId" = ${v.id} AND p."createdAt" >= ${new Date(Date.now() - 86400000)}`, 10);
    const mine = [own];
    if (following.length) mine.push(this.ids(Prisma.sql`posts p`, Prisma.sql`p."authorId" = ANY(${following}::text[])`));
    if (communities.length) mine.push(this.ids(Prisma.sql`posts p`, Prisma.sql`p."communityId" = ANY(${communities}::text[])`));
    const lists = await Promise.all([
      this.runIds(mine),
      ...(v.clubId ? [this.clubSource(v.clubId, PER_SOURCE)] : []),
      ...[...v.rivalIds].map((r) => this.clubSource(r, PER_SOURCE / 2)),
    ]);
    return [...new Set(lists.flat())];
  }

  /** Score rows by id, reused across viewers for CANDIDATE_TTL_MS. */
  private scoreRows = new Map<string, { at: number; row: ScoreRow }>();
  private async scoreRowsFor(ids: string[]): Promise<ScoreRow[]> {
    const now = Date.now();
    const out: ScoreRow[] = [];
    const missing: string[] = [];
    for (const id of ids) {
      const hit = this.scoreRows.get(id);
      if (hit && now - hit.at < CANDIDATE_TTL_MS) out.push(hit.row);
      else missing.push(id);
    }
    if (missing.length) {
      if (this.scoreRows.size > 20000) this.scoreRows.clear();
      const rows = await this.prisma.post.findMany({ where: { id: { in: missing }, ...this.visible() }, select: scoreSelect });
      for (const row of rows) this.scoreRows.set(row.id, { at: now, row });
      out.push(...rows);
    }
    return out;
  }

  /** Candidates for one viewer: the shared global set plus their personal ones. */
  private async candidatesFor(v: Viewer | null): Promise<ScoreRow[]> {
    const global = await this.globalCandidates();
    if (!v) return global;
    const have = new Set(global.map((p) => p.id));
    const missing = (await this.personalCandidateIds(v)).filter((id) => !have.has(id));
    if (!missing.length) return global;
    return [...global, ...(await this.scoreRowsFor(missing))];
  }

  /** Signed-out visitors all see the same ranking: one saved copy per process and tab, refreshed like the candidates. */
  private anonSnapshots = new Map<RankedTab, { at: number; snap: Promise<Snapshot> }>();

  /**
   * Ranks a tab and saves the order for paging. A signed-in fan has one saved
   * order per tab (opening the feed again replaces it), so refreshing can't pile
   * up copies in Redis; signed-out visitors share one per process.
   */
  private async rank(viewerId: string | null, tab: RankedTab): Promise<Snapshot> {
    if (!viewerId) {
      const hit = this.anonSnapshots.get(tab);
      if (hit && Date.now() - hit.at < CANDIDATE_TTL_MS) return hit.snap;
      const snap = this.computeRanking(null, tab).then(async (s) => {
        await this.redis.client.set(`feed:snap:anon:${tab}:${s.key}`, JSON.stringify(s), 'EX', SNAPSHOT_TTL_SEC).catch(() => undefined);
        return s;
      });
      snap.catch(() => this.anonSnapshots.delete(tab));
      this.anonSnapshots.set(tab, { at: Date.now(), snap });
      return snap;
    }
    const snap = await this.computeRanking(await this.viewer(viewerId), tab);
    await this.redis.client.set(this.snapshotKey(viewerId, tab), JSON.stringify(snap), 'EX', SNAPSHOT_TTL_SEC).catch(() => undefined);
    return snap;
  }

  private async computeRanking(v: Viewer | null, tab: RankedTab): Promise<Snapshot> {
    const candidates = tab === 'trending' ? await this.globalCandidates() : await this.candidatesFor(v);
    const now = Date.now();
    const scored = candidates
      .map((p) => {
        const s =
          tab === 'trending'
            ? { score: Math.log1p(p.reactionCount + p.commentCount * 2 + p.shareCount * 3) / (1 + (now - p.createdAt.getTime()) / 3600000 / 24), reason: 'Trending' }
            : this.score(p, v, now);
        return { p, ...s };
      })
      .sort((a, b) => b.score - a.score);
    const top = scored.slice(0, SNAPSHOT_SIZE + 50);
    // Diversity: avoid the same author twice in a row.
    const ordered: typeof scored = [];
    const pool = [...top];
    while (pool.length && ordered.length < SNAPSHOT_SIZE) {
      const prev = ordered[ordered.length - 1];
      const idx = pool.findIndex((x) => !prev || x.p.authorId !== prev.p.authorId);
      ordered.push(pool.splice(idx < 0 ? 0 : idx, 1)[0]!);
    }
    if (v && tab === 'for_you') this.keepFollowed(ordered, scored, v, now);
    return { key: randomBytes(6).toString('base64url'), ids: ordered.map((x) => x.p.id), reasons: ordered.map((x) => x.reason) };
  }

  /**
   * A busy site can push even a recent post from someone the fan follows below the
   * cut. Their latest ones (last 48 h, up to FOLLOWED_RESERVE) always get in: each
   * missing one replaces the lowest-ranked post that isn't from someone they
   * follow, at the place its own score puts it.
   */
  private keepFollowed<T extends { p: ScoreRow; score: number }>(ordered: T[], scored: T[], v: Viewer, now: number) {
    const included = new Set(ordered.map((x) => x.p.id));
    const missing = scored
      .filter((x) => v.following.has(x.p.authorId) && now - x.p.createdAt.getTime() < FOLLOWED_RESERVE_MS)
      .sort((a, b) => b.p.createdAt.getTime() - a.p.createdAt.getTime())
      .slice(0, FOLLOWED_RESERVE)
      .filter((x) => !included.has(x.p.id));
    for (const m of missing) {
      if (ordered.length >= SNAPSHOT_SIZE) {
        let drop = -1;
        for (let i = ordered.length - 1; i >= 0; i--) {
          if (!v.following.has(ordered[i]!.p.authorId)) {
            drop = i;
            break;
          }
        }
        if (drop < 0) return; // the whole list is already from people they follow
        ordered.splice(drop, 1);
      }
      const at = ordered.findIndex((x) => x.score < m.score);
      ordered.splice(at < 0 ? ordered.length : at, 0, m);
    }
  }

  /** Where a signed-in fan's saved order lives; per fan, so one fan can't page through another's. */
  private snapshotKey(viewerId: string, tab: RankedTab) {
    return `feed:snap:${viewerId}:${tab}`;
  }

  /** The saved order a cursor refers to, if it still exists. */
  private async savedRanking(viewerId: string | null, tab: RankedTab, key: string): Promise<Snapshot | null> {
    const raw = await this.redis.client.get(viewerId ? this.snapshotKey(viewerId, tab) : `feed:snap:anon:${tab}:${key}`).catch(() => null);
    if (!raw) return null;
    const snap = JSON.parse(raw) as Snapshot;
    // The fan opened the feed again since (a newer order replaced this one).
    return snap.key === key ? snap : null;
  }

  async feed(viewerId: string | null, tab: 'for_you' | 'following' | 'latest' | 'trending', cursor: string | undefined): Promise<Paginated<PostDto>> {
    if (tab === 'latest' || tab === 'following') {
      const v = tab === 'following' && viewerId ? await this.viewer(viewerId) : null;
      const offset = Math.max(0, Number(cursor ?? 0) || 0);
      const where: Prisma.PostWhereInput = { ...this.visible(), createdAt: { gte: new Date(Date.now() - FEED_WINDOW_DAYS * 86400000) } };
      if (tab === 'following') {
        if (!v) return { items: [], nextCursor: null };
        where.authorId = { in: [...v.following] };
      }
      const rows = await this.prisma.post.findMany({ where, include: postInclude, orderBy: { createdAt: 'desc' }, skip: offset, take: PAGE_SIZE + 1 });
      const items = await this.dtoMany(rows.slice(0, PAGE_SIZE), viewerId);
      return { items, nextCursor: rows.length > PAGE_SIZE ? String(offset + PAGE_SIZE) : null };
    }

    // Ranked tabs. Cursor "<snapshot>.<offset>" pages through the order saved when the feed
    // was opened, so scrolling never repeats or skips posts and works across API processes.
    // A missing or expired snapshot (or an old numeric cursor) ranks afresh.
    const [key, rawOffset] = cursor?.includes('.') ? cursor.split('.', 2) : [null, cursor];
    const offset = Math.max(0, Number(rawOffset ?? 0) || 0);
    // The fan's follows, clubs and communities are only read when ranking, not for every page.
    const ranked = (key && offset > 0 ? await this.savedRanking(viewerId, tab, key) : null) ?? (await this.rank(viewerId, tab));
    const ids = ranked.ids.slice(offset, offset + PAGE_SIZE);
    // Re-check visibility on every page: the saved order may be minutes old, but a
    // hidden or deleted post must drop out of the feed immediately.
    const full = new Map((await this.prisma.post.findMany({ where: { id: { in: ids }, ...this.visible() }, include: postInclude })).map((r) => [r.id, r]));
    const rows = ids.map((id) => full.get(id)).filter((r): r is PostRow => !!r);
    const reasons = new Map(ids.map((id, i) => [id, ranked.reasons[offset + i] ?? null]));
    return {
      items: await this.dtoMany(rows, viewerId, reasons),
      nextCursor: offset + PAGE_SIZE < ranked.ids.length ? `${ranked.key}.${offset + PAGE_SIZE}` : null,
    };
  }

  async byUser(username: string, viewerId: string | null, cursor?: string): Promise<Paginated<PostDto>> {
    const u = await this.prisma.user.findUnique({ where: { username: username.toLowerCase(), guest: false }, include: { preference: true } });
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
    return { items: await this.dtoMany(rows.slice(0, 12), viewerId), nextCursor: rows.length > 12 ? rows[11]!.id : null };
  }

  async byCommunity(communityId: string, viewerId: string | null, cursor?: string): Promise<Paginated<PostDto>> {
    const rows = await this.prisma.post.findMany({
      where: { communityId, ...this.visible() },
      include: postInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 16,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { items: await this.dtoMany(rows.slice(0, 15), viewerId), nextCursor: rows.length > 15 ? rows[14]!.id : null };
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
    return this.dtoMany(rows, viewerId);
  }
}
