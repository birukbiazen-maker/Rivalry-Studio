import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { appLanguage, defaultVideoSettings, type FanInviteDto, type FanInvitePreviewDto, type FanPartDto, freeVoice, type InviteClub, isTalkScene, lookBrand, type MyFan, parseFan, rivalVoice, sceneSimulationSchema, type VideoFriendDto, videoSettingsSchema } from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { type Club, Prisma } from '../../generated/prisma/client';
import { Semaphore } from '../ai/resilience';
import { clubLite } from '../football/club.mapper';
import { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import { linesOf } from '../video/animate';
import { fanFor } from '../video/frame-look';
import { PREVIEW } from '../community/post-preview';
import { invitePreviewJpeg } from './invite-preview';

/** How long an invitation nobody accepted stays open. */
export const INVITE_DAYS = 14;
const DAY_MS = 86_400_000;
const closed = () => new AppError(410, 'invite_closed', 'This invitation is no longer open. Ask your friend for a new link.');

const inviteInclude = {
  friend: { include: userSummaryInclude },
  project: { include: { owner: { include: userSummaryInclude }, club: true, rivalClub: true, scenes: { orderBy: { order: 'asc' } } } },
} satisfies Prisma.FanInviteInclude;
type InviteRow = Prisma.FanInviteGetPayload<{ include: typeof inviteInclude }>;

const club = (c: Club | null): InviteClub | null => (c ? { ...clubLite(c), nameAm: c.nameAm } : null);

/**
 * A friend's fan as the rival in one video. The creator shares a link; whoever opens it sees
 * the video's words and who asks, and may say yes. Their design is drawn only from then on,
 * only in that video, and only until they (or the creator) end it.
 */
@Injectable()
export class FanInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private async ownVideo(userId: string, projectId: string) {
    const p = await this.prisma.contentProject.findFirst({ where: { id: projectId, ownerId: userId, kind: 'VIDEO', mashup: { equals: Prisma.DbNull }, deletedAt: null }, select: { id: true } });
    if (!p) throw notFound('That video project');
    return p;
  }

  /** The video's open invitation or its friend, for its creator. */
  async ofVideo(projectId: string): Promise<VideoFriendDto | null> {
    const invite = await this.prisma.fanInvite.findUnique({ where: { liveProjectId: projectId }, include: { friend: { include: userSummaryInclude } } });
    if (!invite) return null;
    if (invite.status === 'PENDING' ? invite.expiresAt <= new Date() : !invite.friend || !!invite.friend.deletedAt || !!invite.friend.suspendedAt) return null;
    return {
      token: invite.token,
      status: invite.status === 'ACCEPTED' ? 'accepted' : 'invited',
      expiresAt: invite.expiresAt.toISOString(),
      friend: invite.friend ? await userSummary(invite.friend, this.media) : null,
      fan: invite.status === 'ACCEPTED' ? parseFan(invite.friend?.preference?.fan) : null,
    };
  }

  /** The video's open invitation, made now if there is none. */
  async invite(userId: string, projectId: string): Promise<VideoFriendDto> {
    await this.ownVideo(userId, projectId);
    const current = await this.ofVideo(projectId);
    if (current?.status === 'accepted') throw conflict('A friend’s fan already plays the rival in this video. Take them out first.', 'friend_in_video');
    if (current) return current;
    try {
      await this.prisma.$transaction(async (tx) => {
        // One that ran out, or whose friend's account is gone, makes room.
        await this.end(tx, { liveProjectId: projectId }, 'CANCELLED');
        await tx.fanInvite.create({ data: { token: randomBytes(18).toString('base64url'), projectId, liveProjectId: projectId, expiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS) } });
      });
    } catch (err) {
      // Made by another tap at the same moment: that one is the invitation.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
    await this.audit.log({ actorId: userId, action: 'fan_invite.created', targetType: 'project', targetId: projectId });
    return (await this.ofVideo(projectId))!;
  }

  /** The creator withdraws the invitation, or takes the friend's fan out of the video. */
  async withdraw(userId: string, projectId: string): Promise<{ ok: true }> {
    await this.ownVideo(userId, projectId);
    const ended = await this.prisma.$transaction((tx) => this.end(tx, { liveProjectId: projectId }, 'CANCELLED'));
    if (ended.length) await this.audit.log({ actorId: userId, action: 'fan_invite.cancelled', targetType: 'project', targetId: projectId });
    return { ok: true };
  }

  private async row(token: string): Promise<InviteRow> {
    const invite = /^[\w-]{24}$/.test(token) ? await this.prisma.fanInvite.findUnique({ where: { token }, include: inviteInclude }) : null;
    if (!invite) throw notFound('That invitation');
    const { project } = invite;
    if (!['PENDING', 'ACCEPTED'].includes(invite.status) || project.deletedAt || project.owner.deletedAt || project.owner.suspendedAt) throw closed();
    if (invite.status === 'PENDING' && invite.expiresAt <= new Date()) throw closed();
    return invite;
  }

  /** The invitation, for whoever has the link; once accepted, for its two people only. */
  async view(token: string, viewerId: string | null): Promise<FanInviteDto> {
    const invite = await this.row(token);
    const { project } = invite;
    const you = viewerId === project.ownerId ? 'owner' : viewerId && viewerId === invite.friendId ? 'friend' : 'guest';
    if (invite.status === 'ACCEPTED' && you === 'guest') throw closed();
    const settings = videoSettingsSchema.parse(project.settings ?? defaultVideoSettings(project.language));
    const scenes = project.scenes.map((s) => ({ narration: s.narration.trim(), lines: linesOf(s), sim: sceneSimulationSchema.nullable().catch(null).parse(s.simulation ?? null) }));
    const talking = scenes.find((s) => s.lines && s.sim && isTalkScene(s.sim.moment));
    return {
      token,
      status: invite.status === 'ACCEPTED' ? 'accepted' : 'open',
      you,
      from: await userSummary(project.owner, this.media),
      projectId: you === 'owner' ? project.id : null,
      title: project.title,
      language: appLanguage(project.language),
      club: club(project.club),
      rivalClub: club(project.rivalClub),
      fan: await fanFor(this.prisma, project.ownerId, settings),
      words: scenes.flatMap((s): FanInviteDto['words'] => s.lines ?? (s.narration ? [{ speaker: 'narrator', text: s.narration }] : [])),
      talk: talking ? { place: talking.sim!.moment as NonNullable<FanInviteDto['talk']>['place'], lines: talking.lines! } : null,
      expiresAt: invite.expiresAt.toISOString(),
    };
  }

  /** The friend's yes: their own fan plays the rival in this video from now on. */
  async accept(userId: string, token: string): Promise<FanInviteDto> {
    const invite = await this.row(token);
    if (invite.project.ownerId === userId) throw badRequest('This is your own invitation. Send the link to a friend.');
    if (invite.friendId === userId) return this.view(token, userId);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { preference: true } });
    const fan = parseFan(me.preference?.fan);
    if (!fan) throw conflict('Design your fan first, then say yes.', 'fan_needed');
    await this.prisma.$transaction(async (tx) => {
      // Only one person can take it: the first.
      const { count } = await tx.fanInvite.updateMany({ where: { id: invite.id, status: 'PENDING', expiresAt: { gt: new Date() } }, data: { status: 'ACCEPTED', friendId: userId, acceptedAt: new Date() } });
      if (!count) throw closed();
      await this.giveVoice(tx, invite.id, invite.projectId, fan);
    });
    await this.audit.log({ actorId: userId, action: 'fan_invite.accepted', targetType: 'project', targetId: invite.projectId });
    await this.notifications.create({ userId: invite.project.ownerId, type: 'fan', message: { key: 'fan_joined', actor: me.displayName, title: invite.project.title }, href: `/studio/video/${invite.projectId}`, actorId: userId, dedupeKey: `fan-joined:${invite.id}` });
    return this.view(token, userId);
  }

  /** The friend takes their fan out of the video. */
  async leave(userId: string, token: string): Promise<{ ok: true }> {
    const invite = await this.prisma.fanInvite.findUnique({ where: { token }, select: { id: true, friendId: true, status: true } });
    if (!invite || invite.friendId !== userId) throw notFound('That invitation');
    if (invite.status === 'ACCEPTED') await this.leaveAll(userId, { id: invite.id });
    return { ok: true };
  }

  /** Takes a person's fan out of every video of their friends' (or the ones given), and tells those friends. */
  async leaveAll(userId: string, where: Prisma.FanInviteWhereInput = {}) {
    const ended = await this.prisma.$transaction((tx) => this.end(tx, { AND: [where, { friendId: userId }] }, 'LEFT'));
    if (!ended.length) return;
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } });
    for (const e of ended) {
      await this.audit.log({ actorId: userId, action: 'fan_invite.left', targetType: 'project', targetId: e.projectId });
      if (e.project.deletedAt) continue;
      await this.notifications.create({ userId: e.project.ownerId, type: 'fan', message: { key: 'fan_left', actor: me.displayName, title: e.project.title }, href: `/studio/video/${e.projectId}`, actorId: userId, dedupeKey: `fan-left:${e.id}` });
    }
  }

  /**
   * Ends the live invitations among those `where` picks. From here on the friend's fan is
   * drawn nowhere, no post names them, and a finished video that shows them has to be
   * rendered again before it can be posted (posts already made stay).
   */
  async end(tx: Tx, where: Prisma.FanInviteWhereInput, status: 'LEFT' | 'CANCELLED') {
    const live = await tx.fanInvite.findMany({ where: { AND: [where, { liveProjectId: { not: null } }] }, include: { project: { select: { ownerId: true, title: true, deletedAt: true } } } });
    const ended: typeof live = [];
    for (const i of live) {
      const { count } = await tx.fanInvite.updateMany({ where: { id: i.id, liveProjectId: { not: null } }, data: { status, liveProjectId: null, endedAt: new Date(), renderedAt: null } });
      if (!count) continue;
      ended.push(i);
      if (i.renderedAt) await tx.contentProject.updateMany({ where: { id: i.projectId, status: 'RENDERED' }, data: { status: 'READY' } });
      if (i.rivalVoiceId) await this.changeRivalVoice(tx, i.projectId, (now) => (now === i.rivalVoiceId ? 'auto' : null));
    }
    return ended;
  }

  /** The rival speaks as the friend's fan was designed to, woman or man, where the creator left the choice to us. Never in the friend's own saved voice. */
  private async giveVoice(tx: Tx, inviteId: string, projectId: string, fan: MyFan) {
    if (fan.voice === 'mine') return;
    const voice = fan.voice;
    const given = await this.changeRivalVoice(tx, projectId, (now, language) => (now === 'auto' ? freeVoice(language, voice) : null));
    if (given) await tx.fanInvite.update({ where: { id: inviteId }, data: { rivalVoiceId: given } });
  }

  /** Sets the rival's voice to what `to` says (null: leave it). Conversations already voiced differently are voiced again; a recording of the creator's stays. */
  private async changeRivalVoice(tx: Tx, projectId: string, to: (now: string, language: string) => string | null): Promise<string | null> {
    const [row] = await tx.$queryRaw<{ settings: unknown; language: string }[]>`SELECT settings, language::text AS language FROM content_projects WHERE id = ${projectId} FOR UPDATE`;
    if (!row) return null;
    const current = videoSettingsSchema.parse(row.settings ?? defaultVideoSettings(row.language === 'am' ? 'am' : 'en'));
    const voice = to(current.rivalVoiceId, row.language);
    if (!voice) return null;
    const next = videoSettingsSchema.parse({ ...current, rivalVoiceId: voice });
    await tx.contentProject.update({ where: { id: projectId }, data: { settings: next as unknown as Prisma.InputJsonValue } });
    if (rivalVoice(next, row.language) !== rivalVoice(current, row.language))
      await tx.contentScene.updateMany({ where: { projectId, lines: { not: Prisma.DbNull }, voice: { is: { source: { not: 'UPLOAD' } } } }, data: { voiceAssetId: null } });
    return voice;
  }

  /** The videos a person's fan is in. */
  async partsOf(userId: string): Promise<FanPartDto[]> {
    const rows = await this.prisma.fanInvite.findMany({
      where: { friendId: userId, status: 'ACCEPTED', project: { deletedAt: null, owner: { deletedAt: null } } },
      orderBy: { acceptedAt: 'desc' },
      take: 100,
      include: { project: { include: { owner: { include: userSummaryInclude }, rivalClub: true, posts: { where: { deletedAt: null, status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' }, take: 1, select: { id: true } } } } },
    });
    return Promise.all(
      rows.map(async (r) => ({
        token: r.token,
        title: r.project.title,
        from: await userSummary(r.project.owner, this.media),
        rivalClub: club(r.project.rivalClub),
        since: (r.acceptedAt ?? r.createdAt).toISOString(),
        postId: r.renderedAt ? (r.project.posts[0]?.id ?? null) : null,
      })),
    );
  }

  private readonly previews = new Map<string, Buffer>();
  private readonly drawing = new Semaphore(2);

  /** What the link shows in Telegram, WhatsApp and others: only while it is open. */
  async preview(token: string): Promise<FanInvitePreviewDto> {
    const { project, status } = await this.row(token);
    if (status !== 'PENDING') throw closed();
    const am = project.language === 'am';
    const name = project.owner.displayName;
    return {
      title: am ? `${name} በቪዲዮአቸው ውስጥ የእርስዎን ደጋፊ እንደ ተቀናቃኝ ይፈልጋሉ` : `${name} wants your fan as the rival in their video`,
      description: am ? 'የራስዎን የካርቱን ደጋፊ ይንደፉ እና እሺ ካሉ በስክሪኑ ላይ ይከራከራሉ።' : 'Design your own cartoon fan, say yes, and the two of you argue it out on screen.',
      language: appLanguage(project.language),
      image: `/api/fan-invites/${token}/preview.jpg`,
      ...PREVIEW,
    };
  }

  /** The preview's picture. The invitation is checked on every request; only the drawing is kept in memory. */
  async previewImage(token: string): Promise<Buffer> {
    const { project, status } = await this.row(token);
    if (status !== 'PENDING') throw closed();
    const fan = await fanFor(this.prisma, project.ownerId, videoSettingsSchema.parse(project.settings ?? defaultVideoSettings(project.language)));
    const brand = lookBrand(project.club, project.rivalClub, project.language === 'am' ? 'am' : 'en');
    const key = JSON.stringify([fan, brand, project.owner.displayName]);
    const kept = this.previews.get(key);
    if (kept) return kept;
    const jpeg = await this.drawing.run(() => invitePreviewJpeg({ fan, brand, name: project.owner.displayName }));
    if (this.previews.size >= 100) this.previews.delete(this.previews.keys().next().value!);
    this.previews.set(key, jpeg);
    return jpeg;
  }
}
