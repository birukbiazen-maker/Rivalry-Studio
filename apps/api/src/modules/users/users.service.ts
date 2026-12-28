import { Injectable } from '@nestjs/common';
import { fanPortraitSvg, lookBrand, type MeDto, MY_VOICE, type MyFan, type OnboardingInput, parseFan, type ProfileDto, type UpdatePreferencesInput, type UpdateProfileInput, type UserSummaryDto } from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { type Language, Prisma } from '../../generated/prisma/client';
import { ReauthService } from '../auth/reauth.service';
import { telegramLink } from '../telegram/telegram.service';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { clubDto, clubInclude } from '../football/club.mapper';
import { GamificationService } from '../gamification/gamification.service';
import { FormatsService } from '../mashup/formats.service';
import { closeSources } from '../mashup/source-files';
import { MediaService } from '../media/media.service';
import { svgToPng } from '../media/raster';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { FanInvitesService } from '../fans/fan-invites.service';
import { PredictionsService } from '../predictions/predictions.service';
import { ShootoutsService } from '../shootouts/shootouts.service';
import { VoiceProfilesService } from '../voice/voice-profiles.service';
import { userSummary, userSummaryInclude } from './user.mapper';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly credits: CreditsService,
    private readonly plans: PlansService,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
    private readonly gamification: GamificationService,
    private readonly audit: AuditService,
    private readonly voices: VoiceProfilesService,
    private readonly invites: FanInvitesService,
    private readonly reauth: ReauthService,
    private readonly predictions: PredictionsService,
    private readonly shootouts: ShootoutsService,
    private readonly formats: FormatsService,
  ) {}

  async me(userId: string): Promise<MeDto> {
    await this.credits.ensureMonthlyGrant(userId);
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { ...userSummaryInclude, telegram: true, rivalClubs: { include: { club: { include: clubInclude } } } },
    });
    const [summary, eff, balance, unread, pending] = await Promise.all([
      userSummary(u, this.media),
      this.plans.effective(userId),
      this.credits.balance(userId),
      this.notifications.unreadCount(userId),
      this.prisma.emailChange.findFirst({ where: { userId, closedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, select: { newEmail: true } }),
    ]);
    const pref = u.preference;
    return {
      ...summary,
      email: u.guest ? null : u.email,
      hasPassword: !!u.passwordHash,
      telegram: telegramLink(u.telegram),
      role: u.role,
      bio: u.bio,
      country: u.country,
      language: (pref?.language ?? 'en') as MeDto['language'],
      onboarded: !!u.onboardedAt,
      guest: u.guest ? { projectId: await this.guestVideo(userId) } : null,
      emailVerified: !!u.emailVerifiedAt,
      pendingEmail: pending?.newEmail ?? null,
      createdAt: u.createdAt.toISOString(),
      rivalClubs: u.rivalClubs.map((r) => clubDto(r.club)),
      humorStyles: (pref?.humorStyles ?? []) as MeDto['humorStyles'],
      defaultIntensity: (pref?.defaultIntensity ?? 2) as 1 | 2 | 3,
      contentPreferences: pref?.contentPreferences ?? [],
      fan: parseFan(pref?.fan),
      notifications: (pref?.notifications ?? {}) as Record<string, boolean>,
      profileVisibility: (pref?.profileVisibility ?? 'public') as 'public' | 'followers',
      showClubOnProfile: pref?.showClubOnProfile ?? true,
      plan: { code: eff.plan.code, name: eff.plan.name },
      credits: balance,
      unreadNotifications: unread,
    };
  }

  private async assertClubs(favoriteClubId: string | undefined, rivalClubIds: string[] | undefined) {
    const ids = [...(favoriteClubId ? [favoriteClubId] : []), ...(rivalClubIds ?? [])];
    if (!ids.length) return;
    const found = await this.prisma.club.count({ where: { id: { in: ids }, active: true } });
    if (found !== new Set(ids).size) throw badRequest('One of those clubs does not exist.');
    if (favoriteClubId && rivalClubIds?.includes(favoriteClubId)) throw badRequest("Your club can't be its own rival (even on a bad day).");
  }

  async onboard(userId: string, input: OnboardingInput) {
    await this.assertClubs(input.favoriteClubId, input.rivalClubIds);
    await this.prisma.$transaction(async (tx) => {
      await tx.userPreference.upsert({
        where: { userId },
        create: { userId, language: input.language as Language, favoriteClubId: input.favoriteClubId, humorStyles: input.humorStyles, contentPreferences: input.contentPreferences },
        update: { language: input.language as Language, favoriteClubId: input.favoriteClubId, humorStyles: input.humorStyles, contentPreferences: input.contentPreferences },
      });
      await tx.userRivalClub.deleteMany({ where: { userId } });
      await tx.userRivalClub.createMany({ data: input.rivalClubIds.map((clubId) => ({ userId, clubId })) });
      await tx.user.update({ where: { id: userId }, data: { country: input.country, onboardedAt: new Date() } });
      // Auto-join the official supporters' community for their club, if one exists.
      const community = await tx.community.findFirst({ where: { clubId: input.favoriteClubId, deletedAt: null, visibility: 'public' }, orderBy: { memberCount: 'desc' } });
      if (community) {
        const joined = await tx.communityMember.createMany({ data: [{ communityId: community.id, userId }], skipDuplicates: true });
        if (joined.count) await tx.community.update({ where: { id: community.id }, data: { memberCount: { increment: 1 } } });
      }
    });
    await this.gamification.awardBadge(userId, 'loyal_fan', 'onboarding');
    await this.audit.log({ actorId: userId, action: 'user.onboarded', targetType: 'user', targetId: userId });
    return this.me(userId);
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const text = [input.displayName, input.bio].filter(Boolean).join('\n');
    if (text) await this.moderation.assertAllowed(text, { surface: 'profile' });
    if (input.avatarAssetId) {
      const asset = await this.media.usable(input.avatarAssetId, userId);
      if (asset.kind !== 'IMAGE') throw badRequest('Avatar must be an image.');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { displayName: input.displayName, bio: input.bio, country: input.country, avatarAssetId: input.avatarAssetId },
    });
    return this.me(userId);
  }

  async updatePreferences(userId: string, input: UpdatePreferencesInput) {
    const current = await this.prisma.userPreference.findUnique({ where: { userId } });
    if (input.notifications?.email === true) {
      const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerifiedAt: true } });
      if (!u.emailVerifiedAt) throw new AppError(403, 'email_unverified', 'Confirm your email address before turning on email notifications.');
    }
    await this.assertClubs(input.favoriteClubId ?? current?.favoriteClubId ?? undefined, input.rivalClubIds);
    if (input.favoriteClubId && !input.rivalClubIds) {
      const rivals = await this.prisma.userRivalClub.findMany({ where: { userId } });
      if (rivals.some((r) => r.clubId === input.favoriteClubId)) throw badRequest("Your club can't be its own rival.");
    }
    await this.prisma.$transaction(async (tx) => {
      const notifications = input.notifications ? { ...((current?.notifications ?? {}) as Record<string, boolean>), ...input.notifications } : undefined;
      await tx.userPreference.upsert({
        where: { userId },
        create: { userId },
        update: {},
      });
      await tx.userPreference.update({
        where: { userId },
        data: {
          language: input.language as Language | undefined,
          favoriteClubId: input.favoriteClubId,
          humorStyles: input.humorStyles,
          defaultIntensity: input.defaultIntensity,
          contentPreferences: input.contentPreferences,
          notifications,
          profileVisibility: input.profileVisibility,
          showClubOnProfile: input.showClubOnProfile,
        },
      });
      if (input.rivalClubIds) {
        await tx.userRivalClub.deleteMany({ where: { userId } });
        await tx.userRivalClub.createMany({ data: input.rivalClubIds.map((clubId) => ({ userId, clubId })) });
      }
    });
    return this.me(userId);
  }

  /** Saves the person's own fan. Every animated video of theirs stars them from then on (unless a video says otherwise). */
  async saveFan(userId: string, fan: MyFan) {
    if (fan.voice === 'mine') await this.voices.assertUsable(userId, MY_VOICE);
    await this.prisma.userPreference.upsert({ where: { userId }, create: { userId, fan }, update: { fan } });
    return this.me(userId);
  }

  /** Deletes the design, and takes the fan out of friends' videos. */
  async removeFan(userId: string) {
    await this.invites.leaveAll(userId);
    await this.prisma.userPreference.updateMany({ where: { userId }, data: { fan: Prisma.DbNull } });
    return this.me(userId);
  }

  /** Makes a portrait of the saved fan, in their club's colours, the profile picture. */
  async fanAsPhoto(userId: string) {
    const pref = await this.prisma.userPreference.findUnique({ where: { userId }, include: { favoriteClub: true } });
    const fan = parseFan(pref?.fan);
    if (!fan) throw badRequest('Save your fan first.');
    const png = svgToPng(fanPortraitSvg(fan, 512, lookBrand(pref!.favoriteClub, null, 'en').home));
    const asset = await this.media.ingestImageUpload(userId, png, { maxEdge: 512, square: true });
    await this.prisma.user.update({ where: { id: userId }, data: { avatarAssetId: asset.id } });
    return this.me(userId);
  }

  async profile(username: string, viewerId: string | null): Promise<ProfileDto> {
    const u = await this.prisma.user.findUnique({
      where: { username: username.toLowerCase(), guest: false },
      include: {
        ...userSummaryInclude,
        rivalClubs: { include: { club: { include: clubInclude } } },
        badges: { include: { badge: true }, orderBy: { awardedAt: 'desc' } },
        _count: { select: { followers: true, following: true, posts: { where: { deletedAt: null, status: 'PUBLISHED' } } } },
      },
    });
    if (!u || u.deletedAt) throw notFound('That fan');
    const [summary, isFollowing, wins] = await Promise.all([
      userSummary(u, this.media),
      viewerId ? this.prisma.follow.findUnique({ where: { followerId_followingId: { followerId: viewerId, followingId: u.id } } }) : null,
      this.prisma.challengeEntry.count({ where: { userId: u.id, rank: 1 } }),
    ]);
    return {
      ...summary,
      bio: u.bio,
      country: u.country,
      createdAt: u.createdAt.toISOString(),
      rivalClubs: u.preference?.showClubOnProfile === false ? [] : u.rivalClubs.map((r) => clubDto(r.club)),
      stats: { posts: u._count.posts, followers: u._count.followers, following: u._count.following, points: u.points, wins },
      badges: u.badges.map((b) => ({
        code: b.badge.code,
        name: b.badge.name,
        description: b.badge.description,
        tier: b.badge.tier as 'bronze' | 'silver' | 'gold',
        icon: b.badge.icon,
        awardedAt: b.awardedAt.toISOString(),
      })),
      isFollowing: !!isFollowing,
      isMe: viewerId === u.id,
    };
  }

  async follow(userId: string, username: string) {
    const target = await this.prisma.user.findUnique({ where: { username: username.toLowerCase(), guest: false } });
    if (!target || target.deletedAt) throw notFound('That fan');
    if (target.id === userId) throw badRequest("You can't follow yourself — but we admire the confidence.");
    const created = await this.prisma.follow.createMany({ data: [{ followerId: userId, followingId: target.id }], skipDuplicates: true });
    if (created.count) {
      const me = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await this.notifications.create({ userId: target.id, type: 'follow', message: { key: 'follow', actor: me.displayName }, href: `/u/${me.username}`, actorId: userId, dedupeKey: `follow:${userId}:${target.id}` });
    }
    return { following: true };
  }

  async unfollow(userId: string, username: string) {
    const target = await this.prisma.user.findUnique({ where: { username: username.toLowerCase(), guest: false } });
    if (!target) throw notFound('That fan');
    await this.prisma.follow.deleteMany({ where: { followerId: userId, followingId: target.id } });
    return { following: false };
  }

  async connections(username: string, kind: 'followers' | 'following'): Promise<UserSummaryDto[]> {
    const u = await this.prisma.user.findUnique({ where: { username: username.toLowerCase(), guest: false } });
    if (!u) throw notFound('That fan');
    const rows =
      kind === 'followers'
        ? (await this.prisma.follow.findMany({ where: { followingId: u.id }, include: { follower: { include: userSummaryInclude } }, take: 100, orderBy: { createdAt: 'desc' } })).map((r) => r.follower)
        : (await this.prisma.follow.findMany({ where: { followerId: u.id }, include: { following: { include: userSummaryInclude } }, take: 100, orderBy: { createdAt: 'desc' } })).map((r) => r.following);
    return Promise.all(rows.filter((r) => !r.deletedAt).map((r) => userSummary(r, this.media)));
  }

  /** The fans who follow this person, newest first, for choosing who something is for. */
  async myFollowers(userId: string, q: string): Promise<UserSummaryDto[]> {
    const term = q.trim().slice(0, 40);
    const rows = await this.prisma.follow.findMany({
      where: { followingId: userId, follower: { guest: false, deletedAt: null, suspendedAt: null, ...(term ? { OR: [{ username: { contains: term.toLowerCase() } }, { displayName: { contains: term, mode: 'insensitive' } }] } : {}) } },
      include: { follower: { include: userSummaryInclude } },
      orderBy: { createdAt: 'desc' },
      take: 12,
    });
    return Promise.all(rows.map((r) => userSummary(r.follower, this.media)));
  }

  /** The one video a guest is making. */
  private async guestVideo(guestId: string) {
    return (await this.prisma.contentProject.findFirst({ where: { ownerId: guestId, deletedAt: null, status: { not: 'FAILED' } }, orderBy: { createdAt: 'desc' }, select: { id: true } }))?.id ?? null;
  }

  async search(q: string, limit = 12): Promise<UserSummaryDto[]> {
    const term = q.trim().slice(0, 40);
    if (term.length < 2) return [];
    const rows = await this.prisma.user.findMany({
      where: { guest: false, deletedAt: null, suspendedAt: null, OR: [{ username: { contains: term.toLowerCase() } }, { displayName: { contains: term, mode: 'insensitive' } }] },
      include: userSummaryInclude,
      take: limit,
      orderBy: { points: 'desc' },
    });
    return Promise.all(rows.map((r) => userSummary(r, this.media)));
  }

  /** Portable copy of the user's personal data (privacy right of access). */
  async exportData(userId: string) {
    const [user, posts, comments, projects, ledger, payments, fanParts, madeForMe, guesses, predictionLeagues, scriptRatings, shootouts, ownFormats, videoExports] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { preference: true, rivalClubs: true, telegram: true } }),
      this.prisma.post.findMany({ where: { authorId: userId } }),
      this.prisma.comment.findMany({ where: { authorId: userId } }),
      this.prisma.contentProject.findMany({ where: { ownerId: userId }, include: { scenes: true, sources: { orderBy: { order: 'asc' }, select: { type: true, title: true, role: true, status: true, youtubeId: true, channel: true, fileName: true, rightsAt: true, durationMs: true, createdAt: true, moments: { select: { startMs: true, endMs: true, category: true, description: true, transcript: true } } } }, copilotMessages: { orderBy: { seq: 'asc' }, select: { fromCreator: true, text: true, action: true, createdAt: true } } } }),
      this.prisma.creditLedger.findMany({ where: { userId } }),
      this.prisma.paymentTransaction.findMany({ where: { userId }, select: { id: true, provider: true, status: true, amountCents: true, currency: true, description: true, createdAt: true } }),
      this.prisma.fanInvite.findMany({ where: { friendId: userId }, select: { status: true, acceptedAt: true, endedAt: true, project: { select: { title: true, owner: { select: { username: true } } } } } }),
      this.prisma.post.findMany({ where: { forUserId: userId, deletedAt: null }, select: { id: true, createdAt: true, turnPassedAt: true, author: { select: { username: true } } } }),
      this.prisma.prediction.findMany({ where: { userId }, orderBy: { guessedAt: 'asc' }, select: { homeScore: true, awayScore: true, guessedAt: true, fixture: { select: { homeName: true, awayName: true, kickoffAt: true } } } }),
      this.prisma.predictionLeagueMember.findMany({ where: { userId }, select: { joinedAt: true, teasing: true, league: { select: { name: true, ownerId: true } } } }),
      this.prisma.scriptRating.findMany({ where: { job: { userId } }, select: { liked: true, reasons: true, updatedAt: true, job: { select: { projectId: true } } } }),
      this.shootouts.exportFor(userId),
      this.formats.list(userId),
      this.prisma.videoExport.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { target: true, times: true, lastAt: true, url: true, createdAt: true, render: { select: { projectId: true } } } }),
    ]);
    const { passwordHash: _omit, ...safeUser } = user;
    await this.audit.log({ actorId: userId, action: 'user.data_exported', targetType: 'user', targetId: userId });
    const voice = await this.prisma.voiceProfile.findUnique({ where: { activeUserId: userId }, select: { status: true, language: true, speakerName: true, companyName: true, consentText: true, createdAt: true } });
    return { exportedAt: new Date().toISOString(), user: safeUser, savedVoice: voice, posts, comments, projects, creditLedger: ledger, payments, friendsVideosMyFanWasIn: fanParts, postsMadeForMe: madeForMe, guesses, predictionLeagues: predictionLeagues.map(({ league, ...m }) => ({ name: league.name, mine: league.ownerId === userId, ...m })), scriptRatings: scriptRatings.map(({ job, ...r }) => ({ videoId: job.projectId, ...r })), shootouts, mashupFormats: ownFormats, videoExports: videoExports.map(({ render, ...e }) => ({ videoId: render.projectId, ...e })) };
  }

  /**
   * Account deletion: anonymises the identity, removes personal content and
   * media, revokes sessions. Financial records (ledger, payments) are retained
   * for accounting obligations but no longer linked to personal details.
   */
  async deleteAccount(userId: string, sessionId: string, password: string | undefined) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await this.reauth.assert(user, sessionId, password, () => badRequest('That password is not correct.'));
    if (user.role === 'ADMIN') {
      const admins = await this.prisma.user.count({ where: { role: 'ADMIN', deletedAt: null } });
      if (admins <= 1) throw conflict('You are the last admin. Promote someone else before deleting this account.');
    }
    const assets = await this.prisma.mediaAsset.findMany({ where: { ownerId: userId, deletedAt: null } });
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `deleted+${userId}@deleted.invalid`,
          username: `deleted_${userId.slice(-10)}`,
          displayName: 'Deleted fan',
          passwordHash: null,
          bio: null,
          country: null,
          avatarAssetId: null,
          deletedAt: now,
        },
      });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      await tx.post.updateMany({ where: { authorId: userId, deletedAt: null }, data: { deletedAt: now, status: 'REMOVED' } });
      await tx.post.updateMany({ where: { forUserId: userId }, data: { forUserId: null } });
      await tx.comment.updateMany({ where: { authorId: userId, deletedAt: null }, data: { deletedAt: now, status: 'REMOVED', body: '' } });
      await tx.contentProject.updateMany({ where: { ownerId: userId, deletedAt: null }, data: { deletedAt: now } });
      await tx.follow.deleteMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] } });
      await this.predictions.forget(tx, userId);
      await this.shootouts.forget(tx, userId);
      await this.formats.forget(tx, userId);
      await tx.videoExport.deleteMany({ where: { userId } });
      await tx.reaction.deleteMany({ where: { userId } });
      const memberships = await tx.communityMember.findMany({ where: { userId } });
      for (const m of memberships) await tx.community.update({ where: { id: m.communityId }, data: { memberCount: { decrement: 1 } } });
      await tx.communityMember.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.userRivalClub.deleteMany({ where: { userId } });
      // Their fan is drawn after them: it goes too, also from friends' videos; and their own invitations end.
      await this.invites.end(tx, { friendId: userId }, 'LEFT');
      await this.invites.end(tx, { project: { ownerId: userId } }, 'CANCELLED');
      await tx.userPreference.updateMany({ where: { userId }, data: { fan: Prisma.DbNull } });
      // Pending email changes hold an address; verification and reset tokens are useless now.
      await tx.emailChange.deleteMany({ where: { userId } });
      await tx.pushSubscription.deleteMany({ where: { userId } });
      // Their Telegram can be used for a new account; this one is over.
      await tx.telegramAccount.deleteMany({ where: { userId } });
      await tx.secondStep.deleteMany({ where: { userId } });
      // Their saved voice: out of use now, and deleted from the voice service by the worker.
      await this.voices.retire(tx, userId);
      await tx.emailVerification.deleteMany({ where: { userId } });
      await tx.passwordReset.deleteMany({ where: { userId } });
      await tx.scriptRating.deleteMany({ where: { job: { userId } } });
      await tx.mediaAsset.updateMany({ where: { ownerId: userId }, data: { deletedAt: now } });
      await this.audit.log({ actorId: userId, action: 'user.deleted', targetType: 'user', targetId: userId, metadata: { assets: assets.length } }, tx);
    });
    await Promise.allSettled(assets.map((a) => this.media.storage.delete(a.storageKey)));
    await closeSources(this.prisma, this.media, { project: { ownerId: userId } });
    await this.voices.requestCleanup();
    return { ok: true };
  }
}
