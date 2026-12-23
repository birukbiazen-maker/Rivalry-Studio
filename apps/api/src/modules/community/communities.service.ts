import { Injectable } from '@nestjs/common';
import type { CommunityDto, UserSummaryDto } from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { clubDto, clubInclude } from '../football/club.mapper';
import { GamificationService } from '../gamification/gamification.service';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';

const include = { club: { include: clubInclude } } satisfies Prisma.CommunityInclude;
type Row = Prisma.CommunityGetPayload<{ include: typeof include }>;

@Injectable()
export class CommunitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly moderation: ModerationService,
    private readonly gamification: GamificationService,
    private readonly audit: AuditService,
  ) {}

  private async dto(c: Row, viewerId: string | null): Promise<CommunityDto> {
    const membership = viewerId ? await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: c.id, userId: viewerId } } }) : null;
    return {
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      club: c.club ? clubDto(c.club) : null,
      visibility: c.visibility as 'public' | 'private',
      memberCount: c.memberCount,
      postCount: c.postCount,
      isMember: !!membership,
      myRole: membership?.role ?? null,
      coverColor: c.coverColor,
      createdAt: c.createdAt.toISOString(),
    };
  }

  async list(viewerId: string | null, q: { clubId?: string; search?: string; mine?: boolean }) {
    const where: Prisma.CommunityWhereInput = { deletedAt: null };
    if (q.clubId) where.clubId = q.clubId;
    if (q.search) where.OR = [{ name: { contains: q.search.slice(0, 60), mode: 'insensitive' } }, { description: { contains: q.search.slice(0, 60), mode: 'insensitive' } }];
    if (q.mine) {
      if (!viewerId) return [];
      where.members = { some: { userId: viewerId } };
    } else {
      // Private communities are discoverable only by their members.
      where.AND = [{ OR: [{ visibility: 'public' }, ...(viewerId ? [{ members: { some: { userId: viewerId } } }] : [])] }];
    }
    const rows = await this.prisma.community.findMany({ where, include, orderBy: [{ memberCount: 'desc' }, { createdAt: 'asc' }], take: 60 });
    return Promise.all(rows.map((r) => this.dto(r, viewerId)));
  }

  async bySlug(slug: string, viewerId: string | null) {
    const c = await this.prisma.community.findUnique({ where: { slug }, include });
    if (!c || c.deletedAt) throw notFound('That community');
    if (c.visibility === 'private') {
      const m = viewerId ? await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: c.id, userId: viewerId } } }) : null;
      if (!m) throw notFound('That community');
    }
    return this.dto(c, viewerId);
  }

  async create(userId: string, input: { name: string; slug: string; description: string; clubId: string | null; visibility: 'public' | 'private' }) {
    await this.moderation.assertAllowed(`${input.name}\n${input.description}`, { surface: 'community' });
    const owned = await this.prisma.community.count({ where: { ownerId: userId, deletedAt: null } });
    if (owned >= 5) throw badRequest('You can run up to 5 communities.');
    let cover = '#0E5C3A';
    if (input.clubId) {
      const club = await this.prisma.club.findUnique({ where: { id: input.clubId } });
      if (!club) throw badRequest('Unknown club.');
      cover = club.primaryColor;
    }
    try {
      const c = await this.prisma.community.create({
        data: { ...input, ownerId: userId, coverColor: cover, memberCount: 1, members: { create: { userId, role: 'OWNER' } } },
        include,
      });
      await this.gamification.awardBadge(userId, 'community_builder', c.id);
      await this.audit.log({ actorId: userId, action: 'community.created', targetType: 'community', targetId: c.id });
      return this.dto(c, userId);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('That community address is taken. Try another.', 'slug_taken');
      throw err;
    }
  }

  async join(userId: string, slug: string) {
    const c = await this.prisma.community.findUnique({ where: { slug } });
    if (!c || c.deletedAt) throw notFound('That community');
    if (c.visibility === 'private') throw forbidden('This community is invite-only.');
    const created = await this.prisma.communityMember.createMany({ data: [{ communityId: c.id, userId }], skipDuplicates: true });
    if (created.count) await this.prisma.community.update({ where: { id: c.id }, data: { memberCount: { increment: 1 } } });
    return this.bySlug(slug, userId);
  }

  async leave(userId: string, slug: string) {
    const c = await this.prisma.community.findUnique({ where: { slug } });
    if (!c) throw notFound('That community');
    if (c.ownerId === userId) throw badRequest('Owners cannot leave their own community.');
    const deleted = await this.prisma.communityMember.deleteMany({ where: { communityId: c.id, userId } });
    if (deleted.count) await this.prisma.community.update({ where: { id: c.id }, data: { memberCount: { decrement: 1 } } });
    return this.bySlug(slug, userId).catch(() => ({ ok: true }));
  }

  async members(slug: string, viewerId: string | null): Promise<(UserSummaryDto & { role: string })[]> {
    const c = await this.bySlug(slug, viewerId);
    const rows = await this.prisma.communityMember.findMany({
      where: { communityId: c.id, user: { deletedAt: null } },
      include: { user: { include: userSummaryInclude } },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      take: 100,
    });
    return Promise.all(rows.map(async (m) => ({ ...(await userSummary(m.user, this.media)), role: m.role })));
  }

  async setRole(actorId: string, slug: string, targetUserId: string, role: 'ADMIN' | 'MEMBER') {
    const c = await this.prisma.community.findUnique({ where: { slug } });
    if (!c) throw notFound('That community');
    if (c.ownerId !== actorId) throw forbidden('Only the owner can change admins.');
    await this.prisma.communityMember.update({ where: { communityId_userId: { communityId: c.id, userId: targetUserId } }, data: { role } });
    await this.audit.log({ actorId, action: 'community.role_changed', targetType: 'community', targetId: c.id, metadata: { targetUserId, role } });
    return this.members(slug, actorId);
  }
}
